"use client";

import { useEffect, useRef } from "react";

interface Drop {
  x: number;
  y: number;
  speed: number;
  char: string;
  size: number;
  opacity: number;
  flipTimer: number;
}

export function BinaryRain() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let animationId = 0;
    let drops: Drop[] = [];

    const setup = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = Math.min(
        Math.max(Math.floor((window.innerWidth * window.innerHeight) / 14000), 45),
        140
      );

      drops = Array.from({ length: count }, () => ({
        x: Math.random() * window.innerWidth,
        y: Math.random() * window.innerHeight,
        speed: 0.25 + Math.random() * 0.65,
        char: Math.random() > 0.5 ? "1" : "0",
        size: 11 + Math.floor(Math.random() * 6),
        opacity: 0.08 + Math.random() * 0.16,
        flipTimer: Math.floor(Math.random() * 120),
      }));
    };

    setup();
    window.addEventListener("resize", setup);

    const draw = () => {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      for (const drop of drops) {
        ctx.font = `500 ${drop.size}px "JetBrains Mono", monospace`;
        ctx.fillStyle = `rgba(63, 185, 80, ${drop.opacity})`;
        ctx.fillText(drop.char, drop.x, drop.y);

        if (!reducedMotion) {
          drop.y += drop.speed;
          drop.flipTimer -= 1;
          if (drop.flipTimer <= 0) {
            drop.char = Math.random() > 0.5 ? "1" : "0";
            drop.flipTimer = 60 + Math.floor(Math.random() * 140);
          }
          if (drop.y > window.innerHeight + 20) {
            drop.y = -20;
            drop.x = Math.random() * window.innerWidth;
          }
        }
      }

      if (!reducedMotion) {
        animationId = requestAnimationFrame(draw);
      }
    };

    draw();

    return () => {
      cancelAnimationFrame(animationId);
      window.removeEventListener("resize", setup);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 opacity-90"
    />
  );
}
