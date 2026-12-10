"use client";

import { useEffect, useRef, useState } from "react";
import { Film, Image as ImageIcon, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import {
  GROUP_PHOTO_URL,
  PHOTO_HOLD_AFTER_REVEAL_MS,
  PIXEL_REVEAL_DURATION_MS,
  VIDEO_URL,
  WATERMARK_SUBTITLE,
  WATERMARK_TITLE,
} from "@/lib/config";
import { playUnlockFanfare, triggerVibrate } from "@/lib/audio";
import { CelebrationEffects } from "./CelebrationEffects";

interface UnlockSequenceProps {
  unlockedAt: string | null;
  muted: boolean;
  onToggleMute: () => void;
  isHost?: boolean;
  onReset?: () => void;
}

type Stage = "revealing" | "photo_hold" | "video";

export function UnlockSequence({
  unlockedAt,
  muted,
  onToggleMute,
  isHost = false,
  onReset,
}: UnlockSequenceProps) {
  const [stage, setStage] = useState<Stage>("revealing");
  const [progress, setProgress] = useState(0);
  const [photoLoaded, setPhotoLoaded] = useState(false);
  const [needsUserPlay, setNeedsUserPlay] = useState(false);
  const [videoMutedFallback, setVideoMutedFallback] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fanfareFiredRef = useRef(false);

  // Fire sound + vibration once on entering unlock sequence
  useEffect(() => {
    if (fanfareFiredRef.current) return;
    fanfareFiredRef.current = true;
    playUnlockFanfare(muted);
    triggerVibrate([100, 60, 140, 60, 260]);
  }, [muted]);

  // Preload group photo for pixel-reveal canvas
  useEffect(() => {
    const img = new window.Image();
    img.src = GROUP_PHOTO_URL;
    img.onload = () => {
      imgRef.current = img;
      setPhotoLoaded(true);
    };
    img.onerror = () => {
      setPhotoLoaded(false);
    };
  }, []);

  // Synchronized timeline driven by unlockedAt timestamp
  useEffect(() => {
    const startMs = unlockedAt ? new Date(unlockedAt).getTime() : Date.now();
    // Guard against minor client clock skew (don't start negatively or way ahead)
    const now = Date.now();
    const effectiveStart =
      Math.abs(now - startMs) > 60000 ? now : Math.min(startMs, now);

    let rafId = 0;

    const tick = () => {
      const elapsed = Math.max(0, Date.now() - effectiveStart);
      const p = Math.min(1, elapsed / PIXEL_REVEAL_DURATION_MS);
      setProgress(p);

      // Render pixelated canvas frame while revealing
      const canvas = canvasRef.current;
      const img = imgRef.current;
      if (canvas && img && p < 1) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const rect = canvas.getBoundingClientRect();
          const w = Math.max(320, Math.floor(rect.width));
          const h = Math.max(180, Math.floor(rect.height));
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }

          // Ease-in-out exponential pixel resolution climb: 14px -> full width
          const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
          const sampleW = Math.max(14, Math.round(14 + Math.pow(eased, 2.2) * (w - 14)));
          const sampleH = Math.max(8, Math.round((sampleW / w) * h));

          const offscreen = document.createElement("canvas");
          offscreen.width = sampleW;
          offscreen.height = sampleH;
          const offCtx = offscreen.getContext("2d");

          if (offCtx) {
            // Cover-fit image into offscreen canvas
            const imgAspect = img.naturalWidth / img.naturalHeight;
            const boxAspect = w / h;
            let sx = 0;
            let sy = 0;
            let sw = img.naturalWidth;
            let sh = img.naturalHeight;
            if (imgAspect > boxAspect) {
              sw = img.naturalHeight * boxAspect;
              sx = (img.naturalWidth - sw) / 2;
            } else {
              sh = img.naturalWidth / boxAspect;
              sy = (img.naturalHeight - sh) / 2;
            }

            offCtx.imageSmoothingEnabled = false;
            offCtx.drawImage(img, sx, sy, sw, sh, 0, 0, sampleW, sampleH);

            ctx.imageSmoothingEnabled = false;
            ctx.clearRect(0, 0, w, h);
            ctx.drawImage(offscreen, 0, 0, sampleW, sampleH, 0, 0, w, h);
          }
        }
      }

      if (elapsed < PIXEL_REVEAL_DURATION_MS) {
        setStage("revealing");
        rafId = requestAnimationFrame(tick);
      } else if (
        elapsed <
        PIXEL_REVEAL_DURATION_MS + PHOTO_HOLD_AFTER_REVEAL_MS
      ) {
        setStage("photo_hold");
        rafId = requestAnimationFrame(tick);
      } else {
        setStage("video");
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [unlockedAt, photoLoaded]);

  // Auto-play video when stage switches to 'video'
  useEffect(() => {
    if (stage !== "video") return;
    const video = videoRef.current;
    if (!video) return;

    video.muted = muted;
    const attemptPlay = async () => {
      try {
        await video.play();
        setNeedsUserPlay(false);
      } catch {
        // Mobile browsers often block unmuted autoplay — retry muted and show unmute pill
        try {
          video.muted = true;
          setVideoMutedFallback(true);
          await video.play();
          setNeedsUserPlay(false);
        } catch {
          setNeedsUserPlay(true);
        }
      }
    };

    attemptPlay();
  }, [stage, muted]);

  const handleManualPlay = async () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = muted;
    setVideoMutedFallback(false);
    try {
      await video.play();
      setNeedsUserPlay(false);
    } catch {
      video.muted = true;
      await video.play().catch(() => {});
      setNeedsUserPlay(false);
    }
  };

  const handleUnmuteVideo = () => {
    const video = videoRef.current;
    if (muted) {
      onToggleMute();
    }
    if (video) {
      video.muted = false;
      setVideoMutedFallback(false);
      video.play().catch(() => {});
    }
  };

  const blurPx = Math.max(0, Math.round((1 - progress) * 18));

  return (
    <div className="relative w-full">
      <CelebrationEffects active />

      {/* Top pulsing [ ACCESS GRANTED ] status banner */}
      <div className="access-granted-pulse mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-[#56d364] bg-[#0f2419]/90 px-4 py-3">
        <div className="flex items-center gap-2.5 text-base font-extrabold tracking-wider text-[#56d364] sm:text-lg">
          <span className="inline-block h-3 w-3 animate-ping rounded-full bg-[#56d364]" />
          <span>[ ACCESS GRANTED ]</span>
          <span className="hidden text-xs font-normal tracking-normal text-[#79c0ff] sm:inline">
            {stage === "revealing"
              ? `decrypting_group_photo.png (${Math.round(progress * 100)}%)`
              : stage === "photo_hold"
              ? "photo_decrypted.ok :: launching christmas_video.mp4..."
              : "playing Christmas-Class-Video-TV.mp4"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {stage !== "video" ? (
            <button
              type="button"
              onClick={() => setStage("video")}
              className="inline-flex items-center gap-1.5 rounded border border-[#1e3440] bg-[#0b141a]/80 px-2.5 py-1 text-xs text-[#8b949e] transition hover:border-[#3fb950]/60 hover:text-[#e6edf3]"
            >
              <Film className="h-3.5 w-3.5" />
              Skip to Video
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setProgress(1);
                setStage("photo_hold");
              }}
              className="inline-flex items-center gap-1.5 rounded border border-[#1e3440] bg-[#0b141a]/80 px-2.5 py-1 text-xs text-[#8b949e] transition hover:border-[#3fb950]/60 hover:text-[#e6edf3]"
            >
              <ImageIcon className="h-3.5 w-3.5" />
              View Photo
            </button>
          )}

          {isHost && onReset && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center gap-1.5 rounded border border-[#ff7b72]/50 bg-[#ff7b72]/15 px-3 py-1 text-xs font-semibold text-[#ff7b72] transition hover:bg-[#ff7b72]/25"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Session
            </button>
          )}
        </div>
      </div>

      {/* Stage 1 & 2: Pixel Reveal Group Photo + Watermark */}
      {stage !== "video" && (
        <div className="terminal-panel relative overflow-hidden rounded-xl border-[#3fb950]/40">
          <div className="relative aspect-[16/10] w-full bg-[#070d11] sm:aspect-[16/9]">
            {/* Sharp underlying image (with CSS blur fallback during reveal) */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={GROUP_PHOTO_URL}
              alt="B.E. CSE (Cyber Security) - B Group Photo"
              className="h-full w-full object-cover transition-[filter] duration-150"
              style={{
                filter: stage === "revealing" ? `blur(${blurPx}px)` : "none",
              }}
            />

            {/* Pixelated canvas overlay during reveal */}
            {stage === "revealing" && photoLoaded && (
              <canvas
                ref={canvasRef}
                className="pointer-events-none absolute inset-0 h-full w-full"
                style={{ imageRendering: "pixelated" }}
              />
            )}

            {/* Semi-transparent RATHINAM + B.E. CSE (Cyber Security) - B Watermark */}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-t from-black/65 via-transparent to-black/25 p-4 text-center">
              <div className="select-none opacity-35">
                <p className="text-2xl font-extrabold tracking-[0.28em] text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)] sm:text-5xl">
                  {WATERMARK_TITLE}
                </p>
                <p className="mt-1 text-xs font-semibold tracking-[0.16em] text-[#e6edf3] drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)] sm:text-lg">
                  {WATERMARK_SUBTITLE}
                </p>
              </div>
            </div>

            {/* Bottom corner badge watermark */}
            <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-end justify-between gap-2 sm:bottom-5 sm:left-5 sm:right-5">
              <div className="rounded-md border border-white/20 bg-black/55 px-3 py-1.5 backdrop-blur-sm">
                <p className="text-xs font-extrabold tracking-[0.2em] text-[#ff7b72] sm:text-sm">
                  {WATERMARK_TITLE}
                </p>
                <p className="text-[10px] font-medium text-white/90 sm:text-xs">
                  {WATERMARK_SUBTITLE}
                </p>
              </div>

              {stage === "revealing" ? (
                <div className="rounded-md border border-[#3fb950]/40 bg-black/70 px-3 py-1.5 text-xs font-semibold text-[#56d364]">
                  DECRYPTING... {Math.round(progress * 100)}%
                </div>
              ) : (
                <div className="rounded-md border border-[#3fb950]/50 bg-black/70 px-3 py-1.5 text-xs font-semibold text-[#56d364]">
                  MERRY CHRISTMAS 🎄 LOADING VIDEO...
                </div>
              )}
            </div>
          </div>

          {/* Pixel reveal progress bar */}
          <div className="h-1.5 w-full bg-[#0b141a]">
            <div
              className="h-full bg-gradient-to-r from-[#ff7b72] via-[#f0b429] to-[#3fb950] transition-all duration-100"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Stage 3: Christmas Class Video */}
      {stage === "video" && (
        <div className="terminal-panel relative overflow-hidden rounded-xl border-[#3fb950]/45">
          <div className="relative aspect-video w-full bg-black">
            <video
              ref={videoRef}
              src={VIDEO_URL}
              playsInline
              controls
              autoPlay
              muted={muted || videoMutedFallback}
              className="h-full w-full object-contain"
            />

            {/* Subtle top-right watermark over video */}
            <div className="pointer-events-none absolute right-3 top-3 rounded bg-black/45 px-2.5 py-1 text-right backdrop-blur-xs">
              <p className="text-[10px] font-bold tracking-[0.18em] text-white/75 sm:text-xs">
                {WATERMARK_TITLE}
              </p>
              <p className="text-[9px] text-white/60 sm:text-[10px]">
                {WATERMARK_SUBTITLE}
              </p>
            </div>

            {/* If mobile browser blocked autoplay completely */}
            {needsUserPlay && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/70 backdrop-blur-xs">
                <button
                  type="button"
                  onClick={handleManualPlay}
                  className="inline-flex items-center gap-3 rounded-xl border-2 border-[#ff7b72] bg-[#ff7b72] px-6 py-4 text-base font-extrabold text-[#0b141a] shadow-[0_0_30px_rgba(255,123,114,0.6)] transition hover:scale-105"
                >
                  <Play className="h-5 w-5 fill-current" />
                  PLAY CHRISTMAS VIDEO
                </button>
              </div>
            )}

            {/* If video had to start muted due to browser autoplay rules */}
            {!needsUserPlay && (videoMutedFallback || muted) && (
              <button
                type="button"
                onClick={handleUnmuteVideo}
                className="absolute bottom-14 right-3 inline-flex items-center gap-1.5 rounded-full border border-[#3fb950]/60 bg-black/80 px-3.5 py-1.5 text-xs font-bold text-[#56d364] shadow-lg backdrop-blur-sm transition hover:bg-[#3fb950] hover:text-[#0b141a]"
              >
                {muted ? (
                  <VolumeX className="h-3.5 w-3.5" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" />
                )}
                TAP FOR SOUND
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
