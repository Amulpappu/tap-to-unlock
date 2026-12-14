"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import {
  PHOTO_HOLD_AFTER_REVEAL_MS,
  PIXEL_REVEAL_DURATION_MS,
  REVEAL_PHOTOS,
  TREE_LOOP_VIDEO_URL,
  VIDEO_URL,
  WATERMARK_SUBTITLE,
  WATERMARK_TITLE,
} from "@/lib/config";
import { playUnlockFanfare, triggerVibrate } from "@/lib/audio";
import { CelebrationEffects } from "./CelebrationEffects";

interface UnlockSequenceProps {
  sessionId?: string;
  unlockedAt: string | null;
  muted: boolean;
  onToggleMute: () => void;
  isHost?: boolean;
  onReset?: () => void;
}

type Stage = "revealing" | "photo_hold" | "video" | "tree_loop";

const PHOTO_SLOT_MS = PIXEL_REVEAL_DURATION_MS + PHOTO_HOLD_AFTER_REVEAL_MS;
const IDLE_HIDE_MS = 3000;

export function UnlockSequence({
  unlockedAt,
  muted,
  onToggleMute,
  isHost = false,
  onReset,
}: UnlockSequenceProps) {
  const [stage, setStage] = useState<Stage>("revealing");
  const [photoIndex, setPhotoIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [loadedPhotos, setLoadedPhotos] = useState<Record<number, boolean>>({});
  const [needsUserPlay, setNeedsUserPlay] = useState(false);
  const [videoMutedFallback, setVideoMutedFallback] = useState(false);
  const [loopMutedFallback, setLoopMutedFallback] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgsRef = useRef<Record<number, HTMLImageElement>>({});
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const loopVideoRef = useRef<HTMLVideoElement | null>(null);
  const fanfareFiredRef = useRef(false);
  const stageStartRef = useRef<number>(Date.now());
  const idleTimerRef = useRef<number | null>(null);
  const mutedRef = useRef<boolean>(muted);
  mutedRef.current = muted;

  // Auto-hide top-right controls + mouse cursor after 3s of no mouse movement
  const bumpActivity = useCallback(() => {
    setControlsVisible(true);
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, IDLE_HIDE_MS);
  }, []);

  useEffect(() => {
    bumpActivity();
    const onMove = () => bumpActivity();
    window.addEventListener("mousemove", onMove, { passive: true });
    window.addEventListener("touchstart", onMove, { passive: true });
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("touchstart", onMove);
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
      }
    };
  }, [bumpActivity]);

  const transitionTo = useCallback(
    (nextStage: Stage, nextPhotoIndex: number) => {
      if (nextStage === "tree_loop") {
        if (videoRef.current) {
          videoRef.current.pause();
        }
        const loopVid = loopVideoRef.current;
        if (loopVid) {
          loopVid.loop = true;
          loopVid.muted = mutedRef.current;
          setLoopMutedFallback(false);
          loopVid.play().catch(() => {
            loopVid.muted = true;
            setLoopMutedFallback(true);
            loopVid.play().catch(() => {});
          });
        }
      }

      stageStartRef.current = Date.now();
      setPhotoIndex(nextPhotoIndex);
      setStage(nextStage);
      setProgress(nextStage === "revealing" ? 0 : 1);
    },
    []
  );

  // Fire sound + vibration once on entering unlock sequence
  useEffect(() => {
    if (fanfareFiredRef.current) return;
    fanfareFiredRef.current = true;
    playUnlockFanfare(muted);
    triggerVibrate([100, 60, 140, 60, 260]);
  }, [muted]);

  // Preload all reveal photos
  useEffect(() => {
    REVEAL_PHOTOS.forEach((src, idx) => {
      const img = new window.Image();
      img.src = src;
      img.onload = () => {
        imgsRef.current[idx] = img;
        setLoadedPhotos((prev) => ({ ...prev, [idx]: true }));
      };
    });
  }, []);

  // Initialize stage from unlockedAt (handles late join / refresh)
  useEffect(() => {
    const startMs = unlockedAt ? new Date(unlockedAt).getTime() : Date.now();
    const now = Date.now();
    const elapsed =
      Math.abs(now - startMs) > 120000 ? 0 : Math.max(0, now - startMs);

    const totalPhotosMs = REVEAL_PHOTOS.length * PHOTO_SLOT_MS;
    if (elapsed >= totalPhotosMs) {
      stageStartRef.current = now;
      setPhotoIndex(REVEAL_PHOTOS.length - 1);
      setStage("video");
      setProgress(1);
    } else {
      const idx = Math.min(
        REVEAL_PHOTOS.length - 1,
        Math.floor(elapsed / PHOTO_SLOT_MS)
      );
      const withinSlot = elapsed - idx * PHOTO_SLOT_MS;
      setPhotoIndex(idx);
      if (withinSlot < PIXEL_REVEAL_DURATION_MS) {
        stageStartRef.current = now - withinSlot;
        setStage("revealing");
        setProgress(withinSlot / PIXEL_REVEAL_DURATION_MS);
      } else {
        stageStartRef.current = now - (withinSlot - PIXEL_REVEAL_DURATION_MS);
        setStage("photo_hold");
        setProgress(1);
      }
    }
  }, [unlockedAt]);

  // Pixel reveal animation loop (contain-fit on black background, zero cropping)
  useEffect(() => {
    if (stage !== "revealing") return;

    let rafId = 0;
    let done = false;

    const finishReveal = () => {
      if (done) return;
      done = true;
      stageStartRef.current = Date.now();
      setProgress(1);
      setStage("photo_hold");
    };

    const remainingReveal = Math.max(
      0,
      PIXEL_REVEAL_DURATION_MS - Math.max(0, Date.now() - stageStartRef.current)
    );
    const safetyTimer = window.setTimeout(finishReveal, remainingReveal + 50);

    const tick = () => {
      if (done) return;
      const elapsed = Math.max(0, Date.now() - stageStartRef.current);
      const p = Math.min(1, elapsed / PIXEL_REVEAL_DURATION_MS);
      setProgress(p);

      const canvas = canvasRef.current;
      const img = imgsRef.current[photoIndex];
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

          const imgAspect = img.naturalWidth / img.naturalHeight;
          const boxAspect = w / h;
          let drawW = w;
          let drawH = h;
          let offsetX = 0;
          let offsetY = 0;
          if (imgAspect > boxAspect) {
            drawH = Math.round(w / imgAspect);
            offsetY = Math.round((h - drawH) / 2);
          } else {
            drawW = Math.round(h * imgAspect);
            offsetX = Math.round((w - drawW) / 2);
          }

          const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
          const sampleW = Math.max(
            14,
            Math.round(14 + Math.pow(eased, 2.2) * (drawW - 14))
          );
          const sampleH = Math.max(
            8,
            Math.round((sampleW / Math.max(1, drawW)) * drawH)
          );

          const offscreen = document.createElement("canvas");
          offscreen.width = sampleW;
          offscreen.height = sampleH;
          const offCtx = offscreen.getContext("2d");

          if (offCtx) {
            offCtx.imageSmoothingEnabled = false;
            offCtx.drawImage(img, 0, 0, sampleW, sampleH);

            ctx.fillStyle = "#000000";
            ctx.fillRect(0, 0, w, h);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(
              offscreen,
              0,
              0,
              sampleW,
              sampleH,
              offsetX,
              offsetY,
              drawW,
              drawH
            );
          }
        }
      }

      if (elapsed >= PIXEL_REVEAL_DURATION_MS) {
        finishReveal();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      done = true;
      cancelAnimationFrame(rafId);
      window.clearTimeout(safetyTimer);
    };
  }, [stage, photoIndex, loadedPhotos]);

  // Dedicated 5s auto-advance timer for photo_hold (never waits for click/tap)
  useEffect(() => {
    if (stage !== "photo_hold") return;

    const elapsed = Math.max(0, Date.now() - stageStartRef.current);
    const remaining = Math.max(0, PHOTO_HOLD_AFTER_REVEAL_MS - elapsed);

    const timer = window.setTimeout(() => {
      if (photoIndex + 1 < REVEAL_PHOTOS.length) {
        transitionTo("revealing", photoIndex + 1);
      } else {
        transitionTo("video", photoIndex);
      }
    }, remaining);

    return () => window.clearTimeout(timer);
  }, [stage, photoIndex, transitionTo]);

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

  // Guarantee loop video stays synced with mute toggle and never freezes in tree_loop stage
  useEffect(() => {
    if (stage !== "tree_loop") return;
    const loopVid = loopVideoRef.current;
    if (!loopVid) return;

    loopVid.loop = true;
    loopVid.muted = muted;
    if (!muted) {
      setLoopMutedFallback(false);
    }

    loopVid.play().catch(() => {
      loopVid.muted = true;
      setLoopMutedFallback(true);
      loopVid.play().catch(() => {});
    });
  }, [stage, muted]);

  const handleNextStep = () => {
    bumpActivity();
    if (stage === "revealing" || stage === "photo_hold") {
      if (photoIndex + 1 < REVEAL_PHOTOS.length) {
        transitionTo("revealing", photoIndex + 1);
      } else {
        transitionTo("video", photoIndex);
      }
    }
  };

  const handleClassVideoEnded = () => {
    transitionTo("tree_loop", REVEAL_PHOTOS.length - 1);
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
    if (muted) {
      onToggleMute();
    }
    if (stage === "tree_loop") {
      const loopVid = loopVideoRef.current;
      if (loopVid) {
        loopVid.muted = false;
        setLoopMutedFallback(false);
        loopVid.play().catch(() => {
          loopVid.muted = true;
          setLoopMutedFallback(true);
          loopVid.play().catch(() => {});
        });
      }
      return;
    }

    const video = videoRef.current;
    if (video) {
      video.muted = false;
      setVideoMutedFallback(false);
      video.play().catch(() => {});
    }
  };

  const blurPx = Math.max(0, Math.round((1 - progress) * 18));
  const isVideoOrLoop = stage === "video" || stage === "tree_loop";
  const currentPhotoUrl = REVEAL_PHOTOS[photoIndex] ?? REVEAL_PHOTOS[0];

  return (
    <div
      className={`fixed inset-0 z-50 h-dvh w-screen overflow-hidden bg-black ${
        controlsVisible ? "" : "cursor-none"
      }`}
    >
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

      {/* Top-right auto-hiding semi-transparent controls (fades after 3s without mouse movement) */}
      <div
        className={`fixed right-4 top-4 z-[70] flex items-center gap-2 transition-opacity duration-500 ${
          controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <button
          type="button"
          onClick={() => {
            bumpActivity();
            onToggleMute();
          }}
          aria-label={muted ? "Unmute audio" : "Mute audio"}
          className="inline-flex items-center gap-1.5 rounded-md border border-white/25 bg-black/55 px-2.5 py-1.5 text-xs font-semibold text-white/85 backdrop-blur-sm transition hover:border-[#3fb950] hover:text-[#56d364]"
        >
          {muted ? (
            <>
              <VolumeX className="h-3.5 w-3.5 text-[#ff7b72]" />
              <span>Muted</span>
            </>
          ) : (
            <>
              <Volume2 className="h-3.5 w-3.5 text-[#56d364]" />
              <span>Sound</span>
            </>
          )}
        </button>

        {!isVideoOrLoop && (
          <button
            type="button"
            onClick={handleNextStep}
            className="inline-flex items-center gap-1 rounded-md border border-[#3fb950]/50 bg-black/55 px-3 py-1.5 text-xs font-bold text-[#56d364] backdrop-blur-sm transition hover:bg-[#3fb950] hover:text-[#0d1117]"
          >
            <span>&gt; NEXT</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        )}

        {isHost && onReset && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/25 bg-black/55 px-3 py-1.5 text-xs font-semibold text-white/85 backdrop-blur-sm transition hover:border-[#ff7b72] hover:bg-[#ff7b72]/25 hover:text-[#ff7b72]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
        )}
      </div>

      {/* Stage 1 & 2: Edge-to-edge Photos (object-contain on pure black, no cropping) */}
      {!isVideoOrLoop && (
        <div className="relative h-full w-full bg-black">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={currentPhotoUrl}
            src={currentPhotoUrl}
            alt={`Reveal photo ${photoIndex + 1}`}
            className="h-full w-full object-contain transition-[filter] duration-150"
            style={{
              filter: stage === "revealing" ? `blur(${blurPx}px)` : "none",
            }}
          />

          {stage === "revealing" && loadedPhotos[photoIndex] && (
            <canvas
              ref={canvasRef}
              className="pointer-events-none absolute inset-0 h-full w-full"
              style={{ imageRendering: "pixelated" }}
            />
          )}

          {/* Small bottom-left badge only */}
          <div className="pointer-events-none absolute bottom-4 left-4 z-20 rounded-md border border-white/20 bg-black/60 px-3 py-1.5 backdrop-blur-sm sm:bottom-6 sm:left-6">
            <p className="text-xs font-extrabold tracking-[0.2em] text-[#ff7b72] sm:text-sm">
              {WATERMARK_TITLE}
            </p>
            <p className="text-[10px] font-medium text-white/90 sm:text-xs">
              {WATERMARK_SUBTITLE}
            </p>
          </div>
        </div>
      )}

      {/* Stage 3 & 4: Edge-to-edge Videos (object-cover) with instant seamless switch to Tree Loop */}
      {isVideoOrLoop && (
        <div className="relative h-full w-full bg-black">
          {/* Preloaded & running muted underneath during class video; unmuted on tree_loop unless mute is on */}
          <video
            ref={loopVideoRef}
            src={TREE_LOOP_VIDEO_URL}
            autoPlay
            muted={stage !== "tree_loop" || muted || loopMutedFallback}
            loop
            playsInline
            preload="auto"
            className="absolute inset-0 z-0 h-full w-full object-cover"
          />

          {/* Main Christmas Class Video stacked on top (object-cover); instantly hidden on ended */}
          <video
            ref={videoRef}
            src={VIDEO_URL}
            playsInline
            autoPlay
            muted={muted || videoMutedFallback}
            onEnded={handleClassVideoEnded}
            className={
              stage === "video"
                ? "relative z-10 h-full w-full bg-black object-cover"
                : "hidden"
            }
          />

          {/* If mobile browser blocked autoplay on class video */}
          {stage === "video" && needsUserPlay && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 backdrop-blur-xs">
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

          {/* If class video or tree loop started muted due to browser autoplay policy */}
          {((stage === "video" && !needsUserPlay && (videoMutedFallback || muted)) ||
            (stage === "tree_loop" && (loopMutedFallback || muted))) && (
            <button
              type="button"
              onClick={handleUnmuteVideo}
              className="fixed bottom-6 right-6 z-[70] inline-flex items-center gap-1.5 rounded-full border border-[#3fb950]/60 bg-black/80 px-4 py-2 text-xs font-bold text-[#56d364] shadow-lg backdrop-blur-sm transition hover:bg-[#3fb950] hover:text-[#0d1117]"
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
      )}
    </div>
  );
}
