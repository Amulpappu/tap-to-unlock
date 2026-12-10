"use client";

import { useState } from "react";
import Link from "next/link";
import { Monitor, Smartphone } from "lucide-react";
import { AsciiHeader, BootSequence } from "@/components/AsciiBanner";
import { BinaryRain } from "@/components/BinaryRain";
import { CodeChristmasTree } from "@/components/CodeChristmasTree";
import { TerminalShell } from "@/components/TerminalShell";

export default function HomePage() {
  const [muted, setMuted] = useState(false);

  return (
    <div className="relative min-h-dvh bg-[#0d1117]">
      <BinaryRain />

      <TerminalShell muted={muted} onToggleMute={() => setMuted((m) => !m)}>
        <div className="flex flex-1 flex-col justify-between">
          <BootSequence />
          <AsciiHeader />

          <div className="mx-auto my-4 flex w-full max-w-2xl flex-col items-center gap-6">
            <CodeChristmasTree compact />

            <div className="grid w-full grid-cols-1 gap-4 sm:grid-cols-2">
              <Link
                href="/host"
                className="cmd-subpanel group flex flex-col items-center gap-2 rounded-lg border-[#3fb950]/45 p-6 text-center transition hover:-translate-y-0.5 hover:border-[#56d364] hover:shadow-[0_0_24px_rgba(63,185,80,0.28)]"
              >
                <Monitor className="h-9 w-9 text-[#56d364] transition group-hover:scale-110" />
                <span className="text-base font-extrabold text-[#e6edf3]">
                  &gt; OPEN /host
                </span>
                <span className="text-xs text-[#6e7681]">
                  Big screen / TV with QR code &amp; controls
                </span>
              </Link>

              <Link
                href="/join"
                className="cmd-subpanel group flex flex-col items-center gap-2 rounded-lg border-[#ff7b72]/45 p-6 text-center transition hover:-translate-y-0.5 hover:border-[#ff7b72] hover:shadow-[0_0_24px_rgba(255,123,114,0.28)]"
              >
                <Smartphone className="h-9 w-9 text-[#ff7b72] transition group-hover:scale-110" />
                <span className="text-base font-extrabold text-[#e6edf3]">
                  &gt; OPEN /join
                </span>
                <span className="text-xs text-[#6e7681]">
                  Student phone tap-to-unlock screen
                </span>
              </Link>
            </div>
          </div>
        </div>
      </TerminalShell>
    </div>
  );
}
