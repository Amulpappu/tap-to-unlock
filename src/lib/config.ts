// ============================================================================
// MEDIA PLACEHOLDER CONSTANTS — SWAP YOUR FILES / URLS HERE
// ============================================================================

/**
 * Group photo shown during the 2.5s Pixel Reveal animation.
 * You can either:
 *   1. Drop your image into `/public/media/group-photo.png` and set "/media/group-photo.png", OR
 *   2. Paste any public HTTPS URL (e.g., Supabase Storage, Cloudinary, Vercel Blob).
 */
export const GROUP_PHOTO_URL =
  "https://images.unsplash.com/photo-1512389142860-9c449e58a543?auto=format&fit=crop&w=1600&q=85";

/**
 * Christmas class video played right after the photo pixel-reveal completes.
 * You can either:
 *   1. Drop your MP4 into `/public/media/christmas-class-video.mp4` and set "/media/christmas-class-video.mp4", OR
 *   2. Paste any public MP4 URL (Supabase Storage / Cloudflare R2 / Vercel Blob recommended for large MP4s).
 */
export const VIDEO_URL =
  "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4";

// ============================================================================
// BRANDING & TIMING CONSTANTS
// ============================================================================

export const WATERMARK_TITLE = "RATHINAM";
export const WATERMARK_SUBTITLE = "B.E. CSE (Cyber Security) - B";
export const TERMINAL_PROMPT = "root@rathinam:~#";
export const TERMINAL_WINDOW_TITLE = "~/cyber-christmas — bash";

/** Duration of the pixel-to-sharp reveal animation (ms) */
export const PIXEL_REVEAL_DURATION_MS = 2500;

/** Extra pause showing the crisp photo + watermark before transitioning to the video (ms) */
export const PHOTO_HOLD_AFTER_REVEAL_MS = 2200;

/** Countdown duration in COUNTDOWN mode (ms) */
export const COUNTDOWN_DURATION_MS = 3000;
