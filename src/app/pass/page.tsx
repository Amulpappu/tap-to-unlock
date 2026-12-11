"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Lock, Search, ShieldCheck } from "lucide-react";
import { BinaryRain } from "@/components/BinaryRain";
import {
  CyberBPassCard,
  downloadPassPng,
  type StudentRecord,
} from "@/components/CyberBPassCard";
import { TerminalShell } from "@/components/TerminalShell";

const PASS_PIN = (process.env.NEXT_PUBLIC_PASS_PIN ?? "").trim();
const PIN_STORAGE_KEY = "cyber_b_pass_unlocked_v1";

export default function PassPage() {
  const [muted, setMuted] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);

  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string>("");
  const [downloading, setDownloading] = useState(false);

  const qrContainerRef = useRef<HTMLDivElement | null>(null);

  // Check sessionStorage for previously unlocked PIN
  useEffect(() => {
    if (!PASS_PIN) return;
    if (sessionStorage.getItem(PIN_STORAGE_KEY) === PASS_PIN) {
      setUnlocked(true);
    }
  }, []);

  // Load 49 students from /students.json once unlocked
  useEffect(() => {
    if (!unlocked) return;
    let cancelled = false;

    fetch("/students.json")
      .then((res) => res.json())
      .then((data: StudentRecord[]) => {
        if (cancelled) return;
        setStudents(data);
        if (data.length > 0) {
          // Default to LOHITH K if present, otherwise first student
          const defaultStudent =
            data.find((s) => s.rtc === "RTC2026BCY077") ?? data[0];
          setSelectedId(defaultStudent.id);
        }
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [unlocked]);

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!PASS_PIN) {
      setPinError("NEXT_PUBLIC_PASS_PIN is not configured in environment.");
      return;
    }
    if (pinInput.trim() === PASS_PIN) {
      sessionStorage.setItem(PIN_STORAGE_KEY, PASS_PIN);
      setPinError(null);
      setUnlocked(true);
    } else {
      setPinError("Invalid PIN. Access denied.");
    }
  };

  const filteredStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.name.toLowerCase().includes(q) || s.rtc.toLowerCase().includes(q)
    );
  }, [students, query]);

  const selectedStudent = useMemo(
    () => students.find((s) => s.id === selectedId) ?? students[0] ?? null,
    [students, selectedId]
  );

  const handleDownload = async () => {
    if (!selectedStudent || downloading) return;
    setDownloading(true);
    try {
      await downloadPassPng(selectedStudent, qrContainerRef.current);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-[#0d1117]">
      <BinaryRain />

      <TerminalShell
        muted={muted}
        onToggleMute={() => setMuted((m) => !m)}
        windowTitle="root@rathinam: ~/cyber-b/pass — CLAUDE CMD"
      >
        {!unlocked ? (
          /* PIN GATE */
          <div className="flex flex-1 items-center justify-center p-2">
            <form
              onSubmit={handlePinSubmit}
              className="cmd-subpanel w-full max-w-md space-y-5 rounded-xl border border-[#30363d] p-6 sm:p-8"
            >
              <div className="flex flex-col items-center text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[#00d4ff]/60 bg-[#00d4ff]/10 text-[#00d4ff]">
                  <Lock className="h-6 w-6" />
                </div>
                <p className="font-mono text-sm font-bold text-[#56d364]">
                  $ sudo access --cyber-b-pass
                </p>
                <p className="mt-1 text-xs text-[#6e7681]">
                  // enter class pass PIN to view &amp; download ID passes
                </p>
              </div>

              {!PASS_PIN ? (
                <div className="rounded border border-[#d29922]/50 bg-[#d29922]/10 px-3.5 py-2.5 text-xs text-[#d29922]">
                  [ WARN ] Set <code>NEXT_PUBLIC_PASS_PIN</code> in your
                  environment variables to enable /pass access.
                </div>
              ) : (
                <>
                  <input
                    type="password"
                    inputMode="numeric"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    placeholder="ENTER PIN"
                    autoFocus
                    className="w-full rounded-lg border border-[#30363d] bg-[#0d1117] px-4 py-3 text-center font-mono text-xl font-extrabold tracking-[0.35em] text-[#00d4ff] placeholder:tracking-widest placeholder:text-[#6e7681] focus:border-[#00d4ff] focus:outline-none"
                  />

                  {pinError && (
                    <p className="rounded border border-[#ff7b72]/40 bg-[#ff7b72]/10 px-3 py-2 text-center text-xs text-[#ff7b72]">
                      [ DENIED ] {pinError}
                    </p>
                  )}

                  <button
                    type="submit"
                    className="w-full rounded-lg border-2 border-[#00d4ff] bg-[#00d4ff]/15 px-5 py-3 font-mono text-sm font-extrabold tracking-widest text-[#00d4ff] transition hover:bg-[#00d4ff] hover:text-[#0d1117]"
                  >
                    &gt; UNLOCK PASS VAULT
                  </button>
                </>
              )}
            </form>
          </div>
        ) : (
          /* UNLOCKED PASS DIRECTORY + LIVE PASS PREVIEW */
          <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
            {/* LEFT: Searchable Student Roster (49 students) */}
            <section className="cmd-subpanel flex min-h-0 flex-col rounded-xl p-4 lg:w-[42%]">
              <div className="mb-3 flex items-center justify-between">
                <p className="font-mono text-xs font-bold tracking-wider text-[#00d4ff]">
                  // CYBER-B ROSTER ({students.length})
                </p>
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#56d364]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  VERIFIED
                </span>
              </div>

              {/* Search input */}
              <div className="relative mb-3">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6e7681]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search name or RTC number..."
                  className="w-full rounded-lg border border-[#30363d] bg-[#0d1117] py-2.5 pl-9 pr-3 text-xs text-[#e6edf3] placeholder:text-[#6e7681] focus:border-[#00d4ff] focus:outline-none"
                />
              </div>

              {/* Scrollable Student List */}
              <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
                {loading ? (
                  <p className="py-6 text-center text-xs text-[#6e7681]">
                    Loading students...
                  </p>
                ) : filteredStudents.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#6e7681]">
                    No matching student found.
                  </p>
                ) : (
                  filteredStudents.map((s) => {
                    const active = selectedStudent?.id === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSelectedId(s.id)}
                        className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition ${
                          active
                            ? "border-[#00d4ff] bg-[#00d4ff]/15 text-white shadow-[0_0_12px_rgba(0,212,255,0.22)]"
                            : "border-[#21262d] bg-[#0d1117]/80 text-[#8b949e] hover:border-[#30363d] hover:text-[#e6edf3]"
                        }`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={s.photo}
                          alt={s.name}
                          loading="lazy"
                          className="h-9 w-8 shrink-0 rounded border border-[#00d4ff]/50 bg-white object-cover object-top"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-[#e6edf3]">
                            {s.name}
                          </p>
                          <p className="font-mono text-[10px] text-[#00d4ff]">
                            {s.rtc || "SPECIAL PASS"}
                          </p>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            {/* RIGHT: Pass Preview + High-Res PNG Download */}
            <section className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto py-1">
              {selectedStudent && (
                <>
                  <div className="w-full max-w-[385px]">
                    <CyberBPassCard
                      student={selectedStudent}
                      qrContainerRef={qrContainerRef}
                    />
                  </div>

                  <button
                    type="button"
                    disabled={downloading}
                    onClick={handleDownload}
                    className="inline-flex items-center gap-2 rounded-lg border-2 border-[#00d4ff] bg-[#00d4ff]/15 px-5 py-2.5 font-mono text-xs font-extrabold tracking-widest text-[#00d4ff] shadow-[0_0_20px_rgba(0,212,255,0.25)] transition hover:bg-[#00d4ff] hover:text-[#0d1117] disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" />
                    {downloading ? "RENDERING PNG..." : "DOWNLOAD HIGH-RES PNG"}
                  </button>
                </>
              )}
            </section>
          </div>
        )}
      </TerminalShell>
    </div>
  );
}
