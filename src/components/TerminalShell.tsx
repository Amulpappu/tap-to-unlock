"use client";

import { ReactNode, useCallback, useEffect, useState } from "react";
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
  const [isFullscreen, setIsFullscreen] = useState(false);

  const toggleFullscreen = useCallback(() => {
    try {
      if (!document.fullscreenElement) {
        const res = document.documentElement.requestFullscreen?.();
        if (res && typeof res.catch === "function") {
          res.catch(() => {});
        }
      } else {
        const res = document.exitFullscreen?.();
        if (res && typeof res.catch === "function") {
          res.catch(() => {});
        }
      }
    } catch {
      // Ignore if fullscreen is blocked or unsupported
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    onFsChange();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "f" && e.key !== "F") return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      toggleFullscreen();
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [toggleFullscreen]);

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

      {/* Full-viewport 100vw x 100dvh CLAUDE CMD Terminal Window (no outer margin/padding, no page scrollbar) */}
      <div className="relative z-10 flex h-dvh w-screen flex-col overflow-hidden bg-[#0d1117]/90">
        {/* Terminal Title Bar */}
        <header className="relative flex shrink-0 items-center justify-between border-b border-[#21262d] bg-[#161b22]/95 px-3 py-2 sm:px-5 sm:py-2.5">
          {/* Traffic-light window buttons */}
          <div className="z-10 flex shrink-0 items-center gap-2" aria-hidden="true">
            <span className="h-3 w-3 rounded-full bg-[#ff5f56]" />
            <span className="h-3 w-3 rounded-full bg-[#ffbd2e]" />
            <span className="h-3 w-3 rounded-full bg-[#27c93f]" />
          </div>

          {/* Centered title */}
          <div className="pointer-events-none absolute inset-x-0 flex justify-center px-28">
            <span
              className="truncate text-center font-semibold tracking-wide text-[#8b949e]"
              style={{ fontSize: "clamp(10px, 0.85vw, 14px)" }}
            >
              {windowTitle}
            </span>
          </div>

          {/* Right controls */}
          <div className="z-10 flex shrink-0 items-center gap-1.5 sm:gap-2">
            {headerRight}
            <button
              type="button"
              onClick={toggleFullscreen}
              title="Toggle fullscreen (F)"
              className="inline-flex items-center gap-1 rounded border border-[#30363d] bg-[#0d1117] px-2 py-1 text-[11px] font-semibold text-[#8b949e] transition hover:border-[#79c0ff]/70 hover:text-[#79c0ff]"
            >
              <span aria-hidden="true">⛶</span>
              <span className="hidden md:inline">
                {isFullscreen ? "EXIT" : "FULLSCREEN"}
              </span>
            </button>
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

        {/* Terminal Session Body — uses all remaining height, never overlaps footer */}
        <main className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-3 sm:px-6 sm:py-4 lg:overflow-hidden lg:px-8 lg:py-4">
          <div className="flex min-h-0 flex-1 flex-col">{children}</div>
        </main>

        {/* Dedicated Footer Row — never overlaps buttons or content */}
        <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-[#21262d] bg-[#0d1117]/95 px-4 py-2 text-xs sm:px-6 lg:px-8">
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
      </div>
    </>
  );
}
