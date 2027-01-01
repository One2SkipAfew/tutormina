/**
 * Lets long-running features that involve no mouse or keyboard input — livestreaming, video
 * conferencing (where pointer events stay inside the Daily.co iframe), and background AI jobs
 * (transcription, OCR, PDF/file summarisation, fact-checking) — tell the 30-minute inactivity
 * guard "this user's session is actively in use".
 *
 * Each call to holdSession() allocates a unique token, so overlapping holds (e.g. two background
 * AI jobs running at once, or an AI summary triggered during a live session) are reference-counted
 * independently and only release when the last active task finishes.
 */

export const KEEPALIVE_CHANGE_EVENT = 'tm-session-hold-change';

const activeHolds = new Map<number, string>();
let nextHoldId = 1;

function notifyHoldChange() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(KEEPALIVE_CHANGE_EVENT));
  }
}

export function holdSession(reason: string): () => void {
  const id = nextHoldId++;
  activeHolds.set(id, reason);
  notifyHoldChange();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeHolds.delete(id);
    notifyHoldChange();
  };
}

export function isSessionHeld(): boolean {
  return activeHolds.size > 0;
}

/** Runs an async operation (e.g. background AI processing) while holding the session active. */
export async function withSessionHold<T>(reason: string, task: () => Promise<T>): Promise<T> {
  const release = holdSession(reason);
  try {
    return await task();
  } finally {
    release();
  }
}
