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
    <div className="relative z-10 flex min-h-dvh flex-col justify-between px-3 py-3 sm:px-6 sm:py-5">
      {/* macOS / Terminal Chrome Header */}
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 rounded-lg border border-[#1e3440] bg-[#0f1f28]/90 px-3.5 py-2.5 shadow-lg backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex shrink-0 items-center gap-1.5" aria-hidden="true">
            <span className="h-3 w-3 rounded-full bg-[#ff5f56]" />
            <span className="h-3 w-3 rounded-full bg-[#ffbd2e]" />
            <span className="h-3 w-3 rounded-full bg-[#27c93f]" />
          </div>
          <span className="truncate text-xs text-[#7d96a6] sm:text-sm">
            {windowTitle}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {headerRight}
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
            title={muted ? "Sound muted (click to unmute)" : "Sound on (click to mute)"}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#1e3440] bg-[#0b141a]/80 px-2.5 py-1 text-xs text-[#8b949e] transition hover:border-[#3fb950]/50 hover:text-[#e6edf3]"
          >
            {muted ? (
              <>
                <VolumeX className="h-3.5 w-3.5 text-[#ff7b72]" />
                <span className="hidden sm:inline">MUTED</span>
              </>
            ) : (
              <>
                <Volume2 className="h-3.5 w-3.5 text-[#3fb950]" />
                <span className="hidden sm:inline">SFX ON</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center py-4 sm:py-6">
        {children}
      </main>

      {/* Terminal Prompt Footer */}
      <footer className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 pt-2 text-xs sm:text-sm">
        <div className="flex items-center gap-2 font-semibold text-[#e6edf3]">
          <span className="text-[#3fb950]">{TERMINAL_PROMPT}</span>
          <span className="cursor-blink inline-block h-4 w-2.5 bg-[#3fb950]" />
        </div>
        <div className="hidden items-center gap-3 text-xs font-medium sm:flex">
          <span className="text-[#ff7b72]">&lt;/&gt;</span>
          <span className="text-[#f0b429]">{"{ }"}</span>
          <span className="text-[#f0b429]">0x1F</span>
          <span className="text-[#58d1eb]">#!/</span>
          <span className="text-[#58d1eb]">&amp;&amp;</span>
          <span className="text-[#ff7b72]">||</span>
        </div>
      </footer>
    </div>
  );
}
