/**
 * Lets long-running work that involves no mouse or keyboard input (e.g. recording a live session
 * while the user listens) tell the inactivity logout "this person is still here". Each hold is
 * released by the function it returns, so a forgotten release can't keep a session open forever
 * once the owning component unmounts.
 */
const holds = new Set<string>();

export function holdSession(reason: string): () => void {
  holds.add(reason);
  return () => {
    holds.delete(reason);
  };
}

export function isSessionHeld(): boolean {
  return holds.size > 0;
}
