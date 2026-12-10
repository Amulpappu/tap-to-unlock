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

interface SyncPayload {
  stage: Stage;
  photoIndex: number;
}

const PHOTO_SLOT_MS = PIXEL_REVEAL_DURATION_MS + PHOTO_HOLD_AFTER_REVEAL_MS;

export function UnlockSequence({
  sessionId,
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

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgsRef = useRef<Record<number, HTMLImageElement>>({});
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const loopVideoRef = useRef<HTMLVideoElement | null>(null);
  const syncChannelRef = useRef<ReturnType<
    ReturnType<typeof getSupabaseClient>["channel"]
  > | null>(null);
  const fanfareFiredRef = useRef(false);
  const stageStartRef = useRef<number>(Date.now());
  const stageRef = useRef<Stage>("revealing");
  const photoIndexRef = useRef<number>(0);

  stageRef.current = stage;
  photoIndexRef.current = photoIndex;

  const broadcastStage = useCallback((nextStage: Stage, nextPhotoIndex: number) => {
    if (!syncChannelRef.current) return;
    syncChannelRef.current
      .send({
        type: "broadcast",
        event: "stage_sync",
        payload: { stage: nextStage, photoIndex: nextPhotoIndex } satisfies SyncPayload,
      })
      .catch(() => {});
  }, []);

  const transitionTo = useCallback(
    (nextStage: Stage, nextPhotoIndex: number, shouldBroadcast: boolean) => {
      if (nextStage === "tree_loop") {
        if (videoRef.current) {
          videoRef.current.pause();
        }
        if (loopVideoRef.current) {
          loopVideoRef.current.muted = true;
          loopVideoRef.current.loop = true;
          loopVideoRef.current.play().catch(() => {});
        }
      }

      stageStartRef.current = Date.now();
      setPhotoIndex(nextPhotoIndex);
      setStage(nextStage);
      setProgress(nextStage === "revealing" ? 0 : 1);

      if (shouldBroadcast) {
        broadcastStage(nextStage, nextPhotoIndex);
      }
    },
    [broadcastStage]
  );

  // Subscribe to Realtime broadcast channel so host & phones stay synced on every photo & video step
  useEffect(() => {
    if (!sessionId || !isSupabaseConfigured) return;

    const supabase = getSupabaseClient();
    const channel = supabase
      .channel(`unlock-sync:${sessionId}`, {
        config: {
          broadcast: { self: false },
        },
      })
      .on("broadcast", { event: "stage_sync" }, ({ payload }) => {
        const data = payload as Partial<SyncPayload>;
        if (!data?.stage) return;
        const idx = typeof data.photoIndex === "number" ? data.photoIndex : 0;
        transitionTo(data.stage, idx, false);
      })
      .on("broadcast", { event: "tree_loop" }, () => {
        transitionTo("tree_loop", REVEAL_PHOTOS.length - 1, false);
      })
      .subscribe();

    syncChannelRef.current = channel;

    return () => {
      syncChannelRef.current = null;
      supabase.removeChannel(channel);
    };
  }, [sessionId, transitionTo]);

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

  // Pixel reveal animation loop (contain-fit on dark background, zero cropping) + auto-advance
  useEffect(() => {
    if (stage !== "revealing" && stage !== "photo_hold") return;

    let rafId = 0;

    const tick = () => {
      const elapsed = Math.max(0, Date.now() - stageStartRef.current);

      if (stage === "revealing") {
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

            // Contain-fit math so there is zero cropping and exact alignment with object-contain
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

              ctx.fillStyle = "#070d11";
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
          stageStartRef.current = Date.now();
          setProgress(1);
          setStage("photo_hold");
          return;
        }
        rafId = requestAnimationFrame(tick);
      } else if (stage === "photo_hold") {
        if (elapsed >= PHOTO_HOLD_AFTER_REVEAL_MS) {
          if (photoIndex + 1 < REVEAL_PHOTOS.length) {
            transitionTo("revealing", photoIndex + 1, isHost);
          } else {
            transitionTo("video", photoIndex, isHost);
          }
          return;
        }
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [stage, photoIndex, loadedPhotos, isHost, transitionTo]);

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

  const handleNextStep = () => {
    if (stage === "revealing" || stage === "photo_hold") {
      if (photoIndex + 1 < REVEAL_PHOTOS.length) {
        transitionTo("revealing", photoIndex + 1, isHost);
      } else {
        transitionTo("video", photoIndex, isHost);
      }
    }
  };

  const handleClassVideoEnded = () => {
    transitionTo("tree_loop", REVEAL_PHOTOS.length - 1, isHost);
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
  const currentPhotoUrl = REVEAL_PHOTOS[photoIndex] ?? REVEAL_PHOTOS[0];
  const hasMorePhotos = photoIndex + 1 < REVEAL_PHOTOS.length;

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
              ? `decrypting_photo_${photoIndex + 1}/${REVEAL_PHOTOS.length} (${Math.round(progress * 100)}%)`
              : stage === "photo_hold"
              ? `photo_${photoIndex + 1}/${REVEAL_PHOTOS.length} decrypted :: ${
                  hasMorePhotos ? "next photo queued..." : "launching class video..."
                }`
              : stage === "video"
              ? "playing Christmas-Class-Video-TV.mp4"
              : "looping Christmas-Tree-Loop.mp4 :: MERRY CHRISTMAS"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {!isVideoOrLoop && (
            <button
              type="button"
              onClick={handleNextStep}
              className="inline-flex items-center gap-1 rounded border border-[#3fb950]/60 bg-[#3fb950]/15 px-3 py-1 text-xs font-bold text-[#56d364] transition hover:bg-[#3fb950] hover:text-[#0d1117]"
            >
              <span>&gt; NEXT</span>
              <ChevronRight className="h-3.5 w-3.5" />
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

      {/* Stage 1 & 2: Sequential Pixel Reveal Photos (object-contain, no cropping, bottom-left badge only) */}
      {!isVideoOrLoop && (
        <div className="cmd-subpanel relative overflow-hidden rounded-xl border-[#3fb950]/40">
          <div className="relative aspect-[16/10] w-full bg-[#070d11] sm:aspect-[16/9]">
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

            {/* Small bottom-left badge only (no big centered watermark) */}
            <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-end justify-between gap-2 sm:bottom-5 sm:left-5 sm:right-5">
              <div className="rounded-md border border-white/20 bg-black/60 px-3 py-1.5 backdrop-blur-sm">
                <p className="text-xs font-extrabold tracking-[0.2em] text-[#ff7b72] sm:text-sm">
                  {WATERMARK_TITLE}
                </p>
                <p className="text-[10px] font-medium text-white/90 sm:text-xs">
                  {WATERMARK_SUBTITLE}
                </p>
              </div>

              <div className="rounded-md border border-[#3fb950]/45 bg-black/70 px-3 py-1.5 text-xs font-semibold text-[#56d364]">
                {stage === "revealing"
                  ? `PHOTO ${photoIndex + 1}/${REVEAL_PHOTOS.length} :: ${Math.round(progress * 100)}%`
                  : `PHOTO ${photoIndex + 1}/${REVEAL_PHOTOS.length}`}
              </div>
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

            <div className="pointer-events-none absolute right-3 top-3 z-20 rounded bg-black/45 px-2.5 py-1 text-right backdrop-blur-xs">
              <p className="text-[10px] font-bold tracking-[0.18em] text-white/75 sm:text-xs">
                {WATERMARK_TITLE}
              </p>
              <p className="text-[9px] text-white/60 sm:text-[10px]">
                {WATERMARK_SUBTITLE}
              </p>
            </div>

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
