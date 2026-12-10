"use client";

import { useState } from "react";
import Link from "next/link";
import { Monitor, Smartphone } from "lucide-react";
import { BinaryRain } from "@/components/BinaryRain";
import { CodeChristmasTree } from "@/components/CodeChristmasTree";
import { TerminalShell } from "@/components/TerminalShell";
import { WATERMARK_SUBTITLE } from "@/lib/config";

export default function HomePage() {
  const [muted, setMuted] = useState(false);

  return (
    <div className="relative min-h-dvh">
      <BinaryRain />

      <TerminalShell
        muted={muted}
        onToggleMute={() => setMuted((m) => !m)}
        windowTitle="~/cyber-christmas — bash"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-col items-center text-center">
          <h1 className="retro-title text-4xl font-extrabold leading-none tracking-wider sm:text-6xl lg:text-7xl">
            MERRY CHRISTMAS
          </h1>
          <p className="mt-3 text-sm font-semibold tracking-wide text-[#56d364] sm:text-lg">
            // {WATERMARK_SUBTITLE}
          </p>

          <div className="my-7">
            <CodeChristmasTree />
          </div>

          <div className="grid w-full max-w-xl grid-cols-1 gap-4 sm:grid-cols-2">
            <Link
              href="/host"
              className="terminal-panel group flex flex-col items-center gap-2 rounded-2xl border-[#3fb950]/45 p-6 transition hover:-translate-y-0.5 hover:border-[#3fb950] hover:shadow-[0_0_28px_rgba(63,185,80,0.28)]"
            >
              <Monitor className="h-9 w-9 text-[#56d364] transition group-hover:scale-110" />
              <span className="text-lg font-extrabold text-[#e6edf3]">
                OPEN /host
              </span>
              <span className="text-xs text-[#7d96a6]">
                Big screen / TV with QR code &amp; controls
              </span>
            </Link>

            <Link
              href="/join"
              className="terminal-panel group flex flex-col items-center gap-2 rounded-2xl border-[#ff7b72]/45 p-6 transition hover:-translate-y-0.5 hover:border-[#ff7b72] hover:shadow-[0_0_28px_rgba(255,123,114,0.28)]"
            >
              <Smartphone className="h-9 w-9 text-[#ff7b72] transition group-hover:scale-110" />
              <span className="text-lg font-extrabold text-[#e6edf3]">
                OPEN /join
              </span>
              <span className="text-xs text-[#7d96a6]">
                Student phone tap-to-unlock screen
              </span>
            </Link>
          </div>
        </div>
      </TerminalShell>
    </div>
  );
}
