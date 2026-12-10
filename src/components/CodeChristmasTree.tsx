"use client";

interface CodeChristmasTreeProps {
  unlocked?: boolean;
  compact?: boolean;
}

export function CodeChristmasTree({
  unlocked = false,
  compact = false,
}: CodeChristmasTreeProps) {
  return (
    <div
      className={`select-none font-mono leading-tight ${
        compact ? "text-xs sm:text-sm" : "text-sm sm:text-base"
      }`}
      aria-hidden="true"
    >
      <div className="inline-flex flex-col items-center">
        {/* Tiny Santa hat / star apex */}
        <span
          className={`mb-0.5 text-base font-bold transition-all duration-500 ${
            unlocked
              ? "scale-125 text-[#f0b429] drop-shadow-[0_0_10px_rgba(240,180,41,0.9)]"
              : "text-[#ff7b72] drop-shadow-[0_0_8px_rgba(255,123,114,0.6)]"
          }`}
        >
          {unlocked ? "★" : "▲"}
        </span>

        <pre className="text-left text-[#56d364]/95">
          <code>
            {"      "}
            <span className="text-[#3fb950]">/</span>
            <span className="text-[#3fb950]">\</span>
            {"\n"}
            {"     "}
            <span className="text-[#3fb950]">/</span>
            <span className="text-[#ff7b72]">##</span>
            <span className="text-[#3fb950]">\</span>
            {"\n"}
            {"    "}
            <span className="text-[#3fb950]">/</span>
            <span className="text-[#58d1eb]">&lt;/&gt;</span>
            <span className="text-[#3fb950]">\</span>
            {"\n"}
            {"   "}
            <span className="text-[#3fb950]">/_</span>
            <span className="text-[#f0b429]">[*]</span>
            <span className="text-[#3fb950]">_\</span>
            {"\n"}
            {"  "}
            <span className="text-[#3fb950]">/ </span>
            <span className="text-[#79c0ff]">0 1</span>
            <span className="text-[#3fb950]">  \</span>
            {"\n"}
            {" "}
            <span className="text-[#3fb950]">/ </span>
            <span className={unlocked ? "text-[#56d364] font-bold" : "text-[#ff7b72]"}>
              {unlocked ? "{OPEN}" : "[LOCK]"}
            </span>
            <span className="text-[#3fb950]"> \</span>
            {"\n"}
            <span className="text-[#3fb950]">/__</span>
            <span className="text-[#f0b429]">{"{ }"}</span>
            <span className="text-[#58d1eb]">01</span>
            <span className="text-[#3fb950]">__\</span>
            {"\n"}
            {"     "}
            <span className="text-[#8b949e]">|__|</span>
          </code>
        </pre>

        <p className="mt-2 text-[11px] tracking-wide text-[#3fb950]/80">
          &gt; tree --lights {unlocked ? "MAX" : "ON"}
        </p>
      </div>
    </div>
  );
}
