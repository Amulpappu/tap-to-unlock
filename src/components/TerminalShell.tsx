"use client";

import { ReactNode } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { TERMINAL_PROMPT, TERMINAL_WINDOW_TITLE } from "@/lib/config";

interface TerminalShellProps {
  children: ReactNode;
  muted: boolean;
  onToggleMute: () => void;
  headerRight?: ReactNode;
  windowTitle?: string;
}

export function TerminalShell({
  children,
  muted,
  onToggleMute,
  headerRight,
  windowTitle = TERMINAL_WINDOW_TITLE,
}: TerminalShellProps) {
  return (
    <>
      {/* CRT Scanlines + Dark Vignette */}
      <div
        aria-hidden="true"
        className="crt-scanlines pointer-events-none fixed inset-0 z-20 opacity-45"
      />
      <div
        aria-hidden="true"
        className="crt-vignette pointer-events-none fixed inset-0 z-20"
      />

      <div className="relative z-10 flex min-h-dvh flex-col items-center justify-center p-2 sm:p-4 lg:p-6">
        {/* ONE unified CLAUDE CMD Terminal Window */}
        <div className="cmd-window flex min-h-[calc(100dvh-1rem)] w-full max-w-7xl flex-col overflow-hidden rounded-xl sm:min-h-[calc(100dvh-2.5rem)]">
          {/* Terminal Title Bar */}
          <header className="relative flex items-center justify-between border-b border-[#21262d] bg-[#161b22]/95 px-3.5 py-2.5">
            {/* Traffic-light window buttons */}
            <div className="z-10 flex shrink-0 items-center gap-2" aria-hidden="true">
              <span className="h-3 w-3 rounded-full bg-[#ff5f56]" />
              <span className="h-3 w-3 rounded-full bg-[#ffbd2e]" />
              <span className="h-3 w-3 rounded-full bg-[#27c93f]" />
            </div>

            {/* Centered title */}
            <div className="pointer-events-none absolute inset-x-0 flex justify-center px-24">
              <span className="truncate text-center text-[11px] font-semibold tracking-wide text-[#8b949e] sm:text-xs">
                {windowTitle}
              </span>
            </div>

            {/* Right controls */}
            <div className="z-10 flex shrink-0 items-center gap-1.5 sm:gap-2">
              {headerRight}
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
                title={muted ? "Muted" : "SFX On"}
                className="inline-flex items-center gap-1 rounded border border-[#30363d] bg-[#0d1117] px-2 py-1 text-[11px] text-[#6e7681] transition hover:border-[#3fb950]/60 hover:text-[#e6edf3]"
              >
                {muted ? (
                  <>
                    <VolumeX className="h-3.5 w-3.5 text-[#ff7b72]" />
                    <span className="hidden sm:inline">MUTE</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5 text-[#3fb950]" />
                    <span className="hidden sm:inline">SFX</span>
                  </>
                )}
              </button>
            </div>
          </header>

          {/* Terminal Session Body */}
          <main className="flex flex-1 flex-col justify-between p-4 sm:p-6">
            {children}

            {/* Bottom Prompt Line inside the same terminal */}
            <footer className="mt-5 flex items-center justify-between gap-3 border-t border-[#21262d] pt-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold">
                <span className="text-[#3fb950]">{TERMINAL_PROMPT}</span>
                <span className="cursor-blink inline-block h-3.5 w-2 bg-[#56d364]" />
              </div>
              <div className="hidden items-center gap-3 text-[11px] text-[#6e7681] sm:flex">
                <span className="text-[#ff7b72]">&lt;/&gt;</span>
                <span className="text-[#d29922]">{"{ }"}</span>
                <span className="text-[#79c0ff]">[LOCK]</span>
                <span className="text-[#3fb950]">01</span>
              </div>
            </footer>
          </main>
        </div>
      </div>
    </>
  );
}
