/**
 * Storage for the inactivity logout: when the signed-in user was last active (shared between
 * tabs), and a one-off flag telling the sign-in page why the user landed there.
 */

export const ACTIVITY_KEY = 'tm-last-activity';
const IDLE_LOGOUT_FLAG = 'tm-idle-logout';

/** Last recorded activity for this user, or 0 if there is none (or it belongs to someone else). */
export function readSharedActivity(userId: string): number {
  try {
    const stored = JSON.parse(window.localStorage.getItem(ACTIVITY_KEY) ?? 'null');
    return stored?.uid === userId ? Number(stored.ts) || 0 : 0;
  } catch {
    return 0;
  }
}

export function writeSharedActivity(userId: string, ts: number) {
  try {
    window.localStorage.setItem(ACTIVITY_KEY, JSON.stringify({ uid: userId, ts }));
  } catch {
    // Storage blocked (private mode): this tab still tracks its own activity in memory.
  }
}

export function clearSharedActivity() {
  try {
    window.localStorage.removeItem(ACTIVITY_KEY);
  } catch {
    // Storage blocked: nothing stored to clear.
  }
}

export function setIdleLogoutFlag() {
  try {
    window.sessionStorage.setItem(IDLE_LOGOUT_FLAG, '1');
  } catch {
    // Non-essential: only used to show an explanation on the sign-in page.
  }
}

export function hasIdleLogoutFlag(): boolean {
  try {
    return window.sessionStorage.getItem(IDLE_LOGOUT_FLAG) === '1';
  } catch {
    return false;
  }
}

export function clearIdleLogoutFlag() {
  try {
    window.sessionStorage.removeItem(IDLE_LOGOUT_FLAG);
  } catch {
    // Storage blocked: the flag was never set.
  }
}
