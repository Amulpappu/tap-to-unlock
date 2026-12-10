"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Fingerprint, Lock, LogOut, Unlock } from "lucide-react";
import { AsciiHeader, BootSequence } from "@/components/AsciiBanner";
import { BinaryRain } from "@/components/BinaryRain";
import { CelebrationEffects } from "@/components/CelebrationEffects";
import { CodeChristmasTree } from "@/components/CodeChristmasTree";
import { SetupBanner } from "@/components/SetupBanner";
import { TerminalShell } from "@/components/TerminalShell";
import {
  playCountdownTick,
  playTapBeep,
  playUnlockFanfare,
  primeAudio,
  triggerVibrate,
} from "@/lib/audio";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import type { ParticipantRow, SessionRow } from "@/types/database";

const JOIN_STORAGE_KEY = "cyber_xmas_participant_v1";

interface StoredJoin {
  sessionId: string;
  participantId: string;
  nickname: string;
}

interface CountsBroadcast {
  joined: number;
  tapped: number;
  required: number;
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
  const [counts, setCounts] = useState<CountsBroadcast>({
    joined: 1,
    tapped: 0,
    required: 1,
  });
  const [countdownSec, setCountdownSec] = useState<number | null>(null);
  const [isHolding, setIsHolding] = useState(false);

  const lastTickRef = useRef<number | null>(null);
  const participantIdRef = useRef<string | null>(null);
  const unlockCuePlayedRef = useRef(false);

  useEffect(() => {
    participantIdRef.current = participant?.id ?? null;
  }, [participant?.id]);

  // Fire sound + vibration once when session unlocks; reset flags when host resets to lobby
  useEffect(() => {
    if (session?.status === "unlocked") {
      if (!unlockCuePlayedRef.current) {
        unlockCuePlayedRef.current = true;
        playUnlockFanfare(muted);
        triggerVibrate([100, 60, 140, 60, 260]);
      }
    } else {
      unlockCuePlayedRef.current = false;
      if (session?.status === "lobby") {
        setIsHolding(false);
        setParticipant((prev) => (prev ? { ...prev, tapped: false } : prev));
      }
    }
  }, [session?.status, muted]);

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
          const s = sessionData as SessionRow;
          setSession(s);
          setParticipant(activeParticipant);
          setCounts((prev) => ({
            ...prev,
            required: s.required_phones,
          }));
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

  // Handle tab close / navigation away with sendBeacon so host count stays accurate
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

