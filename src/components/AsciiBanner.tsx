"use client";

import { useEffect, useState } from "react";
import { CLASS_HEADER_COMMENT } from "@/lib/config";

interface BootLine {
  prefix?: string;
  prefixColor?: string;
  text: string;
  textColor?: string;
}

const BOOT_LINES: BootLine[] = [
  {
    prefix: "root@rathinam:~/christmas$ ",
    prefixColor: "text-[#3fb950]",
    text: "sudo ./merry-christmas.sh --class=cyber-b",
    textColor: "text-[#e6edf3]",
  },
  {
    prefix: "[  OK  ] ",
    prefixColor: "text-[#56d364]",
    text: "loading festive.kernel ........ done",
    textColor: "text-[#6e7681]",
  },
  {
    prefix: "[  OK  ] ",
    prefixColor: "text-[#56d364]",
    text: "mounting /dev/joy ............. done",
    textColor: "text-[#6e7681]",
  },
  {
    prefix: "[ WARN ] ",
    prefixColor: "text-[#d29922]",
    text: "excess happiness detected :: ignoring",
    textColor: "text-[#6e7681]",
  },
];

// Figlet Standard-style ASCII art for MERRY CHRISTMAS
const ASCII_MERRY = String.raw` __  __ _____ ____  ______   __
|  \/  | ____|  _ \|  _ \ \ / /
| |\/| |  _| | |_) | |_) \ V / 
| |  | | |___|  _ <|  _ < | |  
|_|  |_|_____|_| \_\_| \_\|_|  `;

const ASCII_CHRISTMAS = String.raw`  ____ _   _ ____  ___ ____ _____ __  __    _    ____  
 / ___| | | |  _ \|_ _/ ___|_   _|  \/  |  / \  / ___| 
| |   | |_| | |_) || |\___ \ | | | |\/| | / _ \ \___ \ 
| |___|  _  |  _ < | | ___) || | | |  | |/ ___ \ ___) |
 \____|_| |_|_| \_\___|____/ |_| |_|  |_/_/   \_\____/ `;

const ASCII_COMBINED = String.raw` __  __ _____ ____  ______   __    ____ _   _ ____  ___ ____ _____ __  __    _    ____  
|  \/  | ____|  _ \|  _ \ \ / /   / ___| | | |  _ \|_ _/ ___|_   _|  \/  |  / \  / ___| 
| |\/| |  _| | |_) | |_) \ V /   | |   | |_| | |_) || |\___ \ | | | |\/| | / _ \ \___ \ 
| |  | | |___|  _ <|  _ < | |    | |___|  _  |  _ < | | ___) || | | |  | |/ ___ \ ___) |
|_|  |_|_____|_| \_\_| \_\|_|     \____|_| |_|_| \_\___|____/ |_| |_|  |_/_/   \_\____/ `;

interface BootSequenceProps {
  compact?: boolean;
}

export function BootSequence({ compact = false }: BootSequenceProps) {
  const [visibleCount, setVisibleCount] = useState(0);
  const [typedChars, setTypedChars] = useState(0);

  useEffect(() => {
    const firstCmd = BOOT_LINES[0].text;
    let charIdx = 0;

    // Type out line 0 character-by-character, then reveal boot status lines sequentially
    const typeInterval = window.setInterval(() => {
      charIdx += 2;
      setTypedChars(Math.min(charIdx, firstCmd.length));
      if (charIdx >= firstCmd.length) {
        window.clearInterval(typeInterval);
        setVisibleCount(1);
        window.setTimeout(() => setVisibleCount(2), 180);
        window.setTimeout(() => setVisibleCount(3), 380);
        window.setTimeout(() => setVisibleCount(4), 600);
      }
    }, 18);

    return () => window.clearInterval(typeInterval);
  }, []);

  return (
    <div
      className="shrink-0 space-y-0.5"
      style={{
        fontSize: compact
          ? "clamp(10px, 2.6vw, 12px)"
          : "clamp(11px, 0.85vw, 15px)",
      }}
    >
      {/* Line 0: typed command */}
      <p className="break-all font-medium">
        <span className={BOOT_LINES[0].prefixColor}>{BOOT_LINES[0].prefix}</span>
        <span className={BOOT_LINES[0].textColor}>
          {BOOT_LINES[0].text.slice(0, typedChars)}
        </span>
        {visibleCount === 0 && (
          <span className="cursor-blink ml-0.5 inline-block h-3.5 w-2 bg-[#56d364] align-middle" />
        )}
      </p>

      {/* Lines 1..3: boot status */}
      {BOOT_LINES.slice(1).map((line, idx) =>
        visibleCount >= idx + 2 ? (
          <p key={line.text} className="font-mono">
            <span className={`font-bold ${line.prefixColor}`}>{line.prefix}</span>
            <span className={line.textColor}>{line.text}</span>
          </p>
        ) : null
      )}
    </div>
  );
}

interface AsciiHeaderProps {
  compact?: boolean;
}

export function AsciiHeader({ compact = false }: AsciiHeaderProps) {
  return (
    <div className="my-2 shrink-0 text-center sm:my-3">
      {/* Desktop single-line figlet ASCII art scaled smoothly for laptops & 1920x1080 TVs */}
      {!compact && (
        <pre
          aria-label="MERRY CHRISTMAS"
          className="ascii-glow mx-auto hidden overflow-hidden font-bold leading-[1.08] tracking-normal lg:block"
          style={{ fontSize: "clamp(9.5px, 1.15vw, 18px)" }}
        >
          {ASCII_COMBINED}
        </pre>
      )}

      {/* Mobile / Tablet stacked figlet ASCII art */}
      <div className={compact ? "block" : "block lg:hidden"}>
        <pre
          aria-label="MERRY"
          className="ascii-glow mx-auto overflow-hidden font-bold leading-[1.08]"
          style={{
            fontSize: compact
              ? "clamp(6.5px, 2.2vw, 10.5px)"
              : "clamp(8px, 2.3vw, 13px)",
          }}
        >
          {ASCII_MERRY}
        </pre>
        <pre
          aria-label="CHRISTMAS"
          className="ascii-glow mx-auto mt-1 overflow-hidden font-bold leading-[1.08]"
          style={{
            fontSize: compact
              ? "clamp(5.2px, 1.55vw, 8.5px)"
              : "clamp(6.2px, 1.65vw, 11.5px)",
          }}
        >
          {ASCII_CHRISTMAS}
        </pre>
      </div>

      <p
        className="mt-2 font-semibold tracking-wide text-[#79c0ff]"
        style={{
          fontSize: compact
            ? "clamp(10px, 2.7vw, 13px)"
            : "clamp(12px, 1vw, 18px)",
        }}
      >
        {CLASS_HEADER_COMMENT}
      </p>
    </div>
  );
}
