"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "next/navigation";
import { Fingerprint, Lock, LogOut, Unlock } from "lucide-react";
import { BinaryRain } from "@/components/BinaryRain";
import { CodeChristmasTree } from "@/components/CodeChristmasTree";
import { SetupBanner } from "@/components/SetupBanner";
import { TerminalShell } from "@/components/TerminalShell";
import { UnlockSequence } from "@/components/UnlockSequence";
import {
  playCountdownTick,
  playTapBeep,
  primeAudio,
  triggerVibrate,
} from "@/lib/audio";
import { WATERMARK_SUBTITLE } from "@/lib/config";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import type { ParticipantRow, SessionRow } from "@/types/database";

const JOIN_STORAGE_KEY = "cyber_xmas_participant_v1";

interface StoredJoin {
  sessionId: string;
  participantId: string;
  nickname: string;
}

function JoinScreenInner() {
  const searchParams = useSearchParams();
  const initialCode = (searchParams.get("code") ?? "").toUpperCase().trim();

  const [codeInput, setCodeInput] = useState(initialCode);
  const [nicknameInput, setNicknameInput] = useState("");
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);

  const [session, setSession] = useState<SessionRow | null>(null);
  const [participant, setParticipant] = useState<ParticipantRow | null>(null);
  const [participants, setParticipants] = useState<ParticipantRow[]>([]);
  const [countdownSec, setCountdownSec] = useState<number | null>(null);
  const [isHolding, setIsHolding] = useState(false);

  const lastTickRef = useRef<number | null>(null);
  const participantIdRef = useRef<string | null>(null);

  useEffect(() => {
    participantIdRef.current = participant?.id ?? null;
  }, [participant?.id]);

  // Restore session if the phone refreshed in the same room
  useEffect(() => {
    if (!isSupabaseConfigured) return;

    const raw = sessionStorage.getItem(JOIN_STORAGE_KEY);
    if (!raw) return;

    let cancelled = false;
    const restore = async () => {
      try {
        const saved = JSON.parse(raw) as StoredJoin;
        if (initialCode && saved.sessionId !== initialCode) return;

        const supabase = getSupabaseClient();
        const { data: sessionData } = await supabase
          .from("sessions")
          .select("*")
          .eq("id", saved.sessionId)
          .maybeSingle();

        if (!sessionData || cancelled) {
          sessionStorage.removeItem(JOIN_STORAGE_KEY);
          return;
        }

        // Check if participant row still exists; if pruned during refresh, recreate it
        const { data: existingParticipant } = await supabase
          .from("participants")
          .select("*")
          .eq("id", saved.participantId)
          .maybeSingle();

        let activeParticipant = existingParticipant as ParticipantRow | null;
        if (!activeParticipant) {
          const { data: recreated } = await supabase
            .from("participants")
            .insert({
              session_id: saved.sessionId,
              nickname: saved.nickname || "anon",
              tapped: false,
            })
            .select()
            .single();
          if (recreated) {
            activeParticipant = recreated as ParticipantRow;
            sessionStorage.setItem(
              JOIN_STORAGE_KEY,
              JSON.stringify({
                sessionId: saved.sessionId,
                participantId: activeParticipant.id,
                nickname: activeParticipant.nickname,
              })
            );
          }
        }

        if (!cancelled && activeParticipant) {
          setSession(sessionData as SessionRow);
          setParticipant(activeParticipant);
        }
      } catch {
        sessionStorage.removeItem(JOIN_STORAGE_KEY);
      }
    };

    restore();
    return () => {
      cancelled = true;
    };
  }, [initialCode]);

  // Handle tab close / navigation away with sendBeacon so count stays accurate
  useEffect(() => {
    const handleLeaveBeacon = () => {
      const pid = participantIdRef.current;
      if (!pid) return;
      const payload = JSON.stringify({ participantId: pid });
      if (navigator.sendBeacon) {
        navigator.sendBeacon("/api/leave", payload);
      } else {
        fetch("/api/leave", {
          method: "POST",
          body: payload,
          keepalive: true,
        }).catch(() => {});
      }
    };

    window.addEventListener("pagehide", handleLeaveBeacon);
    return () => {
      window.removeEventListener("pagehide", handleLeaveBeacon);
    };
  }, []);

  // Subscribe to Realtime updates + Presence while joined
  useEffect(() => {
    if (!session?.id || !participant?.id || !isSupabaseConfigured) return;

    const supabase = getSupabaseClient();
    const sessionId = session.id;
    const myId = participant.id;

    const syncAll = async () => {
      const [{ data: sData }, { data: pRows }] = await Promise.all([
        supabase.from("sessions").select("*").eq("id", sessionId).maybeSingle(),
        supabase
          .from("participants")
          .select("*")
          .eq("session_id", sessionId)
          .order("joined_at", { ascending: true }),
      ]);
      if (sData) setSession(sData as SessionRow);
      if (pRows) {
        const list = pRows as ParticipantRow[];
        setParticipants(list);
        const me = list.find((p) => p.id === myId);
        if (me) setParticipant(me);
      }
    };

    const channel = supabase
      .channel(`host-room:${sessionId}`, {
        config: {
          presence: {
            key: myId,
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
          } else if (payload.eventType === "UPDATE") {
            const row = payload.new as ParticipantRow;
            setParticipants((prev) =>
              prev.map((p) => (p.id === row.id ? row : p))
            );
            if (row.id === myId) {
              setParticipant(row);
            }
          } else if (payload.eventType === "DELETE") {
            const oldRow = payload.old as Partial<ParticipantRow>;
            if (oldRow?.id) {
              setParticipants((prev) => prev.filter((p) => p.id !== oldRow.id));
            } else {
              syncAll();
            }
          }
        }
      )
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await channel.track({
            participant_id: myId,
            nickname: participant.nickname,
          });
          syncAll();
        }
      });

    // Re-sync if phone wakes from sleep / switches back to tab
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        syncAll();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      supabase.removeChannel(channel);
    };
  }, [session?.id, participant?.id, participant?.nickname]);

  // Countdown tick timer on phone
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
      } else {
        const sec = Math.min(3, Math.ceil(remaining / 1000));
        setCountdownSec(sec);
        if (lastTickRef.current !== sec) {
          lastTickRef.current = sec;
          playCountdownTick(muted, sec);
          triggerVibrate(45);
        }
      }
    }, 80);

    return () => window.clearInterval(interval);
  }, [session, muted]);

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSupabaseConfigured) return;

    primeAudio();
    const cleanCode = codeInput.toUpperCase().trim();
    if (!cleanCode) {
      setError("Enter the 6-character room code shown on the big screen.");
      return;
    }

    setJoining(true);
    setError(null);

    const supabase = getSupabaseClient();
    const { data: sessionData, error: findErr } = await supabase
      .from("sessions")
      .select("*")
      .eq("id", cleanCode)
      .maybeSingle();

    if (findErr || !sessionData) {
      setError(`Room "${cleanCode}" not found. Check the code on the host screen.`);
      setJoining(false);
      return;
    }

    const finalNickname =
      nicknameInput.trim().slice(0, 20) ||
      `node-${Math.floor(10 + Math.random() * 89)}`;

    const { data: created, error: joinErr } = await supabase
      .from("participants")
      .insert({
        session_id: cleanCode,
        nickname: finalNickname,
        tapped: false,
      })
      .select()
      .single();

    if (joinErr || !created) {
      setError(joinErr?.message ?? "Failed to join room.");
      setJoining(false);
      return;
    }

    const p = created as ParticipantRow;
    sessionStorage.setItem(
      JOIN_STORAGE_KEY,
      JSON.stringify({
        sessionId: cleanCode,
        participantId: p.id,
        nickname: p.nickname,
      })
    );

    setSession(sessionData as SessionRow);
    setParticipant(p);
    playTapBeep(muted, true);
    triggerVibrate(40);
    setJoining(false);
  };

  const setTappedState = useCallback(
    async (nextTapped: boolean) => {
      if (!participant || !session || session.status !== "armed") return;
      primeAudio();

      // Optimistic local state
      setParticipant((prev) => (prev ? { ...prev, tapped: nextTapped } : prev));
      setParticipants((prev) =>
        prev.map((p) => (p.id === participant.id ? { ...p, tapped: nextTapped } : p))
      );

      playTapBeep(muted, nextTapped);
      triggerVibrate(nextTapped ? 55 : 20);

      const supabase = getSupabaseClient();
      await supabase
        .from("participants")
        .update({ tapped: nextTapped })
        .eq("id", participant.id);
    },
    [participant, session, muted]
  );

  const handleLeaveRoom = async () => {
    if (participant && isSupabaseConfigured) {
      const supabase = getSupabaseClient();
      await supabase.from("participants").delete().eq("id", participant.id);
    }
    sessionStorage.removeItem(JOIN_STORAGE_KEY);
    setParticipant(null);
    setSession(null);
    setParticipants([]);
    setIsHolding(false);
  };

  const joinedCount = participants.length;
  const tappedCount = useMemo(
    () => participants.filter((p) => p.tapped).length,
    [participants]
  );

  const requiredPhones = session?.required_phones ?? 1;
  const remainingNeeded = Math.max(0, requiredPhones - tappedCount);
  const isArmed = session?.status === "armed";
  const isUnlocked = session?.status === "unlocked";
  const isCountdownMode = session?.mode === "countdown";

  return (
    <div className="relative min-h-dvh">
      <BinaryRain />

      <TerminalShell
        muted={muted}
        onToggleMute={() => setMuted((m) => !m)}
        windowTitle="~/cyber-christmas/join — mobile"
        headerRight={
          participant && (
            <button
              type="button"
              onClick={handleLeaveRoom}
              className="inline-flex items-center gap-1 rounded-md border border-[#1e3440] bg-[#0b141a]/80 px-2 py-1 text-xs text-[#8b949e] transition hover:border-[#ff7b72]/60 hover:text-[#ff7b72]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>LEAVE</span>
            </button>
          )
        }
      >
        {!isSupabaseConfigured && <SetupBanner />}

        {/* Title */}
        <div className="mb-4 text-center">
          <h1 className="retro-title text-3xl font-extrabold leading-none tracking-wider sm:text-5xl">
            MERRY CHRISTMAS
          </h1>
          <p className="mt-1.5 text-xs font-semibold text-[#56d364] sm:text-sm">
            // {WATERMARK_SUBTITLE}
          </p>
        </div>

        {/* STAGE A: UNLOCKED — Synced Pixel Reveal + Video */}
        {isUnlocked && session ? (
          <UnlockSequence
            unlockedAt={session.unlocked_at}
            muted={muted}
            onToggleMute={() => setMuted((m) => !m)}
          />
        ) : !participant || !session ? (
          /* STAGE B: NICKNAME + ROOM CODE FORM */
          <div className="mx-auto w-full max-w-md">
            <form
              onSubmit={handleJoinRoom}
              className="terminal-panel space-y-4 rounded-2xl p-5 sm:p-6"
            >
              <div className="flex justify-center">
                <CodeChristmasTree compact />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="room-code"
                  className="block text-xs font-bold uppercase tracking-wider text-[#56d364]"
                >
                  Room Code
                </label>
                <input
                  id="room-code"
                  type="text"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                  placeholder="e.g. XMAS42"
                  maxLength={8}
                  autoCapitalize="characters"
                  autoComplete="off"
                  className="w-full rounded-xl border border-[#1e3440] bg-[#081015] px-4 py-3 text-center text-xl font-extrabold tracking-[0.25em] text-[#ff7b72] placeholder:text-[#485c68] focus:border-[#3fb950] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="nickname"
                  className="block text-xs font-bold uppercase tracking-wider text-[#8b949e]"
                >
                  Nickname <span className="font-normal opacity-70">(optional)</span>
                </label>
                <input
                  id="nickname"
                  type="text"
                  value={nicknameInput}
                  onChange={(e) => setNicknameInput(e.target.value)}
                  placeholder="e.g. arjun_sec"
                  maxLength={20}
                  autoComplete="off"
                  className="w-full rounded-xl border border-[#1e3440] bg-[#081015] px-4 py-3 text-sm text-[#e6edf3] placeholder:text-[#485c68] focus:border-[#3fb950] focus:outline-none"
                />
              </div>

              {error && (
                <p className="rounded-lg border border-[#ff7b72]/40 bg-[#2b1012]/80 px-3 py-2 text-xs text-[#ff7b72]">
                  [ ERR ] {error}
                </p>
              )}

              <button
                type="submit"
                disabled={joining || !isSupabaseConfigured}
                className="w-full rounded-xl border-2 border-[#3fb950] bg-[#3fb950]/15 px-5 py-3.5 text-base font-extrabold tracking-wider text-[#56d364] shadow-[0_0_24px_rgba(63,185,80,0.22)] transition hover:bg-[#3fb950] hover:text-[#0b141a] disabled:opacity-50"
              >
                {joining ? "CONNECTING..." : "> JOIN SESSION"}
              </button>
            </form>
          </div>
        ) : (
          /* STAGE C: JOINED — BIG TAP / HOLD TO UNLOCK BUTTON */
          <div className="mx-auto flex w-full max-w-md flex-col items-center gap-4">
            {/* Terminal Live Status Box */}
            <div className="terminal-panel w-full rounded-2xl p-4 text-xs sm:text-sm">
              <div className="flex items-center justify-between border-b border-[#1e3440] pb-2">
                <span className="font-bold text-[#56d364]">
                  $ sudo merry-christmas
                </span>
                <span className="rounded bg-[#081015] px-2 py-0.5 text-[11px] font-bold tracking-widest text-[#ff7b72]">
                  {session.id}
                </span>
              </div>

              <div className="mt-2.5 space-y-1">
                <p className="text-[#8b949e]">
                  <span className="text-[#3fb950]">[ OK ]</span> node ={" "}
                  <span className="font-semibold text-[#e6edf3]">
                    {participant.nickname}
                  </span>
                </p>
                <p className="text-[#8b949e]">
                  <span className="text-[#3fb950]">[ OK ]</span> phones.connected ={" "}
                  <span className="font-bold text-[#e6edf3]">
                    {joinedCount}/{requiredPhones}
                  </span>
                </p>
                <p className="text-[#8b949e]">
                  <span className="text-[#f0b429]">[WAIT]</span>{" "}
                  {!isArmed
                    ? "waiting for host to press START..."
                    : countdownSec !== null
                    ? `HOLD STEADY! ${countdownSec}...`
                    : remainingNeeded > 0
                    ? `Waiting for ${remainingNeeded} more… (${tappedCount} / ${requiredPhones} ready)`
                    : "Unlocking..."}
                </p>
              </div>
            </div>

            {/* Countdown Big Number on Phone */}
            {isArmed && countdownSec !== null && (
              <div className="w-full rounded-2xl border-2 border-[#ff7b72] bg-[#ff7b72]/15 py-3 text-center shadow-[0_0_28px_rgba(255,123,114,0.35)]">
                <p className="text-xs font-bold tracking-widest text-[#ff7b72]">
                  KEEP HOLDING!
                </p>
                <p className="text-5xl font-black text-[#ff7b72]">{countdownSec}</p>
              </div>
            )}

            {/* Main Giant Unlock Button */}
            <div className="relative my-2 flex items-center justify-center">
              {isArmed && !participant.tapped && (
                <span
                  aria-hidden="true"
                  className="unlock-pulse pointer-events-none absolute h-56 w-56 rounded-full border-2 border-[#ff7b72]"
                />
              )}

              {isCountdownMode ? (
                /* COUNTDOWN MODE: PRESS & HOLD */
                <button
                  type="button"
                  disabled={!isArmed}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    if (!isArmed) return;
                    setIsHolding(true);
                    setTappedState(true);
                  }}
                  onPointerUp={() => {
                    if (!isHolding) return;
                    setIsHolding(false);
                    setTappedState(false);
                  }}
                  onPointerCancel={() => {
                    if (!isHolding) return;
                    setIsHolding(false);
                    setTappedState(false);
                  }}
                  onPointerLeave={() => {
                    if (!isHolding) return;
                    setIsHolding(false);
                    setTappedState(false);
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                  className={`relative flex h-56 w-56 touch-none select-none flex-col items-center justify-center rounded-full border-4 text-center font-extrabold transition-all duration-150 ${
                    !isArmed
                      ? "cursor-not-allowed border-[#1e3440] bg-[#0f1c24] text-[#485c68]"
                      : participant.tapped
                      ? "scale-95 border-[#56d364] bg-[#3fb950] text-[#0b141a] shadow-[0_0_50px_rgba(63,185,80,0.65)]"
                      : "border-[#ff7b72] bg-[#ff7b72] text-[#0b141a] shadow-[0_0_40px_rgba(255,123,114,0.45)] active:scale-95"
                  }`}
                >
                  <Fingerprint className="mb-2 h-12 w-12" />
                  <span className="text-xl tracking-wider">
                    {!isArmed
                      ? "LOCKED"
                      : participant.tapped
                      ? "HOLDING..."
                      : "HOLD TO UNLOCK"}
                  </span>
                  <span className="mt-1 px-4 text-[11px] font-semibold opacity-80">
                    {!isArmed
                      ? "Host starting soon"
                      : participant.tapped
                      ? "Don't let go!"
                      : "Press & hold together"}
                  </span>
                </button>
              ) : (
                /* FILL MODE: TAP TO UNLOCK */
                <button
                  type="button"
                  disabled={!isArmed}
                  onClick={() => setTappedState(!participant.tapped)}
                  className={`relative flex h-56 w-56 touch-manipulation select-none flex-col items-center justify-center rounded-full border-4 text-center font-extrabold transition-all duration-150 ${
                    !isArmed
                      ? "cursor-not-allowed border-[#1e3440] bg-[#0f1c24] text-[#485c68]"
                      : participant.tapped
                      ? "scale-95 border-[#56d364] bg-[#3fb950] text-[#0b141a] shadow-[0_0_50px_rgba(63,185,80,0.65)]"
                      : "border-[#ff7b72] bg-[#ff7b72] text-[#0b141a] shadow-[0_0_40px_rgba(255,123,114,0.45)] active:scale-95"
                  }`}
                >
                  {participant.tapped ? (
                    <Unlock className="mb-2 h-12 w-12" />
                  ) : (
                    <Lock className="mb-2 h-12 w-12" />
                  )}
                  <span className="px-3 text-xl tracking-wider">
                    {!isArmed
                      ? "STANDBY"
                      : participant.tapped
                      ? "UNLOCKED!"
                      : "TAP TO UNLOCK"}
                  </span>
                  <span className="mt-1 px-4 text-[11px] font-semibold opacity-80">
                    {!isArmed
                      ? "Waiting for host..."
                      : participant.tapped
                      ? "Tap again to cancel"
                      : "Tap when ready"}
                  </span>
                </button>
              )}
            </div>

            {/* Live Ready Pill */}
            <div className="rounded-full border border-[#1e3440] bg-[#0f1b22]/90 px-4 py-2 text-xs font-bold text-[#e6edf3]">
              {!isArmed ? (
                <span className="text-[#58d1eb]">
                  {joinedCount} / {requiredPhones} phones in lobby
                </span>
              ) : remainingNeeded > 0 ? (
                <span>
                  <span className="text-[#56d364]">
                    {tappedCount} / {requiredPhones} ready
                  </span>{" "}
                  — Waiting for {remainingNeeded} more…
                </span>
              ) : (
                <span className="text-[#56d364]">ALL PHONES READY!</span>
              )}
            </div>
          </div>
        )}
      </TerminalShell>
    </div>
  );
}

export default function JoinPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-[#0b141a] font-mono text-sm text-[#56d364]">
          $ loading join terminal...
        </div>
      }
    >
      <JoinScreenInner />
    </Suspense>
  );
}
