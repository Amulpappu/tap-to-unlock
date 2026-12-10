"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Film, Image as ImageIcon, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import {
  GROUP_PHOTO_URL,
  PHOTO_HOLD_AFTER_REVEAL_MS,
  PIXEL_REVEAL_DURATION_MS,
  TREE_LOOP_VIDEO_URL,
  VIDEO_URL,
  WATERMARK_SUBTITLE,
  WATERMARK_TITLE,
} from "@/lib/config";
import { playUnlockFanfare, triggerVibrate } from "@/lib/audio";
import { getSupabaseClient, isSupabaseConfigured } from "@/lib/supabase";
import { CelebrationEffects } from "./CelebrationEffects";

interface UnlockSequenceProps {
  sessionId: string;
  unlockedAt: string | null;
  muted: boolean;
  onToggleMute: () => void;
  isHost?: boolean;
  onReset?: () => void;
}

type Stage = "revealing" | "photo_hold" | "video" | "tree_loop";

export function UnlockSequence({
  sessionId,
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
  const loopVideoRef = useRef<HTMLVideoElement | null>(null);
  const syncChannelRef = useRef<ReturnType<
    ReturnType<typeof getSupabaseClient>["channel"]
  > | null>(null);
  const fanfareFiredRef = useRef(false);
  const switchedToLoopRef = useRef(false);

  const switchToTreeLoop = useCallback((broadcast: boolean) => {
    if (switchedToLoopRef.current) return;
    switchedToLoopRef.current = true;

    // Pause class video immediately
    if (videoRef.current) {
      videoRef.current.pause();
    }

    // Ensure preloaded loop video is playing immediately (no fade, no black gap)
    if (loopVideoRef.current) {
      loopVideoRef.current.muted = true;
      loopVideoRef.current.loop = true;
      loopVideoRef.current.play().catch(() => {});
    }

    setStage("tree_loop");

    if (broadcast && syncChannelRef.current) {
      syncChannelRef.current
        .send({
          type: "broadcast",
          event: "tree_loop",
          payload: { at: Date.now() },
        })
        .catch(() => {});
    }
  }, []);

  // Subscribe to Realtime broadcast channel so host & phones switch to tree loop in sync
  useEffect(() => {
    if (!sessionId || !isSupabaseConfigured) return;

    const supabase = getSupabaseClient();
    const channel = supabase
      .channel(`unlock-sync:${sessionId}`, {
        config: {
          broadcast: { self: false },
        },
      })
      .on("broadcast", { event: "tree_loop" }, () => {
        switchToTreeLoop(false);
      })
      .subscribe();

    syncChannelRef.current = channel;

    return () => {
      syncChannelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [sessionId, switchToTreeLoop]);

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
    const now = Date.now();
    const effectiveStart =
      Math.abs(now - startMs) > 60000 ? now : Math.min(startMs, now);

    let rafId = 0;

    const tick = () => {
      if (switchedToLoopRef.current) return;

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

          const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
          const sampleW = Math.max(
            14,
            Math.round(14 + Math.pow(eased, 2.2) * (w - 14))
          );
          const sampleH = Math.max(8, Math.round((sampleW / w) * h));

          const offscreen = document.createElement("canvas");
          offscreen.width = sampleW;
          offscreen.height = sampleH;
          const offCtx = offscreen.getContext("2d");

          if (offCtx) {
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

  // Auto-play class video when stage switches to 'video' and ensure loop video is preloaded
  useEffect(() => {
    if (stage !== "video") return;

    if (loopVideoRef.current) {
      loopVideoRef.current.muted = true;
      loopVideoRef.current.preload = "auto";
      loopVideoRef.current.play().catch(() => {});
    }

    const video = videoRef.current;
    if (!video) return;

    video.muted = muted;
    const attemptPlay = async () => {
      try {
        await video.play();
        setNeedsUserPlay(false);
      } catch {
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

  // Guarantee loop video is playing when in tree_loop stage
  useEffect(() => {
    if (stage !== "tree_loop") return;
    if (loopVideoRef.current) {
      loopVideoRef.current.muted = true;
      loopVideoRef.current.loop = true;
      loopVideoRef.current.play().catch(() => {});
    }
  }, [stage]);

  const handleClassVideoEnded = () => {
    // Host broadcasts so all phones switch together; phones also switch immediately locally
    switchToTreeLoop(isHost);
  };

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
  const isVideoOrLoop = stage === "video" || stage === "tree_loop";

  return (
    <div className="relative w-full">
      <CelebrationEffects active />

      {/* Background preload of the tree loop video even during photo reveal */}
      {!isVideoOrLoop && (
        <video
          src={TREE_LOOP_VIDEO_URL}
          preload="auto"
          muted
          playsInline
          aria-hidden="true"
          className="pointer-events-none fixed h-0 w-0 opacity-0"
        />
      )}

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
              : stage === "video"
              ? "playing Christmas-Class-Video-TV.mp4"
              : "looping Christmas-Tree-Loop.mp4 :: MERRY CHRISTMAS"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {!isVideoOrLoop ? (
            <button
              type="button"
              onClick={() => setStage("video")}
              className="inline-flex items-center gap-1.5 rounded border border-[#1e3440] bg-[#0b141a]/80 px-2.5 py-1 text-xs text-[#8b949e] transition hover:border-[#3fb950]/60 hover:text-[#e6edf3]"
            >
              <Film className="h-3.5 w-3.5" />
              Skip to Video
            </button>
          ) : stage === "video" ? (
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
          ) : null}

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
      {!isVideoOrLoop && (
        <div className="cmd-subpanel relative overflow-hidden rounded-xl border-[#3fb950]/40">
          <div className="relative aspect-[16/10] w-full bg-[#070d11] sm:aspect-[16/9]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={GROUP_PHOTO_URL}
              alt="B.E. CSE (Cyber Security) - B Group Photo"
              className="h-full w-full object-cover transition-[filter] duration-150"
              style={{
                filter: stage === "revealing" ? `blur(${blurPx}px)` : "none",
              }}
            />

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

          <div className="h-1.5 w-full bg-[#0d1117]">
            <div
              className="h-full bg-gradient-to-r from-[#ff7b72] via-[#f0b429] to-[#3fb950] transition-all duration-100"
              style={{ width: `${Math.round(progress * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Stage 3 & 4: Class Video -> Instant Seamless Switch (No Fade, No Black Gap) to Looping Christmas Tree */}
      {isVideoOrLoop && (
        <div className="cmd-subpanel relative overflow-hidden rounded-xl border-[#3fb950]/45">
          <div className="relative aspect-video w-full bg-black">
            {/* Preloaded & running underneath so switching on "ended" has zero black gap and zero fade */}
            <video
              ref={loopVideoRef}
              src={TREE_LOOP_VIDEO_URL}
              autoPlay
              muted
              loop
              playsInline
              preload="auto"
              className="absolute inset-0 z-0 h-full w-full object-cover"
            />

            {/* Main Christmas Class Video stacked on top; instantly hidden on ended */}
            <video
              ref={videoRef}
              src={VIDEO_URL}
              playsInline
              controls
              autoPlay
              muted={muted || videoMutedFallback}
              onEnded={handleClassVideoEnded}
              className={
                stage === "video"
                  ? "relative z-10 h-full w-full bg-black object-contain"
                  : "hidden"
              }
            />

            {/* Subtle top-right watermark */}
            <div className="pointer-events-none absolute right-3 top-3 z-20 rounded bg-black/45 px-2.5 py-1 text-right backdrop-blur-xs">
              <p className="text-[10px] font-bold tracking-[0.18em] text-white/75 sm:text-xs">
                {WATERMARK_TITLE}
              </p>
              <p className="text-[9px] text-white/60 sm:text-[10px]">
                {WATERMARK_SUBTITLE}
              </p>
            </div>

            {/* If mobile browser blocked autoplay on class video */}
            {stage === "video" && needsUserPlay && (
              <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 backdrop-blur-xs">
                <button
                  type="button"
                  onClick={handleManualPlay}
                  className="inline-flex items-center gap-3 rounded-xl border-2 border-[#ff7b72] bg-[#ff7b72] px-6 py-4 text-base font-extrabold text-[#0d1117] shadow-[0_0_30px_rgba(255,123,114,0.6)] transition hover:scale-105"
                >
                  <Play className="h-5 w-5 fill-current" />
                  PLAY CHRISTMAS VIDEO
                </button>
              </div>
            )}

            {/* If class video started muted due to browser autoplay policy */}
            {stage === "video" && !needsUserPlay && (videoMutedFallback || muted) && (
              <button
                type="button"
                onClick={handleUnmuteVideo}
                className="absolute bottom-14 right-3 z-20 inline-flex items-center gap-1.5 rounded-full border border-[#3fb950]/60 bg-black/80 px-3.5 py-1.5 text-xs font-bold text-[#56d364] shadow-lg backdrop-blur-sm transition hover:bg-[#3fb950] hover:text-[#0d1117]"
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