  // Scale-safe Realtime subscription for 60 phones:
  // - ONLY listens to postgres_changes on this ONE sessions row (no participants subscription!)
  // - Listens to throttled "counts" broadcasts from the host
  // - Tracks its own presence key without subscribing to presence sync events
  useEffect(() => {
    if (!session?.id || !participant?.id || !isSupabaseConfigured) return;

    const supabase = getSupabaseClient();
    const sessionId = session.id;
    const myId = participant.id;

    const syncOwnState = async () => {
      const [{ data: sData }, { data: meData }] = await Promise.all([
        supabase.from("sessions").select("*").eq("id", sessionId).maybeSingle(),
        supabase.from("participants").select("*").eq("id", myId).maybeSingle(),
      ]);
      if (sData) {
        const s = sData as SessionRow;
        setSession(s);
        setCounts((prev) => ({ ...prev, required: s.required_phones }));
      }
      if (meData) {
        setParticipant(meData as ParticipantRow);
      }
    };

    const channel = supabase
      .channel(`host-room:${sessionId}`, {
        config: {
          broadcast: { self: false },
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
          const updated = payload.new as SessionRow;
          setSession(updated);
          setCounts((prev) => ({
            ...prev,
            required: updated.required_phones,
          }));
        }
      )
      .on("broadcast", { event: "counts" }, ({ payload }) => {
        const data = payload as Partial<CountsBroadcast>;
        if (
          typeof data?.joined === "number" &&
          typeof data?.tapped === "number" &&
          typeof data?.required === "number"
        ) {
          setCounts({
            joined: data.joined,
            tapped: data.tapped,
            required: data.required,
          });
        }
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await channel.track({
            participant_id: myId,
          });
        }
      });

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        syncOwnState();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      supabase.removeChannel(channel);
    };
  }, [session?.id, participant?.id]);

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

    const s = sessionData as SessionRow;
    const p = created as ParticipantRow;
    sessionStorage.setItem(
      JOIN_STORAGE_KEY,
      JSON.stringify({
        sessionId: cleanCode,
        participantId: p.id,
        nickname: p.nickname,
      })
    );

    setSession(s);
    setParticipant(p);
    setCounts({
      joined: 1,
      tapped: 0,
      required: s.required_phones,
    });
    playTapBeep(muted, true);
    triggerVibrate(40);
    setJoining(false);
  };

  const setTappedState = useCallback(
    async (nextTapped: boolean) => {
      if (!participant || !session || session.status !== "armed") return;
      primeAudio();

      setParticipant((prev) => (prev ? { ...prev, tapped: nextTapped } : prev));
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
    setIsHolding(false);
  };

  const joinedCount = counts.joined;
  const tappedCount = counts.tapped;
  const requiredPhones = session?.required_phones ?? counts.required ?? 1;
  const remainingNeeded = Math.max(0, requiredPhones - tappedCount);
  const isArmed = session?.status === "armed";
  const isUnlocked = session?.status === "unlocked";
  const isCountdownMode = session?.mode === "countdown";

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-[#0d1117]">
      <BinaryRain />

      <TerminalShell
        muted={muted}
        onToggleMute={() => setMuted((m) => !m)}
        headerRight={
          participant && (
            <button
              type="button"
              onClick={handleLeaveRoom}
              className="inline-flex items-center gap-1 rounded border border-[#30363d] bg-[#0d1117] px-2 py-1 text-[11px] text-[#6e7681] transition hover:border-[#ff7b72]/60 hover:text-[#ff7b72]"
            >
              <LogOut className="h-3 w-3" />
              <span>EXIT</span>
            </button>
          )
        }
      >
        <div className="flex min-h-0 flex-1 flex-col">
          {!isSupabaseConfigured && <SetupBanner />}

          <BootSequence compact />
          <AsciiHeader compact />

          {/* STAGE A: UNLOCKED — Lightweight Terminal Celebration (NO photos/videos loaded on phones!) */}
          {isUnlocked && session ? (
            <div className="relative flex flex-1 flex-col items-center justify-center gap-5 px-2 text-center">
              <CelebrationEffects active />

              <div className="access-granted-pulse w-full max-w-md rounded-xl border-2 border-[#56d364] bg-[#0f2419]/90 px-5 py-6">
                <p className="text-lg font-extrabold tracking-wider text-[#56d364] sm:text-2xl">
                  [ ACCESS GRANTED ] — LOOK AT THE TV 📺
                </p>
                <p className="mt-3 text-xs text-[#79c0ff] sm:text-sm">
                  // synchronized reveal playing on the big screen
                </p>
                <p className="mt-1.5 text-[11px] text-[#6e7681]">
                  [ OK ] festive.payload executed :: MERRY CHRISTMAS 🎄
                </p>
              </div>

              <CodeChristmasTree unlocked compact />
            </div>
          ) : !participant || !session ? (
            /* STAGE B: NICKNAME + ROOM CODE FORM */
            <div className="mx-auto mt-2 w-full max-w-md flex-1">
              <form
                onSubmit={handleJoinRoom}
                className="cmd-subpanel space-y-4 rounded-lg p-5"
              >
                <div className="flex justify-center">
                  <CodeChristmasTree compact />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="room-code"
                    className="block text-[11px] font-bold uppercase tracking-widest text-[#79c0ff]"
                  >
                    // ROOM CODE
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
                    className="w-full rounded border border-[#30363d] bg-[#0d1117] px-4 py-3 text-center text-xl font-extrabold tracking-[0.25em] text-[#ff7b72] placeholder:text-[#6e7681] focus:border-[#3fb950] focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="nickname"
                    className="block text-[11px] font-bold uppercase tracking-widest text-[#6e7681]"
                  >
                    // HANDLE <span className="font-normal">(optional)</span>
                  </label>
                  <input
                    id="nickname"
                    type="text"
                    value={nicknameInput}
                    onChange={(e) => setNicknameInput(e.target.value)}
                    placeholder="e.g. cyber_node"
                    maxLength={20}
                    autoComplete="off"
                    className="w-full rounded border border-[#30363d] bg-[#0d1117] px-4 py-3 text-sm text-[#e6edf3] placeholder:text-[#6e7681] focus:border-[#3fb950] focus:outline-none"
                  />
                </div>

                {error && (
                  <p className="rounded border border-[#ff7b72]/40 bg-[#ff7b72]/10 px-3 py-2 text-xs text-[#ff7b72]">
                    [ ERR ] {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={joining || !isSupabaseConfigured}
                  className="w-full rounded-lg border-2 border-[#3fb950] bg-[#3fb950]/15 px-5 py-3.5 text-sm font-extrabold tracking-widest text-[#56d364] shadow-[0_0_24px_rgba(63,185,80,0.22)] transition hover:bg-[#3fb950] hover:text-[#0d1117] disabled:opacity-50"
                >
                  {joining ? "CONNECTING..." : "> CONNECT TO HOST"}
                </button>
              </form>
            </div>
          ) : (
            /* STAGE C: JOINED — GIANT CORAL TAP / HOLD TO UNLOCK BUTTON */
            <div className="mx-auto mt-2 flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4">
              {/* Terminal Live Status Box */}
              <div className="cmd-subpanel w-full rounded-lg p-3.5 text-xs">
                <div className="flex items-center justify-between border-b border-[#21262d] pb-2">
                  <span className="font-bold text-[#56d364]">
                    // NODE HANDSHAKE ACTIVE
                  </span>
                  <span className="rounded border border-[#30363d] bg-[#0d1117] px-2 py-0.5 text-[11px] font-bold tracking-widest text-[#ff7b72]">
                    {session.id}
                  </span>
                </div>

                <div className="mt-2 space-y-1 font-mono">
                  <p className="text-[#6e7681]">
                    <span className="font-bold text-[#56d364]">[ OK ]</span>{" "}
                    node ={" "}
                    <span className="font-semibold text-[#79c0ff]">
                      {participant.nickname}
                    </span>
                  </p>
                  <p className="text-[#6e7681]">
                    <span className="font-bold text-[#56d364]">[ OK ]</span>{" "}
                    phones.connected ={" "}
                    <span className="font-bold text-[#e6edf3]">
                      {joinedCount}/{requiredPhones}
                    </span>
                  </p>
                  <p className="text-[#6e7681]">
                    <span className="font-bold text-[#d29922]">[WAIT]</span>{" "}
                    {!isArmed
                      ? "awaiting host START signal..."
                      : countdownSec !== null
                      ? `HOLD STEADY :: ${countdownSec}...`
                      : remainingNeeded > 0
                      ? `Waiting for ${remainingNeeded} more… (${tappedCount}/${requiredPhones} ready)`
                      : "unlock sequence triggered..."}
                  </p>
                </div>
              </div>

              {/* Countdown Big Number on Phone */}
              {isArmed && countdownSec !== null && (
                <div className="w-full rounded-lg border-2 border-[#ff7b72] bg-[#ff7b72]/15 py-2.5 text-center shadow-[0_0_28px_rgba(255,123,114,0.35)]">
                  <p className="text-[11px] font-bold tracking-widest text-[#ff7b72]">
                    KEEP HOLDING!
                  </p>
                  <p className="text-5xl font-black text-[#ff7b72]">
                    {countdownSec}
                  </p>
                </div>
              )}

              {/* Giant Coral TAP TO UNLOCK / HOLD TO UNLOCK Button */}
              <div className="relative my-2 flex items-center justify-center">
                {isArmed && !participant.tapped && (
                  <span
                    aria-hidden="true"
                    className="unlock-pulse pointer-events-none absolute h-56 w-56 rounded-full border-2 border-[#ff7b72]"
                  />
                )}

                {isCountdownMode ? (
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
                        ? "cursor-not-allowed border-[#21262d] bg-[#121820] text-[#6e7681]"
                        : participant.tapped
                        ? "scale-95 border-[#56d364] bg-[#3fb950] text-[#0d1117] shadow-[0_0_52px_rgba(86,211,100,0.7)]"
                        : "border-[#ff7b72] bg-[#ff7b72] text-[#0d1117] shadow-[0_0_46px_rgba(255,123,114,0.55)] active:scale-95"
                    }`}
                  >
                    <Fingerprint className="mb-2 h-12 w-12" />
                    <span className="text-xl tracking-wider">
                      {!isArmed
                        ? "STANDBY"
                        : participant.tapped
                        ? "HOLDING..."
                        : "HOLD TO UNLOCK"}
                    </span>
                    <span className="mt-1 px-4 text-[11px] font-semibold opacity-80">
                      {!isArmed
                        ? "Waiting for host"
                        : participant.tapped
                        ? "Do not let go!"
                        : "Press & hold together"}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!isArmed}
                    onClick={() => setTappedState(!participant.tapped)}
                    className={`relative flex h-56 w-56 touch-manipulation select-none flex-col items-center justify-center rounded-full border-4 text-center font-extrabold transition-all duration-150 ${
                      !isArmed
                        ? "cursor-not-allowed border-[#21262d] bg-[#121820] text-[#6e7681]"
                        : participant.tapped
                        ? "scale-95 border-[#56d364] bg-[#3fb950] text-[#0d1117] shadow-[0_0_52px_rgba(86,211,100,0.7)]"
                        : "border-[#ff7b72] bg-[#ff7b72] text-[#0d1117] shadow-[0_0_46px_rgba(255,123,114,0.55)] active:scale-95"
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
                        ? "Waiting for host"
                        : participant.tapped
                        ? "Tap again to cancel"
                        : "Tap when ready"}
                    </span>
                  </button>
                )}
              </div>

              {/* Live Ready Pill */}
              <div className="rounded border border-[#30363d] bg-[#0d1117] px-4 py-2 text-xs font-bold text-[#e6edf3]">
                {!isArmed ? (
                  <span className="text-[#79c0ff]">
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
        </div>
      </TerminalShell>
    </div>
  );
}

export default function JoinPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-dvh w-screen items-center justify-center bg-[#0d1117] font-mono text-sm text-[#56d364]">
          $ loading join terminal...
        </div>
      }
    >
      <JoinScreenInner />
    </Suspense>
  );
}
