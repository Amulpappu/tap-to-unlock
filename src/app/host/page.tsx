"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  Check,
  Copy,
  Minus,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Timer,
  Users,
  Zap,
} from "lucide-react";
import { BinaryRain } from "@/components/BinaryRain";
import { CodeChristmasTree } from "@/components/CodeChristmasTree";
import { SetupBanner } from "@/components/SetupBanner";
import { TerminalShell } from "@/components/TerminalShell";
import { UnlockSequence } from "@/components/UnlockSequence";
import {
  COUNTDOWN_DURATION_MS,
  WATERMARK_SUBTITLE,
} from "@/lib/config";
import {
  playCountdownTick,
  playTapBeep,
  primeAudio,
} from "@/lib/audio";
import {
  generateSessionCode,
  getSupabaseClient,
  isSupabaseConfigured,
} from "@/lib/supabase";
import type {
  ParticipantRow,
  SessionRow,
  UnlockMode,
} from "@/types/database";

const HOST_STORAGE_KEY = "cyber_xmas_host_session_id";

export default function HostPage() {
  const [session, setSession] = useState<SessionRow | null>(null);
  const [participants, setParticipants] = useState<ParticipantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");
  const [countdownSec, setCountdownSec] = useState<number | null>(null);
  const [abortBanner, setAbortBanner] = useState(false);

  const lastTickRef = useRef<number | null>(null);
  const pruneTimersRef = useRef<Map<string, number>>(new Map());
  const unlockingRef = useRef(false);
  const countdownUpdatingRef = useRef(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const createNewSession = useCallback(
    async (requiredPhones = 5, mode: UnlockMode = "fill") => {
      if (!isSupabaseConfigured) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      unlockingRef.current = false;

      const supabase = getSupabaseClient();
      const newId = generateSessionCode();

      const { data, error: insertError } = await supabase
        .from("sessions")
        .insert({
          id: newId,
          required_phones: Math.max(1, requiredPhones),
          mode,
          status: "lobby",
          countdown_ends_at: null,
          unlocked_at: null,
        })
        .select()
        .single();

      if (insertError || !data) {
        setError(
          insertError?.message ??
            "Could not create session. Did you run supabase/schema.sql?"
        );
        setLoading(false);
        return;
      }

      sessionStorage.setItem(HOST_STORAGE_KEY, data.id);
      setSession(data as SessionRow);
      setParticipants([]);
      setLoading(false);
    },
    []
  );

  // Restore existing host session on reload or create a fresh one
  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    const init = async () => {
      const savedId = sessionStorage.getItem(HOST_STORAGE_KEY);
      if (savedId) {
        const supabase = getSupabaseClient();
        const { data } = await supabase
          .from("sessions")
          .select("*")
          .eq("id", savedId)
          .maybeSingle();

        if (!cancelled && data) {
          setSession(data as SessionRow);
          const { data: rows } = await supabase
            .from("participants")
            .select("*")
            .eq("session_id", savedId)
            .order("joined_at", { ascending: true });
          if (!cancelled && rows) {
            setParticipants(rows as ParticipantRow[]);
          }
          setLoading(false);
          return;
        }
      }

      if (!cancelled) {
        await createNewSession(5, "fill");
      }
    };

    init();
    return () => {
      cancelled = true;
    };
  }, [createNewSession]);

  // Realtime subscription for session updates, participants changes, and presence pruning
  useEffect(() => {
    if (!session?.id || !isSupabaseConfigured) return;

    const supabase = getSupabaseClient();
    const sessionId = session.id;

    const refetchParticipants = async () => {
      const { data } = await supabase
        .from("participants")
        .select("*")
        .eq("session_id", sessionId)
        .order("joined_at", { ascending: true });
      if (data) {
        setParticipants(data as ParticipantRow[]);
      }
    };

    const channel = supabase
      .channel(`host-room:${sessionId}`, {
        config: {
          presence: {
            key: `host-${sessionId}`,
          },
        },
      })
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "sessions",
          filter: `id=eq.${sessionId}`,
        },
        (payload) => {
          setSession(payload.new as SessionRow);
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "participants",
          filter: `session_id=eq.${sessionId}`,
        },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const row = payload.new as ParticipantRow;
            setParticipants((prev) =>
              prev.some((p) => p.id === row.id) ? prev : [...prev, row]
            );
            playTapBeep(muted, true);
          } else if (payload.eventType === "UPDATE") {
            const row = payload.new as ParticipantRow;
            setParticipants((prev) =>
              prev.map((p) => (p.id === row.id ? row : p))
            );
            playTapBeep(muted, row.tapped);
          } else if (payload.eventType === "DELETE") {
            const oldRow = payload.old as Partial<ParticipantRow>;
            if (oldRow?.id) {
              setParticipants((prev) => prev.filter((p) => p.id !== oldRow.id));
            } else {
              refetchParticipants();
            }
          }
        }
      )
      .on("presence", { event: "join" }, ({ newPresences }) => {
        // Cancel any pending prune timer if the phone reconnected quickly (e.g., refresh)
        for (const p of newPresences) {
          const pid = (p as { participant_id?: string }).participant_id;
          if (pid && pruneTimersRef.current.has(pid)) {
            window.clearTimeout(pruneTimersRef.current.get(pid));
            pruneTimersRef.current.delete(pid);
          }
        }
      })
      .on("presence", { event: "leave" }, ({ leftPresences }) => {
        for (const p of leftPresences) {
          const pid = (p as { participant_id?: string }).participant_id;
          if (!pid) continue;

          // Grace period so brief refreshes don't drop a student
          const timer = window.setTimeout(async () => {
            pruneTimersRef.current.delete(pid);
            const state = channel.presenceState();
            const stillOnline = Object.values(state)
              .flat()
              .some(
                (entry) =>
                  (entry as { participant_id?: string }).participant_id === pid
              );

            if (!stillOnline) {
              await supabase.from("participants").delete().eq("id", pid);
            }
          }, 3500);

          pruneTimersRef.current.set(pid, timer);
        }
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await channel.track({ role: "host" });
          refetchParticipants();
        }
      });

    const timersMap = pruneTimersRef.current;

    return () => {
      timersMap.forEach((timerId) => window.clearTimeout(timerId));
      timersMap.clear();
      supabase.removeChannel(channel);
    };
  }, [session?.id, muted]);

  const joinedCount = participants.length;
  const tappedCount = useMemo(
    () => participants.filter((p) => p.tapped).length,
    [participants]
  );

  // Trigger unlock or manage countdown when session is ARMED
  useEffect(() => {
    if (!session || session.status !== "armed" || !isSupabaseConfigured) return;

    const supabase = getSupabaseClient();
    const required = session.required_phones;

    // FILL mode: unlock immediately once enough phones have tapped
    if (session.mode === "fill") {
      if (tappedCount >= required && !unlockingRef.current) {
        unlockingRef.current = true;
        supabase
          .from("sessions")
          .update({
            status: "unlocked",
            unlocked_at: new Date().toISOString(),
            countdown_ends_at: null,
          })
          .eq("id", session.id)
          .eq("status", "armed")
          .then(({ error: err }) => {
            if (err) unlockingRef.current = false;
          });
      }
      return;
    }

    // COUNTDOWN mode: all required phones must be joined AND actively holding/tapped
    const allHolding = joinedCount >= required && tappedCount >= required;

    if (allHolding && !session.countdown_ends_at && !countdownUpdatingRef.current) {
      countdownUpdatingRef.current = true;
      setAbortBanner(false);
      const endsAt = new Date(
        Date.now() + COUNTDOWN_DURATION_MS + 350
      ).toISOString();
      supabase
        .from("sessions")
        .update({ countdown_ends_at: endsAt })
        .eq("id", session.id)
        .eq("status", "armed")
        .then(() => {
          countdownUpdatingRef.current = false;
        });
    } else if (
      !allHolding &&
      session.countdown_ends_at &&
      !countdownUpdatingRef.current
    ) {
      countdownUpdatingRef.current = true;
      setAbortBanner(true);
      supabase
        .from("sessions")
        .update({ countdown_ends_at: null })
        .eq("id", session.id)
        .eq("status", "armed")
        .then(() => {
          countdownUpdatingRef.current = false;
        });
    }
  }, [session, joinedCount, tappedCount]);

  // Countdown tick loop + completion trigger in COUNTDOWN mode
  useEffect(() => {
    if (
      !session ||
      session.status !== "armed" ||
      session.mode !== "countdown" ||
      !session.countdown_ends_at
    ) {
      setCountdownSec(null);
      lastTickRef.current = null;
      return;
    }

    const endMs = new Date(session.countdown_ends_at).getTime();

    const interval = window.setInterval(() => {
      const remaining = endMs - Date.now();
      if (remaining <= 0) {
        setCountdownSec(0);
        window.clearInterval(interval);

        if (
          tappedCount >= session.required_phones &&
          joinedCount >= session.required_phones &&
          !unlockingRef.current
        ) {
          unlockingRef.current = true;
          const supabase = getSupabaseClient();
          supabase
            .from("sessions")
            .update({
              status: "unlocked",
              unlocked_at: new Date().toISOString(),
              countdown_ends_at: null,
            })
            .eq("id", session.id)
            .eq("status", "armed")
            .then(({ error: err }) => {
              if (err) unlockingRef.current = false;
            });
        }
      } else {
        const sec = Math.min(3, Math.ceil(remaining / 1000));
        setCountdownSec(sec);
        if (lastTickRef.current !== sec) {
          lastTickRef.current = sec;
          playCountdownTick(muted, sec);
        }
      }
    }, 80);

    return () => window.clearInterval(interval);
  }, [session, joinedCount, tappedCount, muted]);

  const updateSessionSettings = async (
    patch: Partial<Pick<SessionRow, "required_phones" | "mode" | "status">>
  ) => {
    if (!session || !isSupabaseConfigured) return;
    primeAudio();
    const supabase = getSupabaseClient();
    const { data } = await supabase
      .from("sessions")
      .update(patch)
      .eq("id", session.id)
      .select()
      .single();
    if (data) {
      setSession(data as SessionRow);
    }
  };

  const handleStartRoom = async () => {
    unlockingRef.current = false;
    setAbortBanner(false);
    await updateSessionSettings({ status: "armed" });
  };

  const handleResetSession = async () => {
    if (!session || !isSupabaseConfigured) return;
    primeAudio();
    unlockingRef.current = false;
    setAbortBanner(false);
    const supabase = getSupabaseClient();

    await supabase
      .from("participants")
      .update({ tapped: false })
      .eq("session_id", session.id);

    const { data } = await supabase
      .from("sessions")
      .update({
        status: "lobby",
        countdown_ends_at: null,
        unlocked_at: null,
      })
      .eq("id", session.id)
      .select()
      .single();

    if (data) {
      setSession(data as SessionRow);
      setParticipants((prev) => prev.map((p) => ({ ...p, tapped: false })));
    }
  };

  const joinUrl = session?.id
    ? `${origin}/join?code=${session.id}`
    : "";

  const handleCopyUrl = async () => {
    if (!joinUrl) return;
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const requiredPhones = session?.required_phones ?? 5;
  const isUnlocked = session?.status === "unlocked";
  const isArmed = session?.status === "armed";

  return (
    <div className="relative min-h-dvh">
      <BinaryRain />

      <TerminalShell
        muted={muted}
        onToggleMute={() => setMuted((m) => !m)}
        windowTitle="~/cyber-christmas/host — bash"
        headerRight={
          session && (
            <div className="flex items-center gap-2">
              <span className="hidden rounded border border-[#3fb950]/40 bg-[#3fb950]/10 px-2 py-0.5 text-xs font-bold tracking-widest text-[#56d364] sm:inline">
                ROOM: {session.id}
              </span>
              <button
                type="button"
                onClick={handleResetSession}
                title="Reset current session"
                className="inline-flex items-center gap-1 rounded-md border border-[#1e3440] bg-[#0b141a]/80 px-2 py-1 text-xs text-[#8b949e] transition hover:border-[#ff7b72]/60 hover:text-[#ff7b72]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">RESET</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  createNewSession(session.required_phones, session.mode)
                }
                title="Generate a brand new room code"
                className="inline-flex items-center gap-1 rounded-md border border-[#1e3440] bg-[#0b141a]/80 px-2 py-1 text-xs text-[#8b949e] transition hover:border-[#3fb950]/60 hover:text-[#e6edf3]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">NEW</span>
              </button>
            </div>
          )
        }
      >
        {!isSupabaseConfigured && <SetupBanner />}

        {error && (
          <div className="mb-4 rounded-xl border border-[#ff7b72]/50 bg-[#2b1012]/80 p-4 text-sm text-[#ff7b72]">
            [ ERR ] {error}
          </div>
        )}

        {/* Title Banner */}
        <div className="mb-5 text-center sm:mb-7">
          <h1 className="retro-title text-4xl font-extrabold leading-none tracking-wider sm:text-6xl lg:text-7xl">
            MERRY CHRISTMAS
          </h1>
          <p className="mt-2.5 text-sm font-semibold tracking-wide text-[#56d364] sm:text-lg">
            // {WATERMARK_SUBTITLE}
          </p>
        </div>

        {/* UNLOCKED VIEW: Synced Pixel Reveal + Christmas Video */}
        {isUnlocked && session ? (
          <UnlockSequence
            unlockedAt={session.unlocked_at}
            muted={muted}
            onToggleMute={() => setMuted((m) => !m)}
            isHost
            onReset={handleResetSession}
          />
        ) : (
          /* LOBBY & ARMED VIEW */
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
            {/* LEFT COLUMN: QR Code + Join Code + ASCII Tree */}
            <section className="terminal-panel flex flex-col items-center justify-between rounded-2xl p-5 sm:p-6 lg:col-span-5">
              <div className="w-full text-center">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#58d1eb]">
                  SCAN TO JOIN ROOM
                </p>

                <div className="mx-auto mt-4 inline-flex rounded-2xl border-4 border-[#3fb950]/60 bg-white p-4 shadow-[0_0_32px_rgba(63,185,80,0.22)]">
                  {loading || !joinUrl ? (
                    <div className="flex h-52 w-52 items-center justify-center text-xs text-slate-600">
                      Generating QR...
                    </div>
                  ) : (
                    <QRCodeSVG
                      value={joinUrl}
                      size={220}
                      level="M"
                      includeMargin={false}
                      bgColor="#ffffff"
                      fgColor="#0b141a"
                    />
                  )}
                </div>

                {/* Short Join Code */}
                <div className="mt-4 flex flex-col items-center gap-2">
                  <div className="inline-flex items-center gap-3 rounded-lg border border-[#1e3440] bg-[#0b141a]/90 px-4 py-2">
                    <span className="text-xs text-[#7d96a6]">CODE</span>
                    <span className="text-2xl font-extrabold tracking-[0.26em] text-[#ff7b72]">
                      {session?.id ?? "------"}
                    </span>
                  </div>

                  {joinUrl && (
                    <button
                      type="button"
                      onClick={handleCopyUrl}
                      className="inline-flex items-center gap-1.5 text-xs text-[#7d96a6] transition hover:text-[#56d364]"
                    >
                      {copied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#56d364]" />
                          <span className="text-[#56d364]">Copied join link!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span className="max-w-[260px] truncate">{joinUrl}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-5 hidden border-t border-[#1e3440] pt-4 sm:block">
                <CodeChristmasTree unlocked={isUnlocked} compact />
              </div>
            </section>

            {/* RIGHT COLUMN: Terminal Status + Host Controls + Participant Roster */}
            <section className="terminal-panel flex flex-col justify-between rounded-2xl p-5 sm:p-6 lg:col-span-7">
              <div>
                {/* Terminal Command Status Feed */}
                <div className="rounded-xl border border-[#1e3440] bg-[#081015]/90 p-4 text-xs sm:text-sm">
                  <p className="font-bold text-[#56d364]">
                    $ sudo merry-christmas --mode={session?.mode ?? "fill"} --phones=
                    {requiredPhones}
                  </p>
                  <div className="mt-2.5 space-y-1.5 font-medium">
                    <p className="text-[#8b949e]">
                      <span className="text-[#3fb950]">[ OK ]</span>{" "}
                      phones.connected ={" "}
                      <span className="font-bold text-[#e6edf3]">
                        {joinedCount}/{requiredPhones}
                      </span>
                    </p>
                    <p className="text-[#8b949e]">
                      <span
                        className={
                          tappedCount >= requiredPhones
                            ? "text-[#3fb950]"
                            : "text-[#f0b429]"
                        }
                      >
                        [{tappedCount >= requiredPhones ? " OK " : "WAIT"}]
                      </span>{" "}
                      {session?.mode === "countdown"
                        ? "phones.holding = "
                        : "phones.tapped = "}
                      <span className="font-bold text-[#e6edf3]">
                        {tappedCount}/{requiredPhones}
                      </span>
                    </p>
                    <p className="text-[#8b949e]">
                      {!isArmed ? (
                        <>
                          <span className="text-[#58d1eb]">[IDLE]</span>{" "}
                          waiting for host to press START...
                        </>
                      ) : countdownSec !== null ? (
                        <>
                          <span className="text-[#ff7b72]">[SYNC]</span>{" "}
                          <span className="font-bold text-[#ff7b72]">
                            HOLD STEADY! UNLOCKING IN {countdownSec}...
                          </span>
                        </>
                      ) : abortBanner ? (
                        <>
                          <span className="text-[#ff7b72]">[WARN]</span>{" "}
                          someone let go! everyone hold together...
                        </>
                      ) : (
                        <>
                          <span className="text-[#f0b429]">[WAIT]</span>{" "}
                          awaiting unlock...
                        </>
                      )}
                    </p>
                  </div>
                </div>

                {/* Big Live Counters */}
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-[#1e3440] bg-[#0b161d] p-4">
                    <div className="flex items-center gap-2 text-xs text-[#7d96a6]">
                      <Users className="h-4 w-4 text-[#58d1eb]" />
                      PHONES JOINED
                    </div>
                    <p className="mt-1.5 text-3xl font-extrabold text-[#e6edf3] sm:text-4xl">
                      {joinedCount}{" "}
                      <span className="text-lg font-medium text-[#7d96a6]">
                        / {requiredPhones}
                      </span>
                    </p>
                  </div>

                  <div className="rounded-xl border border-[#1e3440] bg-[#0b161d] p-4">
                    <div className="flex items-center gap-2 text-xs text-[#7d96a6]">
                      <ShieldCheck className="h-4 w-4 text-[#3fb950]" />
                      {session?.mode === "countdown" ? "HOLDING NOW" : "TAPPED"}
                    </div>
                    <p className="mt-1.5 text-3xl font-extrabold text-[#56d364] sm:text-4xl">
                      {tappedCount}{" "}
                      <span className="text-lg font-medium text-[#7d96a6]">
                        / {requiredPhones}
                      </span>
                    </p>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="mt-3 overflow-hidden rounded-full bg-[#0b141a] p-1">
                  <div
                    className="h-3 rounded-full bg-gradient-to-r from-[#ff7b72] via-[#f0b429] to-[#3fb950] transition-all duration-300"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((tappedCount / Math.max(1, requiredPhones)) * 100)
                      )}%`,
                    }}
                  />
                </div>

                {/* Countdown Dramatic Overlay Card when active */}
                {isArmed && countdownSec !== null && (
                  <div className="mt-4 flex items-center justify-between rounded-xl border-2 border-[#ff7b72] bg-[#ff7b72]/15 px-5 py-4 shadow-[0_0_30px_rgba(255,123,114,0.3)]">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-widest text-[#ff7b72]">
                        COUNTDOWN ACTIVE — DO NOT LET GO!
                      </p>
                      <p className="text-sm text-[#e6edf3]">
                        All {requiredPhones} phones locked in sync...
                      </p>
                    </div>
                    <span className="text-5xl font-black text-[#ff7b72] sm:text-6xl">
                      {countdownSec}
                    </span>
                  </div>
                )}

                {/* LOBBY SETUP CONTROLS */}
                {!isArmed && session && (
                  <div className="mt-5 space-y-4 rounded-xl border border-[#1e3440] bg-[#0b161d]/80 p-4">
                    {/* Required Phones Stepper */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wider text-[#e6edf3]">
                          Phones Required to Unlock
                        </p>
                        <p className="text-[11px] text-[#7d96a6]">
                          Set how many students must tap together
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateSessionSettings({
                              required_phones: Math.max(1, requiredPhones - 1),
                            })
                          }
                          aria-label="Decrease required phones"
                          className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#1e3440] bg-[#0f1f28] text-[#e6edf3] transition hover:border-[#3fb950] hover:text-[#56d364]"
                        >
                          <Minus className="h-4 w-4" />
                        </button>

                        <input
                          type="number"
                          min={1}
                          max={200}
                          value={requiredPhones}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            if (!Number.isNaN(val) && val >= 1) {
                              updateSessionSettings({ required_phones: val });
                            }
                          }}
                          aria-label="Required phones count"
                          className="h-10 w-16 rounded-lg border border-[#1e3440] bg-[#081015] text-center text-lg font-bold text-[#56d364] focus:border-[#3fb950] focus:outline-none"
                        />

                        <button
                          type="button"
                          onClick={() =>
                            updateSessionSettings({
                              required_phones: requiredPhones + 1,
                            })
                          }
                          aria-label="Increase required phones"
                          className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#1e3440] bg-[#0f1f28] text-[#e6edf3] transition hover:border-[#3fb950] hover:text-[#56d364]"
                        >
                          <Plus className="h-4 w-4" />
                        </button>

                        {joinedCount >= 1 && joinedCount !== requiredPhones && (
                          <button
                            type="button"
                            onClick={() =>
                              updateSessionSettings({
                                required_phones: joinedCount,
                              })
                            }
                            className="rounded-lg border border-[#58d1eb]/40 bg-[#58d1eb]/10 px-2.5 py-2 text-[11px] font-semibold text-[#58d1eb] transition hover:bg-[#58d1eb]/20"
                          >
                            Use {joinedCount} joined
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Unlock Mode Picker */}
                    <div>
                      <p className="mb-2 text-xs font-bold uppercase tracking-wider text-[#e6edf3]">
                        Unlock Mode
                      </p>
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => updateSessionSettings({ mode: "fill" })}
                          className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                            session.mode === "fill"
                              ? "border-[#3fb950] bg-[#3fb950]/15 text-[#e6edf3]"
                              : "border-[#1e3440] bg-[#081015]/70 text-[#7d96a6] hover:border-[#3fb950]/40"
                          }`}
                        >
                          <Zap
                            className={`mt-0.5 h-4 w-4 shrink-0 ${
                              session.mode === "fill"
                                ? "text-[#56d364]"
                                : "text-[#7d96a6]"
                            }`}
                          />
                          <div>
                            <p className="text-xs font-bold">FILL MODE</p>
                            <p className="mt-0.5 text-[11px] opacity-80">
                              Unlocks as soon as all {requiredPhones} phones tap.
                            </p>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            updateSessionSettings({ mode: "countdown" })
                          }
                          className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition ${
                            session.mode === "countdown"
                              ? "border-[#ff7b72] bg-[#ff7b72]/15 text-[#e6edf3]"
                              : "border-[#1e3440] bg-[#081015]/70 text-[#7d96a6] hover:border-[#ff7b72]/40"
                          }`}
                        >
                          <Timer
                            className={`mt-0.5 h-4 w-4 shrink-0 ${
                              session.mode === "countdown"
                                ? "text-[#ff7b72]"
                                : "text-[#7d96a6]"
                            }`}
                          />
                          <div>
                            <p className="text-xs font-bold">COUNTDOWN MODE</p>
                            <p className="mt-0.5 text-[11px] opacity-80">
                              3-2-1 countdown while everyone holds together.
                            </p>
                          </div>
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Connected Students Roster */}
                <div className="mt-4">
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#7d96a6]">
                    Connected Nodes ({joinedCount})
                  </p>
                  {participants.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-[#1e3440] px-3 py-3 text-center text-xs text-[#7d96a6]">
                      No phones connected yet — scan the QR code to join!
                    </p>
                  ) : (
                    <div className="flex max-h-28 flex-wrap gap-2 overflow-y-auto pr-1">
                      {participants.map((p) => (
                        <span
                          key={p.id}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                            p.tapped
                              ? "border-[#3fb950] bg-[#3fb950]/20 text-[#56d364] shadow-[0_0_12px_rgba(63,185,80,0.25)]"
                              : "border-[#1e3440] bg-[#081015] text-[#8b949e]"
                          }`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${
                              p.tapped ? "bg-[#56d364]" : "bg-[#485c68]"
                            }`}
                          />
                          {p.nickname}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Bottom Primary Action Button */}
              <div className="mt-5 pt-2">
                {!isArmed ? (
                  <button
                    type="button"
                    disabled={!session || loading}
                    onClick={handleStartRoom}
                    className="group flex w-full items-center justify-center gap-3 rounded-xl border-2 border-[#3fb950] bg-[#3fb950]/15 px-6 py-4 text-lg font-extrabold tracking-wider text-[#56d364] shadow-[0_0_25px_rgba(63,185,80,0.25)] transition hover:bg-[#3fb950] hover:text-[#0b141a] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Play className="h-5 w-5 fill-current" />
                    &gt; START ROOM
                  </button>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#3fb950]/40 bg-[#0d2418]/70 px-4 py-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#56d364] sm:text-sm">
                      <span className="inline-block h-2.5 w-2.5 animate-ping rounded-full bg-[#56d364]" />
                      ROOM ARMED — WAITING FOR{" "}
                      {Math.max(0, requiredPhones - tappedCount)} MORE{" "}
                      {session?.mode === "countdown" ? "HOLDING" : "TAP(S)"}
                    </div>
                    <button
                      type="button"
                      onClick={() => updateSessionSettings({ status: "lobby" })}
                      className="rounded-lg border border-[#1e3440] bg-[#0b141a] px-3 py-1.5 text-xs text-[#8b949e] transition hover:border-[#f0b429] hover:text-[#f0b429]"
                    >
                      Pause / Edit
                    </button>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </TerminalShell>
    </div>
  );
}
