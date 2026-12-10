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
  Smartphone,
  Timer,
  Zap,
} from "lucide-react";
import { AsciiHeader, BootSequence } from "@/components/AsciiBanner";
import { BinaryRain } from "@/components/BinaryRain";
import { CodeChristmasTree } from "@/components/CodeChristmasTree";
import { SetupBanner } from "@/components/SetupBanner";
import { TerminalShell } from "@/components/TerminalShell";
import { UnlockSequence } from "@/components/UnlockSequence";
import { COUNTDOWN_DURATION_MS, MAX_PHONES } from "@/lib/config";
import { playCountdownTick, playTapBeep, primeAudio } from "@/lib/audio";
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

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function shortHexFromId(id: string): string {
  return id.replace(/-/g, "").slice(0, 6).toLowerCase();
}

export default function HostPage() {
  const [session, setSession] = useState<SessionRow | null>(null);
  const [participants, setParticipants] = useState<ParticipantRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [qrOrigin, setQrOrigin] = useState("");
  const [countdownSec, setCountdownSec] = useState<number | null>(null);
  const [abortBanner, setAbortBanner] = useState(false);

  const lastTickRef = useRef<number | null>(null);
  const pruneTimersRef = useRef<Map<string, number>>(new Map());
  const unlockingRef = useRef(false);
  const countdownUpdatingRef = useRef(false);
  const roomChannelRef = useRef<ReturnType<
    ReturnType<typeof getSupabaseClient>["channel"]
  > | null>(null);
  const lastBroadcastAtRef = useRef<number>(0);
  const pendingBroadcastTimerRef = useRef<number | null>(null);
  const latestCountsRef = useRef({ joined: 0, tapped: 0, required: 6 });

  // Resolve QR origin: in production always use window.location.origin;
  // in development, swap localhost/127.0.0.1 with the laptop's LAN Wi-Fi IP.
  useEffect(() => {
    const loc = window.location;
    setQrOrigin(loc.origin);

    if (process.env.NODE_ENV !== "development") return;

    const isLocalHost =
      loc.hostname === "localhost" ||
      loc.hostname === "127.0.0.1" ||
      loc.hostname === "::1" ||
      loc.hostname === "0.0.0.0";

    if (isLocalHost) {
      fetch("/api/lan-ip")
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { ip?: string | null } | null) => {
          if (data?.ip) {
            const portPart = loc.port ? `:${loc.port}` : "";
            setQrOrigin(`${loc.protocol}//${data.ip}${portPart}`);
          }
        })
        .catch(() => {});
    }
  }, []);

  const createNewSession = useCallback(
    async (requiredPhones = 6, mode: UnlockMode = "fill") => {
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
          required_phones: Math.min(MAX_PHONES, Math.max(1, requiredPhones)),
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
            "Could not create session. Check your Supabase connection."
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
        await createNewSession(6, "fill");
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
          broadcast: { self: false },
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
          roomChannelRef.current = channel;
          await channel.track({ role: "host" });
          await refetchParticipants();
        }
      });

    const timersMap = pruneTimersRef.current;

    return () => {
      roomChannelRef.current = null;
      if (pendingBroadcastTimerRef.current !== null) {
        window.clearTimeout(pendingBroadcastTimerRef.current);
        pendingBroadcastTimerRef.current = null;
      }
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

  // Throttled broadcast (at most once every 500ms) of { joined, tapped, required } to all phones
  useEffect(() => {
    if (!session?.id || !isSupabaseConfigured) return;

    const payload = {
      joined: joinedCount,
      tapped: tappedCount,
      required: Math.min(MAX_PHONES, Math.max(1, session.required_phones)),
    };
    latestCountsRef.current = payload;

    const sendNow = () => {
      const ch = roomChannelRef.current;
      if (!ch) return;
      lastBroadcastAtRef.current = Date.now();
      ch.send({
        type: "broadcast",
        event: "counts",
        payload: latestCountsRef.current,
      }).catch(() => {});
    };

    const elapsed = Date.now() - lastBroadcastAtRef.current;
    if (elapsed >= 500) {
      if (pendingBroadcastTimerRef.current !== null) {
        window.clearTimeout(pendingBroadcastTimerRef.current);
        pendingBroadcastTimerRef.current = null;
      }
      sendNow();
    } else if (pendingBroadcastTimerRef.current === null) {
      pendingBroadcastTimerRef.current = window.setTimeout(() => {
        pendingBroadcastTimerRef.current = null;
        sendNow();
      }, 500 - elapsed);
    }
  }, [session?.id, session?.required_phones, joinedCount, tappedCount]);

  // Trigger unlock or manage countdown when session is ARMED
  useEffect(() => {
    if (!session || session.status !== "armed" || !isSupabaseConfigured) return;

    const supabase = getSupabaseClient();
    const required = session.required_phones;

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
    try {
      if (!document.fullscreenElement) {
        const res = document.documentElement.requestFullscreen?.();
        if (res && typeof res.catch === "function") {
          res.catch(() => {});
        }
      }
    } catch {
      // Ignore if fullscreen is refused
    }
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

  const joinUrl = session?.id && qrOrigin ? `${qrOrigin}/join?code=${session.id}` : "";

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

  const requiredPhones = Math.min(
    MAX_PHONES,
    Math.max(1, session?.required_phones ?? 6)
  );
  const isUnlocked = session?.status === "unlocked";
  const isArmed = session?.status === "armed";

  const activeProgressCount = isArmed ? tappedCount : joinedCount;
  const progressPct = Math.min(
    100,
    Math.round((activeProgressCount / Math.max(1, requiredPhones)) * 100)
  );
  const connectedPct = Math.min(
    100,
    Math.round((joinedCount / Math.max(1, requiredPhones)) * 100)
  );

  // Show ALL required phones (up to MAX_PHONES = 60), shrinking icons when > 12
  const phoneSlotCount = requiredPhones;
  const phoneIconBoxClass =
    phoneSlotCount > 30
      ? "h-6 w-6 rounded"
      : phoneSlotCount > 12
      ? "h-7 w-7 rounded"
      : "h-9 w-9 rounded-md";
  const phoneIconSvgClass =
    phoneSlotCount > 30
      ? "h-3 w-3"
      : phoneSlotCount > 12
      ? "h-3.5 w-3.5"
      : "h-4 w-4";
  const phoneGridColsClass =
    phoneSlotCount > 36
      ? "grid-cols-10 sm:grid-cols-12"
      : phoneSlotCount > 12
      ? "grid-cols-8 sm:grid-cols-10"
      : "grid-cols-6";

  return (
    <div className="relative min-h-dvh bg-[#0d1117]">
      <BinaryRain />

      <TerminalShell
        muted={muted}
        onToggleMute={() => setMuted((m) => !m)}
        headerRight={
          session && (
            <div className="flex items-center gap-1.5">
              <span className="hidden rounded border border-[#3fb950]/40 bg-[#3fb950]/10 px-2 py-0.5 text-[11px] font-bold tracking-widest text-[#56d364] md:inline">
                {session.id}
              </span>
              <button
                type="button"
                onClick={handleResetSession}
                title="Reset session"
                className="inline-flex items-center gap-1 rounded border border-[#30363d] bg-[#0d1117] px-2 py-1 text-[11px] text-[#6e7681] transition hover:border-[#ff7b72]/60 hover:text-[#ff7b72]"
              >
                <RotateCcw className="h-3 w-3" />
                <span className="hidden sm:inline">RESET</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  createNewSession(session.required_phones, session.mode)
                }
                title="New room code"
                className="inline-flex items-center gap-1 rounded border border-[#30363d] bg-[#0d1117] px-2 py-1 text-[11px] text-[#6e7681] transition hover:border-[#3fb950]/60 hover:text-[#56d364]"
              >
                <RefreshCw className="h-3 w-3" />
                <span className="hidden sm:inline">NEW</span>
              </button>
            </div>
          )
        }
      >
        <div className="flex flex-1 flex-col">
          {!isSupabaseConfigured && <SetupBanner />}

          {error && (
            <div className="mb-3 rounded border border-[#ff7b72]/50 bg-[#ff7b72]/10 px-3 py-2 text-xs text-[#ff7b72]">
              [ ERR ] {error}
            </div>
          )}

          {/* Boot Lines (typed on load) */}
          <BootSequence />

          {/* Glowing Coral Figlet ASCII MERRY CHRISTMAS */}
          <AsciiHeader />

          {/* UNLOCKED SEQUENCE: Pulsing [ ACCESS GRANTED ] + Snow + Pixel Reveal + Video */}
          {isUnlocked && session ? (
            <div className="mt-2 flex-1">
              <UnlockSequence
                sessionId={session.id}
                unlockedAt={session.unlocked_at}
                muted={muted}
                onToggleMute={() => setMuted((m) => !m)}
                isHost
                onReset={handleResetSession}
              />
            </div>
          ) : (
            /* MAIN TERMINAL BODY: Left Connection Panel + Right QR / Phone Icons / Tree */
            <div className="mt-2 grid min-h-0 flex-1 grid-cols-1 gap-4 border-t border-[#21262d] pt-3 lg:grid-cols-12">
              {/* LEFT: CONNECTION PANEL + STEPPER + PROGRESS BAR + LIVE HANDSHAKE LOG */}
              <section className="flex min-h-0 flex-col justify-between gap-3 lg:col-span-7">
                <div className="flex min-h-0 flex-1 flex-col gap-3">
                  {/* SELECT PHONES + MODE ROW */}
                  <div className="cmd-subpanel rounded-lg p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-[11px] font-bold tracking-widest text-[#79c0ff]">
                          // SELECT PHONES
                        </p>
                        <p className="text-xs text-[#6e7681]">
                          Required devices to trigger synchronized unlock
                        </p>
                      </div>

                      {/* Stepper (− 06 +) */}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isArmed}
                          onClick={() =>
                            updateSessionSettings({
                              required_phones: Math.max(1, requiredPhones - 1),
                            })
                          }
                          aria-label="Decrease required phones"
                          className="flex h-10 w-10 items-center justify-center rounded border border-[#30363d] bg-[#0d1117] text-lg font-bold text-[#e6edf3] transition hover:border-[#3fb950] hover:text-[#56d364] disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Minus className="h-4 w-4" />
                        </button>

                        <div className="relative">
                          <input
                            type="number"
                            min={1}
                            max={MAX_PHONES}
                            disabled={isArmed}
                            value={requiredPhones}
                            onChange={(e) => {
                              const val = parseInt(e.target.value, 10);
                              if (!Number.isNaN(val)) {
                                const clamped = Math.min(
                                  MAX_PHONES,
                                  Math.max(1, val)
                                );
                                updateSessionSettings({
                                  required_phones: clamped,
                                });
                              }
                            }}
                            aria-label="Required phones count"
                            className="h-10 w-20 rounded border border-[#3fb950]/50 bg-[#0d1117] text-center text-xl font-extrabold tracking-widest text-[#56d364] focus:border-[#56d364] focus:outline-none disabled:opacity-60"
                          />
                          <span className="pointer-events-none absolute -top-2 right-1.5 bg-[#0d1117] px-1 text-[9px] text-[#6e7681]">
                            {pad2(requiredPhones)}
                          </span>
                        </div>

                        <button
                          type="button"
                          disabled={isArmed || requiredPhones >= MAX_PHONES}
                          onClick={() =>
                            updateSessionSettings({
                              required_phones: Math.min(
                                MAX_PHONES,
                                requiredPhones + 1
                              ),
                            })
                          }
                          aria-label="Increase required phones"
                          className="flex h-10 w-10 items-center justify-center rounded border border-[#30363d] bg-[#0d1117] text-lg font-bold text-[#e6edf3] transition hover:border-[#3fb950] hover:text-[#56d364] disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Plus className="h-4 w-4" />
                        </button>

                        {!isArmed && joinedCount >= 1 && joinedCount !== requiredPhones && (
                          <button
                            type="button"
                            onClick={() =>
                              updateSessionSettings({
                                required_phones: Math.min(
                                  MAX_PHONES,
                                  Math.max(1, joinedCount)
                                ),
                              })
                            }
                            className="rounded border border-[#79c0ff]/40 bg-[#79c0ff]/10 px-2.5 py-2 text-[11px] font-semibold text-[#79c0ff] transition hover:bg-[#79c0ff]/20"
                          >
                            SET {pad2(Math.min(MAX_PHONES, joinedCount))}
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Unlock Mode Toggle */}
                    {session && (
                      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-[#21262d] pt-3">
                        <button
                          type="button"
                          disabled={isArmed}
                          onClick={() => updateSessionSettings({ mode: "fill" })}
                          className={`flex items-center gap-2 rounded border px-3 py-2 text-left text-xs transition disabled:opacity-60 ${
                            session.mode === "fill"
                              ? "border-[#3fb950] bg-[#3fb950]/15 text-[#56d364]"
                              : "border-[#21262d] bg-[#0d1117] text-[#6e7681] hover:border-[#30363d]"
                          }`}
                        >
                          <Zap className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            <strong className="block">FILL MODE</strong>
                            <span className="text-[10px] opacity-80">
                              All {requiredPhones} tap to unlock
                            </span>
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={isArmed}
                          onClick={() =>
                            updateSessionSettings({ mode: "countdown" })
                          }
                          className={`flex items-center gap-2 rounded border px-3 py-2 text-left text-xs transition disabled:opacity-60 ${
                            session.mode === "countdown"
                              ? "border-[#ff7b72] bg-[#ff7b72]/15 text-[#ff7b72]"
                              : "border-[#21262d] bg-[#0d1117] text-[#6e7681] hover:border-[#30363d]"
                          }`}
                        >
                          <Timer className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            <strong className="block">COUNTDOWN MODE</strong>
                            <span className="text-[10px] opacity-80">
                              3-2-1 hold together
                            </span>
                          </span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* PHONES CONNECTED X / N + THICK GREEN PROGRESS BAR */}
                  <div className="cmd-subpanel rounded-lg p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-sm font-extrabold tracking-wider text-[#e6edf3]">
                        PHONES CONNECTED{" "}
                        <span className="text-[#56d364]">
                          {joinedCount} / {requiredPhones}
                        </span>
                      </p>
                      <div className="flex items-center gap-3 text-xs">
                        {isArmed && (
                          <span className="font-bold text-[#ff7b72]">
                            {session?.mode === "countdown" ? "HOLDING" : "TAPPED"}:{" "}
                            {tappedCount}/{requiredPhones}
                          </span>
                        )}
                        <span className="font-extrabold text-[#56d364]">
                          {isArmed ? progressPct : connectedPct}%
                        </span>
                      </div>
                    </div>

                    {/* Thick green progress bar showing % */}
                    <div className="relative mt-2.5 h-6 w-full overflow-hidden rounded border border-[#3fb950]/40 bg-[#0d1117]">
                      <div
                        className="h-full bg-gradient-to-r from-[#2ea043] via-[#3fb950] to-[#56d364] transition-all duration-300"
                        style={{ width: `${isArmed ? progressPct : connectedPct}%` }}
                      />
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] font-extrabold tracking-widest text-[#e6edf3] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                        {isArmed
                          ? `${tappedCount}/${requiredPhones} READY (${progressPct}%)`
                          : `${joinedCount}/${requiredPhones} CONNECTED (${connectedPct}%)`}
                      </span>
                    </div>

                    {/* Countdown Banner when active */}
                    {isArmed && countdownSec !== null && (
                      <div className="mt-3 flex items-center justify-between rounded border-2 border-[#ff7b72] bg-[#ff7b72]/15 px-4 py-2.5">
                        <div>
                          <p className="text-xs font-extrabold tracking-widest text-[#ff7b72]">
                            [ SYNC ] COUNTDOWN ACTIVE — KEEP HOLDING!
                          </p>
                          <p className="text-[11px] text-[#e6edf3]">
                            All {requiredPhones} phones locked in sync...
                          </p>
                        </div>
                        <span className="text-4xl font-black text-[#ff7b72]">
                          {countdownSec}
                        </span>
                      </div>
                    )}

                    {isArmed && abortBanner && countdownSec === null && (
                      <p className="mt-2.5 text-xs font-bold text-[#ff7b72]">
                        [ WARN ] handshake interrupted :: someone released! Hold again...
                      </p>
                    )}
                  </div>

                  {/* LIVE TERMINAL HANDSHAKE LOG FOR EVERY REAL PHONE */}
                  <div className="cmd-subpanel flex min-h-0 flex-1 flex-col rounded-lg p-3.5">
                    <div className="mb-2 flex shrink-0 items-center justify-between text-[11px] text-[#6e7681]">
                      <span>// LIVE CONNECTION STREAM</span>
                      <span>
                        {isArmed ? "STATUS: ARMED" : "STATUS: STANDBY"}
                      </span>
                    </div>

                    <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1 text-xs">
                      {participants.length === 0 ? (
                        <p className="py-2 text-[#6e7681]">
                          [ WAIT ] listening on QR socket :: awaiting phone_01 handshake...
                        </p>
                      ) : (
                        participants.map((p, idx) => (
                          <p
                            key={p.id}
                            className="flex flex-wrap items-center gap-x-1.5 font-mono leading-relaxed"
                          >
                            <span className="font-bold text-[#56d364]">[ OK ]</span>
                            <span className="text-[#79c0ff]">
                              phone_{pad2(idx + 1)}
                            </span>
                            <span className="text-[#6e7681]">
                              handshake via QR ::
                            </span>
                            <span className="text-[#e6edf3]">
                              {shortHexFromId(p.id)}
                            </span>
                            <span className="text-[#3fb950]">
                              [{idx + 1}/{requiredPhones}]
                            </span>
                            {p.tapped && (
                              <span className="ml-1 rounded bg-[#3fb950]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#56d364]">
                                {session?.mode === "countdown"
                                  ? "HOLDING"
                                  : "UNLOCKED"}
                              </span>
                            )}
                          </p>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                {/* START / ARMED FOOTER CONTROL */}
                <div>
                  {!isArmed ? (
                    <button
                      type="button"
                      disabled={!session || loading}
                      onClick={handleStartRoom}
                      className="flex w-full items-center justify-center gap-2.5 rounded-lg border-2 border-[#3fb950] bg-[#3fb950]/15 px-5 py-3.5 text-base font-extrabold tracking-widest text-[#56d364] shadow-[0_0_24px_rgba(63,185,80,0.25)] transition hover:bg-[#3fb950] hover:text-[#0d1117] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Play className="h-5 w-5 fill-current" />
                      &gt; START UNLOCK SESSION
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#3fb950]/50 bg-[#3fb950]/10 px-4 py-3 text-xs">
                      <span className="flex items-center gap-2 font-bold text-[#56d364]">
                        <span className="inline-block h-2.5 w-2.5 animate-ping rounded-full bg-[#56d364]" />
                        [ ARMED ] awaiting {Math.max(0, requiredPhones - tappedCount)}{" "}
                        more {session?.mode === "countdown" ? "holding" : "tap(s)"}...
                      </span>
                      <button
                        type="button"
                        onClick={() => updateSessionSettings({ status: "lobby" })}
                        className="rounded border border-[#30363d] bg-[#0d1117] px-2.5 py-1 text-[11px] text-[#6e7681] transition hover:border-[#ff7b72] hover:text-[#ff7b72]"
                      >
                        PAUSE / EDIT
                      </button>
                    </div>
                  )}
                </div>
              </section>

              {/* RIGHT: QR CODE + PHONE ICONS ROW + CODE CHRISTMAS TREE */}
              <section className="cmd-subpanel flex flex-col items-center justify-between gap-4 rounded-lg p-4 lg:col-span-5">
                <div className="w-full text-center">
                  <p className="text-xs font-bold tracking-[0.22em] text-[#79c0ff]">
                    // SCAN TO JOIN
                  </p>

                  <div className="mx-auto mt-3 inline-flex rounded-xl border-2 border-[#3fb950]/70 bg-white p-3.5 shadow-[0_0_28px_rgba(63,185,80,0.22)]">
                    {loading || !joinUrl ? (
                      <div className="flex h-48 w-48 items-center justify-center text-xs text-slate-600">
                        Generating QR...
                      </div>
                    ) : (
                      <QRCodeSVG
                        value={joinUrl}
                        size={200}
                        level="M"
                        includeMargin={false}
                        bgColor="#ffffff"
                        fgColor="#0d1117"
                      />
                    )}
                  </div>

                  {/* Room Code + Copyable LAN URL */}
                  <div className="mt-3 flex flex-col items-center gap-1.5">
                    <div className="inline-flex items-center gap-2.5 rounded border border-[#30363d] bg-[#0d1117] px-3.5 py-1.5">
                      <span className="text-[11px] text-[#6e7681]">CODE</span>
                      <span className="text-xl font-extrabold tracking-[0.24em] text-[#ff7b72]">
                        {session?.id ?? "------"}
                      </span>
                    </div>

                    {joinUrl && (
                      <button
                        type="button"
                        onClick={handleCopyUrl}
                        className="inline-flex items-center gap-1.5 text-[11px] text-[#6e7681] transition hover:text-[#56d364]"
                      >
                        {copied ? (
                          <>
                            <Check className="h-3 w-3 text-[#56d364]" />
                            <span className="text-[#56d364]">Copied URL!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            <span className="max-w-[270px] truncate">{joinUrl}</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {/* Grid of Phone Icons (shows all required phones up to 60, shrinking when > 12) */}
                <div className="w-full border-y border-[#21262d] py-3">
                  <div
                    className={`grid place-items-center gap-1.5 ${phoneGridColsClass}`}
                  >
                    {Array.from({ length: phoneSlotCount }, (_, idx) => {
                      const p = participants[idx];
                      const isJoined = Boolean(p);
                      const isTapped = Boolean(p?.tapped);
                      return (
                        <div
                          key={idx}
                          title={
                            isTapped
                              ? `phone_${pad2(idx + 1)} ready`
                              : isJoined
                              ? `phone_${pad2(idx + 1)} connected`
                              : `slot ${pad2(idx + 1)} empty`
                          }
                          className={`flex items-center justify-center border transition-all duration-300 ${phoneIconBoxClass} ${
                            isTapped
                              ? "border-[#56d364] bg-[#3fb950]/25 text-[#56d364] shadow-[0_0_12px_rgba(86,211,100,0.6)]"
                              : isJoined
                              ? "border-[#3fb950]/80 bg-[#3fb950]/15 text-[#3fb950] shadow-[0_0_8px_rgba(63,185,80,0.35)]"
                              : "border-[#21262d] bg-[#0d1117] text-[#30363d]"
                          }`}
                        >
                          <Smartphone className={phoneIconSvgClass} />
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Small Code Christmas Tree */}
                <CodeChristmasTree unlocked={isUnlocked} compact />
              </section>
            </div>
          )}
        </div>
      </TerminalShell>
    </div>
  );
}
