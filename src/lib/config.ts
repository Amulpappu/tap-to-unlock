// ============================================================================
// MEDIA CONSTANTS
// ============================================================================

/**
 * Group reveal photos shown sequentially (2.5s pixel reveal + 6s hold each).
 */
export const REVEAL_PHOTOS = [
  "/media/reveal-1-class-wall.jpg",
  "/media/reveal-2-group-photos.jpg",
] as const;

/**
 * Christmas class video played right after the reveal photos complete.
 */
export const VIDEO_URL = "/media/Christmas-Class-Video-TV.mp4";

/**
 * Seamless looping Christmas tree video played immediately when the class video ends.
 */
export const TREE_LOOP_VIDEO_URL = "/media/Christmas-Tree-Loop.mp4";

// ============================================================================
// BRANDING & TIMING CONSTANTS
// ============================================================================

export const WATERMARK_TITLE = "RATHINAM";
export const WATERMARK_SUBTITLE = "B.E. CSE (Cyber Security) - B";
export const CLASS_HEADER_COMMENT =
  "# B.E. CSE (Cyber Security) — Section B · Rathinam Technical Campus";
export const TERMINAL_PROMPT = "root@rathinam:~/christmas$";
export const TERMINAL_WINDOW_TITLE = "root@rathinam: ~/christmas — CLAUDE CMD";

/** Maximum selectable phones on /host */
export const MAX_PHONES = 60;

/** Duration of each pixel-to-sharp reveal animation (ms) */
export const PIXEL_REVEAL_DURATION_MS = 2500;

/** Hold duration showing each crisp photo before advancing (ms) */
export const PHOTO_HOLD_AFTER_REVEAL_MS = 6000;

/** Countdown duration in COUNTDOWN mode (ms) */
export const COUNTDOWN_DURATION_MS = 3000;
