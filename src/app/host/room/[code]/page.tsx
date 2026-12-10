"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import {
  Check,
  Copy,
  Play,
  RotateCcw,
  Settings,
  Smartphone,
} from "lucide-react";
import { BinaryRain } from "@/components/BinaryRain";
import { SetupBanner } from "@/components/SetupBanner";
import { TerminalShell } from "@/components/TerminalShell";
import { UnlockSequence } from "@/components/UnlockSequence";
import { playCountdownTick, playTapBeep, primeAudio } from "@/lib/audio";
import { COUNTDOWN_DURATION_MS, MAX_PHONES } from "@/lib/config";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import type { ParticipantRow, SessionRow } from "@/types/database";

const SPINNER_FRAMES = ["|", "/", "-", "\\"];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function shortHex8(id: string): string {
  return id.replace(/-/g, "").slice(0, 8).toLowerCase();
}

function truncNick(name: string): string {
  const clean = (name || "anon").trim();
  return clean.length > 8 ? clean.slice(0, 8) : clean;
}

export default function HostRoomLobbyPage() {
  const params = useParams<{ code: string }>();
  const roomCode = (params?.code ?? "").toUpperCase().trim();

  const [session, setSession] = useState<SessionRow | null>(null);
  const [participants, setParticipants] = useState<ParticipantRow[]>([]);
  const [loadingRoom, setLoadingRoom] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [qrOrigin, setQrOrigin] = useState("");
  const [countdownSec, setCountdownSec] = useState<number | null>(null);
  const [abortBanner, setAbortBanner] = useState(false);

  // ~2s terminal boot animation on entering the room
  const [bootStep, setBootStep] = useState<0 | 1 | 2 | 3>(0);
  const [spinnerIdx, setSpinnerIdx] = useState(0);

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
  const logContainerRef = useRef<HTMLDivElement | null>(null);

  // ~2s terminal loading sequence when opening the lobby
  useEffect(() => {
    const t1 = window.setTimeout(() => setBootStep(1), 550);
    const t2 = window.setTimeout(() => setBootStep(2), 1150);
    const t3 = window.setTimeout(() => setBootStep(3), 1950);
    const spin = window.setInterval(() => {
      setSpinnerIdx((i) => (i + 1) % SPINNER_FRAMES.length);
    }, 110);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearInterval(spin);
    };
  }, [roomCode]);

  // Resolve QR origin: production always uses window.location.origin; dev swaps localhost with LAN IP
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

  // Load room & participants on mount / refresh
  useEffect(() => {
    if (!roomCode || !isSupabaseConfigured) {
      setLoadingRoom(false);
      return;
    }

    let cancelled = false;
    const load = async () => {
      setLoadingRoom(true);
      setError(null);
      const supabase = getSupabaseClient();
      const { data, error: fetchErr } = await supabase
        .from("sessions")
        .select("*")
        .eq("id", roomCode)
        .maybeSingle();

      if (cancelled) return;

      if (fetchErr || !data) {
        setError(`Room "${roomCode}" not found. Create a new room from Setup.`);
        setLoadingRoom(false);
        return;
      }

      setSession(data as SessionRow);
      const { data: rows } = await supabase
        .from("participants")
        .select("*")
        .eq("session_id", roomCode)
        .order("joined_at", { ascending: true });

      if (!cancelled && rows) {
        setParticipants(rows as ParticipantRow[]);
      }
      setLoadingRoom(false);
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [roomCode]);

  // Realtime subscription (HOST ONLY listens to participants + presence pruning + throttled counts broadcast)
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

  // Auto-scroll live log to newest bottom entry
  useEffect(() => {
    const el = logContainerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [participants, joinedCount]);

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

  const handleStartUnlock = async () => {
    if (!session || !isSupabaseConfigured) return;
    primeAudio();
    unlockingRef.current = false;
    setAbortBanner(false);

    const supabase = getSupabaseClient();
    const { data } = await supabase
      .from("sessions")
      .update({ status: "armed" })
      .eq("id", session.id)
      .select()
      .single();
    if (data) setSession(data as SessionRow);
  };

  const handlePauseToLobby = async () => {
    if (!session || !isSupabaseConfigured) return;
    const supabase = getSupabaseClient();
    const { data } = await supabase
      .from("sessions")
      .update({ status: "lobby", countdown_ends_at: null })
      .eq("id", session.id)
      .select()
      .single();
    if (data) setSession(data as SessionRow);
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

  const joinUrl =
    session?.id && qrOrigin ? `${qrOrigin}/join?code=${session.id}` : "";
  const shortDisplayUrl = joinUrl.replace(/^https?:\/\//, "");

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
  const allJoined = joinedCount >= requiredPhones;

  const displayCount = isArmed ? tappedCount : joinedCount;
  const progressPct = Math.min(
    100,
    Math.round((displayCount / Math.max(1, requiredPhones)) * 100)
  );

  // Adaptive phone grid sizing so 1..60 icons + nicknames always fit cleanly
  const isDense = requiredPhones > 30;
  const isMedium = requiredPhones > 12 && requiredPhones <= 30;
  const gridColsClass = isDense
    ? "grid-cols-6 sm:grid-cols-10 xl:grid-cols-12"
    : isMedium
    ? "grid-cols-5 sm:grid-cols-6 xl:grid-cols-8"
    : "grid-cols-3 sm:grid-cols-4 xl:grid-cols-6";
  const iconBoxClass = isDense
    ? "h-7 w-7 rounded"
    : isMedium
    ? "h-9 w-9 rounded-md"
    : "h-12 w-12 rounded-lg";
  const iconSvgClass = isDense
    ? "h-3.5 w-3.5"
    : isMedium
    ? "h-4 w-4"
    : "h-6 w-6";

  // Build last 6 log entries (newest at bottom)
  const logLines = useMemo(() => {
    const entries = participants.map((p, idx) => ({
      key: p.id,
      type: "join" as const,
      index: idx + 1,
      nickname: p.nickname,
      hex: shortHex8(p.id),
      tapped: p.tapped,
    }));
    const sliceCount = allJoined ? 5 : 6;
    return entries.slice(-sliceCount);
  }, [participants, allJoined]);

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-[#0d1117]">
      <BinaryRain />

      <TerminalShell
        muted={muted}
        onToggleMute={() => setMuted((m) => !m)}
        headerRight={
          <div className="flex items-center gap-1.5">
            <Link
              href={`/host?edit=${roomCode}`}
              title="Back to room settings"
              className="inline-flex items-center gap-1 rounded border border-[#30363d] bg-[#0d1117] px-2 py-1 text-[11px] font-semibold text-[#8b949e] transition hover:border-[#79c0ff] hover:text-[#79c0ff]"
            >
              <Settings className="h-3 w-3" />
              <span className="hidden sm:inline">SETTINGS</span>
            </Link>
            <button
              type="button"
              onClick={handleResetSession}
              title="Reset session"
              className="inline-flex items-center gap-1 rounded border border-[#30363d] bg-[#0d1117] px-2 py-1 text-[11px] font-semibold text-[#8b949e] transition hover:border-[#ff7b72] hover:text-[#ff7b72]"
            >
              <RotateCcw className="h-3 w-3" />
              <span className="hidden sm:inline">RESET</span>
            </button>
          </div>
        }
      >
        {!isSupabaseConfigured && <SetupBanner />}

        {error ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
            <p className="rounded-lg border border-[#ff7b72]/50 bg-[#ff7b72]/10 px-5 py-3 text-sm text-[#ff7b72]">
              [ ERR ] {error}
            </p>
            <Link
              href="/host"
              className="rounded-lg border-2 border-[#3fb950] bg-[#3fb950]/15 px-5 py-2.5 text-sm font-bold text-[#56d364] transition hover:bg-[#3fb950] hover:text-[#0d1117]"
            >
              &gt; BACK TO SETUP
            </Link>
          </div>
        ) : isUnlocked && session ? (
          /* EDGE-TO-EDGE FULL-SCREEN UNLOCK SEQUENCE */
          <UnlockSequence
            sessionId={session.id}
            unlockedAt={session.unlocked_at}
            muted={muted}
            onToggleMute={() => setMuted((m) => !m)}
            isHost
            onReset={handleResetSession}
          />
        ) : bootStep < 3 || loadingRoom ? (
          /* ~2s TERMINAL LOADING ANIMATION ON ROOM ENTER */
          <div className="flex flex-1 items-center justify-center">
            <div className="cmd-subpanel w-full max-w-2xl rounded-xl border border-[#30363d] p-6 font-mono text-sm sm:p-8 sm:text-base">
              <p className="font-bold text-[#e6edf3]">
                <span className="text-[#3fb950]">$ </span>
                ./open-room --code{" "}
                <span className="text-[#ff7b72]">{roomCode}</span>
              </p>

              <div className="mt-4 space-y-2.5">
                <p>
                  {bootStep >= 1 ? (
                    <span className="font-bold text-[#56d364]">[  OK  ]</span>
                  ) : (
                    <span className="font-bold text-[#d29922]">[ .... ]</span>
                  )}{" "}
                  <span className="text-[#e6edf3]">generating secure QR</span>
                </p>

                {bootStep >= 1 && (
                  <p>
                    {bootStep >= 2 ? (
                      <span className="font-bold text-[#56d364]">[  OK  ]</span>
                    ) : (
                      <span className="font-bold text-[#d29922]">[ .... ]</span>
                    )}{" "}
                    <span className="text-[#e6edf3]">
                      opening realtime socket
                    </span>
                  </p>
                )}

                {bootStep >= 2 && (
                  <p>
                    <span className="font-bold text-[#79c0ff]">
                      [  {SPINNER_FRAMES[spinnerIdx]}   ]
                    </span>{" "}
                    <span className="text-[#e6edf3]">waiting for devices</span>
                  </p>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* TV LOBBY: LEFT (~45% BIG QR) + RIGHT (~55% COUNTERS, PHONE GRID, LIVE LOG, START) */
          <div className="lobby-fade-in flex min-h-0 flex-1 flex-col gap-5 lg:flex-row">
            {/* LEFT (~45%): BIG QR CODE (min 420px on TV) + ROOM CODE + SHORT URL */}
            <section className="cmd-subpanel flex flex-col items-center justify-center rounded-xl p-5 lg:w-[45%] lg:p-6">
              <p
                className="font-extrabold tracking-[0.26em] text-[#79c0ff]"
                style={{ fontSize: "clamp(12px, 1.1vw, 18px)" }}
              >
                // SCAN TO JOIN
              </p>

              <div className="mt-4 flex items-center justify-center rounded-2xl border-4 border-[#3fb950]/75 bg-white p-4 shadow-[0_0_40px_rgba(63,185,80,0.28)]">
                {joinUrl ? (
                  <div className="h-[260px] w-[260px] sm:h-[320px] sm:w-[320px] xl:h-[420px] xl:w-[420px]">
                    <QRCodeSVG
                      value={joinUrl}
                      size={420}
                      level="M"
                      includeMargin={false}
                      bgColor="#ffffff"
                      fgColor="#0d1117"
                      className="h-full w-full"
                    />
                  </div>
                ) : (
                  <div className="flex h-[260px] w-[260px] items-center justify-center text-xs text-slate-600 xl:h-[420px] xl:w-[420px]">
                    Generating QR...
                  </div>
                )}
              </div>

              {/* Big Room Code */}
              <p
                className="mt-5 font-black tracking-[0.28em] text-[#ff7b72]"
                style={{ fontSize: "clamp(28px, 2.8vw, 48px)" }}
              >
                {roomCode}
              </p>

              {/* Short Join URL */}
              {joinUrl && (
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="mt-1.5 inline-flex items-center gap-2 rounded border border-[#21262d] bg-[#0d1117] px-3 py-1.5 text-xs text-[#79c0ff] transition hover:border-[#3fb950] hover:text-[#56d364] sm:text-sm"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#56d364]" />
                      <span className="text-[#56d364]">Copied link!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5 shrink-0" />
                      <span className="max-w-[360px] truncate">
                        {shortDisplayUrl}
                      </span>
                    </>
                  )}
                </button>
              )}
            </section>

            {/* RIGHT (~55%): COUNTERS + PROGRESS BAR + PHONE GRID + LIVE LOG + START BUTTON */}
            <section className="flex min-h-0 flex-1 flex-col justify-between gap-4 lg:w-[55%]">
              {/* Top: PHONES CONNECTED X / N + Thick Green Progress Bar */}
              <div className="cmd-subpanel shrink-0 rounded-xl p-4 sm:p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2
                    className="font-extrabold tracking-wider text-[#e6edf3]"
                    style={{ fontSize: "clamp(18px, 1.9vw, 32px)" }}
                  >
                    PHONES CONNECTED{" "}
                    <span className="text-[#56d364]">
                      {joinedCount} / {requiredPhones}
                    </span>
                  </h2>

                  <div className="flex items-center gap-3">
                    {isArmed && (
                      <span className="rounded border border-[#ff7b72]/50 bg-[#ff7b72]/15 px-2.5 py-0.5 text-xs font-extrabold text-[#ff7b72] sm:text-sm">
                        {session?.mode === "countdown" ? "HOLDING" : "TAPPED"}{" "}
                        {tappedCount}/{requiredPhones}
                      </span>
                    )}
                    <span
                      className="font-black text-[#56d364]"
                      style={{ fontSize: "clamp(18px, 1.7vw, 28px)" }}
                    >
                      {progressPct}%
                    </span>
                  </div>
                </div>

                {/* Thick green progress bar with smooth animation & ready pulse */}
                <div
                  className={`relative mt-3 h-7 w-full overflow-hidden rounded-md border border-[#3fb950]/50 bg-[#0d1117] ${
                    allJoined ? "bar-ready-pulse" : ""
                  }`}
                >
                  <div
                    className="h-full bg-gradient-to-r from-[#2ea043] via-[#3fb950] to-[#56d364] transition-all duration-500 ease-out"
                    style={{ width: `${progressPct}%` }}
                  />
                  <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs font-extrabold tracking-widest text-[#e6edf3] drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)]">
                    {isArmed
                      ? `${tappedCount} / ${requiredPhones} READY (${progressPct}%)`
                      : `${joinedCount} / ${requiredPhones} CONNECTED (${progressPct}%)`}
                  </span>
                </div>

                {/* Countdown Banner when COUNTDOWN mode is ticking */}
                {isArmed && countdownSec !== null && (
                  <div className="mt-3 flex items-center justify-between rounded-lg border-2 border-[#ff7b72] bg-[#ff7b72]/15 px-4 py-2.5">
                    <div>
                      <p className="text-xs font-extrabold tracking-widest text-[#ff7b72] sm:text-sm">
                        [ SYNC ] COUNTDOWN ACTIVE — KEEP HOLDING!
                      </p>
                      <p className="text-xs text-[#e6edf3]">
                        All {requiredPhones} phones locked in sync...
                      </p>
                    </div>
                    <span className="text-4xl font-black text-[#ff7b72] sm:text-5xl">
                      {countdownSec}
                    </span>
                  </div>
                )}

                {isArmed && abortBanner && countdownSec === null && (
                  <p className="mt-2 text-xs font-bold text-[#ff7b72]">
                    [ WARN ] someone released early :: everyone hold together!
                  </p>
                )}
              </div>

              {/* Middle: PHONE GRID (N phone icons + nicknames + coral check on tap) */}
              <div className="cmd-subpanel flex min-h-0 flex-1 flex-col rounded-xl p-4">
                <div className="mb-2.5 flex shrink-0 items-center justify-between text-[11px] font-semibold text-[#6e7681]">
                  <span>
                    // DEVICE MATRIX ({session?.mode?.toUpperCase() ?? "FILL"} MODE)
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="text-[#56d364]">● JOINED</span>
                    <span className="text-[#ff7b72]">✓ TAPPED</span>
                  </span>
                </div>

                <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto">
                  <div
                    className={`grid w-full place-items-center gap-x-2 gap-y-2.5 ${gridColsClass}`}
                  >
                    {Array.from({ length: requiredPhones }, (_, idx) => {
                      const p = participants[idx];
                      const isJoined = Boolean(p);
                      const isTapped = Boolean(p?.tapped);

                      return (
                        <div
                          key={p ? p.id : `empty-${idx}`}
                          className={`flex flex-col items-center ${
                            isJoined ? "phone-pop-in" : ""
                          }`}
                        >
                          <div
                            className={`relative flex items-center justify-center border transition-colors duration-200 ${iconBoxClass} ${
                              isTapped
                                ? "border-[#ff7b72] bg-[#ff7b72]/25 text-[#ff7b72] shadow-[0_0_16px_rgba(255,123,114,0.6)]"
                                : isJoined
                                ? "border-[#56d364] bg-[#3fb950]/20 text-[#56d364] shadow-[0_0_14px_rgba(63,185,80,0.45)]"
                                : "border-[#21262d] bg-[#0d1117] text-[#30363d]"
                            }`}
                          >
                            <Smartphone className={iconSvgClass} />
                            {isTapped && (
                              <span className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#ff7b72] text-[#0d1117] shadow">
                                <Check className="h-2.5 w-2.5 stroke-[3.5]" />
                              </span>
                            )}
                          </div>

                          <span
                            className={`mt-1 max-w-[60px] truncate text-center font-mono ${
                              isDense ? "text-[9px]" : "text-[10px]"
                            } ${
                              isTapped
                                ? "font-bold text-[#ff7b72]"
                                : isJoined
                                ? "font-semibold text-[#e6edf3]"
                                : "text-[#30363d]"
                            }`}
                          >
                            {isJoined ? truncNick(p.nickname) : `--`}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Bottom: LIVE LOG (last 6 lines, auto-scroll) */}
              <div className="cmd-subpanel shrink-0 rounded-xl p-3.5">
                <div
                  ref={logContainerRef}
                  className="h-[116px] space-y-1 overflow-y-auto pr-1 font-mono text-xs leading-relaxed"
                >
                  {logLines.length === 0 ? (
                    <p className="text-[#6e7681]">
                      [ WAIT ] listening on QR socket :: awaiting phone_01...
                    </p>
                  ) : (
                    logLines.map((line) => (
                      <p key={line.key} className="truncate">
                        <span className="font-bold text-[#56d364]">[ OK ]</span>{" "}
                        <span className="text-[#79c0ff]">
                          phone_{pad2(line.index)}
                        </span>{" "}
                        <span className="text-[#e6edf3]">
                          ({truncNick(line.nickname)})
                        </span>{" "}
                        <span className="text-[#6e7681]">
                          handshake via QR ::
                        </span>{" "}
                        <span className="text-[#8b949e]">{line.hex}</span>{" "}
                        <span className="text-[#3fb950]">
                          [{line.index}/{requiredPhones}]
                        </span>
                        {line.tapped && (
                          <span className="ml-1.5 font-bold text-[#ff7b72]">
                            ✓ TAPPED
                          </span>
                        )}
                      </p>
                    ))
                  )}

                  {allJoined && (
                    <p className="font-bold text-[#56d364]">
                      [ READY ] all devices connected
                    </p>
                  )}
                </div>
              </div>

              {/* Action Bar — cleanly above the dedicated footer row */}
              <div className="shrink-0">
                {!isArmed ? (
                  allJoined ? (
                    <button
                      type="button"
                      onClick={handleStartUnlock}
                      className="flex w-full items-center justify-center gap-3 rounded-xl border-2 border-[#56d364] bg-[#3fb950]/20 px-6 py-4 text-lg font-extrabold tracking-widest text-[#56d364] shadow-[0_0_32px_rgba(86,211,100,0.4)] transition hover:bg-[#3fb950] hover:text-[#0d1117]"
                    >
                      <Play className="h-5 w-5 fill-current" />
                      &gt; START UNLOCK SESSION
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#21262d] bg-[#10161e] px-4 py-3 text-xs text-[#6e7681]">
                      <span>
                        Waiting for{" "}
                        <strong className="text-[#e6edf3]">
                          {requiredPhones - joinedCount}
                        </strong>{" "}
                        more phone{requiredPhones - joinedCount === 1 ? "" : "s"}{" "}
                        to scan QR...
                      </span>
                      <button
                        type="button"
                        onClick={handleStartUnlock}
                        className="rounded border border-[#30363d] bg-[#0d1117] px-3 py-1.5 text-[11px] font-bold text-[#8b949e] transition hover:border-[#3fb950] hover:text-[#56d364]"
                      >
                        &gt; START EARLY
                      </button>
                    </div>
                  )
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border-2 border-[#3fb950]/60 bg-[#3fb950]/10 px-4 py-3 text-xs sm:text-sm">
                    <span className="flex items-center gap-2 font-extrabold text-[#56d364]">
                      <span className="inline-block h-2.5 w-2.5 animate-ping rounded-full bg-[#56d364]" />
                      [ ARMED ] awaiting{" "}
                      {Math.max(0, requiredPhones - tappedCount)} more{" "}
                      {session?.mode === "countdown" ? "holding" : "tap(s)"}...
                    </span>
                    <button
                      type="button"
                      onClick={handlePauseToLobby}
                      className="rounded border border-[#30363d] bg-[#0d1117] px-3 py-1 text-xs text-[#8b949e] transition hover:border-[#ff7b72] hover:text-[#ff7b72]"
                    >
                      PAUSE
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
