"use client";

import { useEffect, useMemo } from "react";
import confetti from "canvas-confetti";

interface CelebrationEffectsProps {
  active: boolean;
}

export function CelebrationEffects({ active }: CelebrationEffectsProps) {
  useEffect(() => {
    if (!active) return;

    const colors = ["#3fb950", "#ff7b72", "#f0b429", "#ffffff", "#58d1eb"];

    // Initial twin cannon burst
    confetti({
      particleCount: 70,
      angle: 60,
      spread: 60,
      origin: { x: 0, y: 0.7 },
      colors,
    });
    confetti({
      particleCount: 70,
      angle: 120,
      spread: 60,
      origin: { x: 1, y: 0.7 },
      colors,
    });

    const timer = window.setTimeout(() => {
      confetti({
        particleCount: 90,
        spread: 100,
        origin: { x: 0.5, y: 0.45 },
        colors,
      });
    }, 650);

    return () => window.clearTimeout(timer);
  }, [active]);

  const snowflakes = useMemo(
    () =>
      Array.from({ length: 34 }, (_, idx) => ({
        id: idx,
        left: `${(idx * 29 + 7) % 100}%`,
        delay: `${(idx * 0.43) % 7}s`,
        duration: `${7 + (idx % 6)}s`,
        size: 8 + (idx % 10),
        opacity: 0.35 + ((idx % 5) * 0.12),
      })),
    []
  );

  if (!active) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[60] overflow-hidden"
    >
      {snowflakes.map((flake) => (
        <span
          key={flake.id}
          className="snowflake absolute -top-6 select-none text-white"
          style={{
            left: flake.left,
            animationDelay: flake.delay,
            animationDuration: flake.duration,
            fontSize: `${flake.size}px`,
            opacity: flake.opacity,
          }}
        >
          ❄
        </span>
      ))}
    </div>
  );
}
