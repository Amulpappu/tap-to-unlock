"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Minus, Plus, Timer, Zap } from "lucide-react";
import { AsciiHeader, BootSequence } from "@/components/AsciiBanner";
import { BinaryRain } from "@/components/BinaryRain";
import { SetupBanner } from "@/components/SetupBanner";
import { TerminalShell } from "@/components/TerminalShell";
import { primeAudio } from "@/lib/audio";
import { MAX_PHONES } from "@/lib/config";
import {
  generateSessionCode,
  getSupabaseClient,
  isSupabaseConfigured,
} from "@/lib/supabase";
import type { SessionRow, UnlockMode } from "@/types/database";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function HostSetupInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editCode = (searchParams.get("edit") ?? "").toUpperCase().trim();

  const [requiredPhones, setRequiredPhones] = useState(6);
  const [mode, setMode] = useState<UnlockMode>("fill");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);

  // If returning from Lobby via "SETTINGS", load that room's current settings
  useEffect(() => {
    if (!editCode || !isSupabaseConfigured) return;

    let cancelled = false;
    const loadExisting = async () => {
      const supabase = getSupabaseClient();
      const { data } = await supabase
        .from("sessions")
        .select("*")
        .eq("id", editCode)
        .maybeSingle();

      if (!cancelled && data) {
        const s = data as SessionRow;
        setRequiredPhones(Math.min(MAX_PHONES, Math.max(1, s.required_phones)));
        setMode(s.mode);
      }
    };

    loadExisting();
    return () => {
      cancelled = true;
    };
  }, [editCode]);

  const handleCreateOrSave = async () => {
    if (!isSupabaseConfigured || submitting) return;
    primeAudio();
    setSubmitting(true);
    setError(null);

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

    const clamped = Math.min(MAX_PHONES, Math.max(1, requiredPhones));
    const supabase = getSupabaseClient();

    if (editCode) {
      const { error: updateErr } = await supabase
        .from("sessions")
        .update({
          required_phones: clamped,
          mode,
          status: "lobby",
          countdown_ends_at: null,
          unlocked_at: null,
        })
        .eq("id", editCode);

      if (updateErr) {
        setError(updateErr.message);
        setSubmitting(false);
        return;
      }

      router.push(`/host/room/${editCode}`);
      return;
    }

    const newCode = generateSessionCode();
    const { data, error: insertErr } = await supabase
      .from("sessions")
      .insert({
        id: newCode,
        required_phones: clamped,
        mode,
        status: "lobby",
        countdown_ends_at: null,
        unlocked_at: null,
      })
      .select()
      .single();

    if (insertErr || !data) {
      setError(
        insertErr?.message ?? "Failed to create room. Check Supabase connection."
      );
      setSubmitting(false);
      return;
    }

    router.push(`/host/room/${data.id}`);
  };

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-[#0d1117]">
      <BinaryRain />

      <TerminalShell muted={muted} onToggleMute={() => setMuted((m) => !m)}>
        <div className="flex min-h-0 flex-1 flex-col">
          {!isSupabaseConfigured && <SetupBanner />}

          {/* Boot lines + ASCII MERRY CHRISTMAS + subtitle */}
          <BootSequence />
          <AsciiHeader />

          {/* Centered Terminal Config Prompt Panel (NO QR, NO phone icons) */}
          <div className="flex min-h-0 flex-1 items-center justify-center py-2">
            <div className="cmd-subpanel w-full max-w-2xl rounded-xl border border-[#30363d] p-6 sm:p-8">
              <div className="mb-6 border-b border-[#21262d] pb-3">
                <p className="font-mono text-sm font-bold text-[#56d364] sm:text-base">
                  $ configure --session{editCode ? ` --room ${editCode}` : ""}
                </p>
                <p className="mt-1 text-xs text-[#6e7681]">
                  // set device count and unlock protocol before opening the lobby
                </p>
              </div>

              {error && (
                <div className="mb-5 rounded border border-[#ff7b72]/50 bg-[#ff7b72]/10 px-3.5 py-2.5 text-xs text-[#ff7b72]">
                  [ ERR ] {error}
                </div>
              )}

              <div className="space-y-6">
                {/* > SELECT PHONES: [ - ] 06 [ + ] (1-60) */}
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[#3fb950]">&gt;</span>
                    <span className="text-sm font-extrabold tracking-wider text-[#e6edf3] sm:text-base">
                      SELECT PHONES:
                    </span>
                    <span className="text-xs text-[#6e7681]">(1–{MAX_PHONES})</span>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={requiredPhones <= 1}
                      onClick={() =>
                        setRequiredPhones((v) => Math.max(1, v - 1))
                      }
                      aria-label="Decrease required phones"
                      className="flex h-12 w-12 items-center justify-center rounded-lg border border-[#30363d] bg-[#0d1117] text-[#e6edf3] transition hover:border-[#3fb950] hover:text-[#56d364] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Minus className="h-5 w-5" />
                    </button>

                    <div className="relative">
                      <input
                        type="number"
                        min={1}
                        max={MAX_PHONES}
                        value={requiredPhones}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10);
                          if (!Number.isNaN(val)) {
                            setRequiredPhones(
                              Math.min(MAX_PHONES, Math.max(1, val))
                            );
                          }
                        }}
                        aria-label="Required phones count"
                        className="h-12 w-24 rounded-lg border-2 border-[#3fb950]/60 bg-[#0d1117] text-center text-2xl font-extrabold tracking-widest text-[#56d364] focus:border-[#56d364] focus:outline-none"
                      />
                      <span className="pointer-events-none absolute -top-2.5 right-2 bg-[#0d1117] px-1 text-[10px] font-bold text-[#79c0ff]">
                        {pad2(requiredPhones)}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={requiredPhones >= MAX_PHONES}
                      onClick={() =>
                        setRequiredPhones((v) => Math.min(MAX_PHONES, v + 1))
                      }
                      aria-label="Increase required phones"
                      className="flex h-12 w-12 items-center justify-center rounded-lg border border-[#30363d] bg-[#0d1117] text-[#e6edf3] transition hover:border-[#3fb950] hover:text-[#56d364] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Plus className="h-5 w-5" />
                    </button>
                  </div>
                </div>

                {/* > MODE: ( FILL: all tap to unlock ) ( COUNTDOWN: 3-2-1 hold ) */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[#3fb950]">&gt;</span>
                    <span className="text-sm font-extrabold tracking-wider text-[#e6edf3] sm:text-base">
                      MODE:
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <button
                      type="button"
                      onClick={() => setMode("fill")}
                      className={`flex items-center gap-3 rounded-lg border-2 px-4 py-3.5 text-left transition ${
                        mode === "fill"
                          ? "border-[#3fb950] bg-[#3fb950]/15 text-[#56d364] shadow-[0_0_20px_rgba(63,185,80,0.2)]"
                          : "border-[#21262d] bg-[#0d1117] text-[#6e7681] hover:border-[#30363d]"
                      }`}
                    >
                      <Zap className="h-5 w-5 shrink-0" />
                      <div>
                        <p className="text-xs font-extrabold tracking-wider sm:text-sm">
                          FILL
                        </p>
                        <p className="text-[11px] opacity-85">
                          all tap to unlock
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setMode("countdown")}
                      className={`flex items-center gap-3 rounded-lg border-2 px-4 py-3.5 text-left transition ${
                        mode === "countdown"
                          ? "border-[#ff7b72] bg-[#ff7b72]/15 text-[#ff7b72] shadow-[0_0_20px_rgba(255,123,114,0.2)]"
                          : "border-[#21262d] bg-[#0d1117] text-[#6e7681] hover:border-[#30363d]"
                      }`}
                    >
                      <Timer className="h-5 w-5 shrink-0" />
                      <div>
                        <p className="text-xs font-extrabold tracking-wider sm:text-sm">
                          COUNTDOWN
                        </p>
                        <p className="text-[11px] opacity-85">3-2-1 hold</p>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Big "> CREATE ROOM_" button */}
                <div className="pt-2">
                  <button
                    type="button"
                    disabled={submitting || !isSupabaseConfigured}
                    onClick={handleCreateOrSave}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-[#3fb950] bg-[#3fb950]/15 px-6 py-4 text-lg font-extrabold tracking-widest text-[#56d364] shadow-[0_0_28px_rgba(63,185,80,0.28)] transition hover:bg-[#3fb950] hover:text-[#0d1117] disabled:cursor-not-allowed disabled:opacity-50 sm:text-xl"
                  >
                    {submitting
                      ? "> INITIALIZING..."
                      : editCode
                      ? "> UPDATE & OPEN ROOM_"
                      : "> CREATE ROOM_"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </TerminalShell>
    </div>
  );
}

export default function HostSetupPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-dvh w-screen items-center justify-center bg-[#0d1117] font-mono text-sm text-[#56d364]">
          $ loading setup terminal...
        </div>
      }
    >
      <HostSetupInner />
    </Suspense>
  );
}
