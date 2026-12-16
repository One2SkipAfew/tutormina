import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Clock } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { isSessionHeld } from '../../lib/sessionKeepAlive';

/** Signed-in users are logged out after this long without any interaction. */
export const IDLE_LIMIT_MS = 60 * 60 * 1000;
/** How long before that the countdown warning is shown. */
export const WARNING_MS = 60 * 1000;

const ACTIVITY_KEY = 'tm-last-activity';
/** Read by the login page to explain why the user was signed out. */
export const IDLE_LOGOUT_FLAG = 'tm-idle-logout';

/** Pages where an hour without input is normal (a video call), so the timer is suspended. */
const EXEMPT_PREFIXES = ['/dashboard/video-room/', '/dashboard/live-session'];

const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'wheel', 'click'] as const;
const WRITE_THROTTLE_MS = 5000;
const SIGN_OUT_TIMEOUT_MS = 5000;

function readSharedActivity(): number {
  try {
    return Number(window.localStorage.getItem(ACTIVITY_KEY)) || 0;
  } catch {
    return 0;
  }
}

function writeSharedActivity(ts: number) {
  try {
    window.localStorage.setItem(ACTIVITY_KEY, String(ts));
  } catch {
    // Storage blocked (private mode): this tab still tracks its own activity in memory.
  }
}

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * Logs the user out after an hour of inactivity, with a one-minute countdown warning.
 *
 * - Idle time is computed from timestamps (not by counting timer ticks), so a laptop that was asleep
 *   or a throttled background tab still logs out on time, and straight away if the limit has passed.
 * - The last-activity time is shared through localStorage, so using one tab keeps the others alive,
 *   and a decision in one tab ("Stay signed in") dismisses the warning in the rest.
 * - While the warning is showing, stray mouse movement does not dismiss it: the user has to choose.
 */
export default function InactivityLogout() {
  const { session, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  const lastActivityRef = useRef(0); // set on mount by recordActivity()
  const lastWriteRef = useRef(0);
  const warningVisibleRef = useRef(false);
  const loggingOutRef = useRef(false);
  const pathRef = useRef(location.pathname);
  const stayButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    pathRef.current = location.pathname;
  }, [location.pathname]);

  const recordActivity = useCallback((force = false) => {
    const now = Date.now();
    lastActivityRef.current = now;
    if (force || now - lastWriteRef.current >= WRITE_THROTTLE_MS) {
      lastWriteRef.current = now;
      writeSharedActivity(now);
    }
  }, []);

  const logOut = useCallback(async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    try {
      window.sessionStorage.setItem(IDLE_LOGOUT_FLAG, '1');
    } catch {
      // Non-essential: only used to show an explanation on the login page.
    }
    setSecondsLeft(null);
    warningVisibleRef.current = false;

    // Normally signOut resolves in a moment. But if the network is down or the auth library is
    // stuck, a user we decided to log out must not simply stay signed in: after a few seconds we
    // clear the stored session ourselves and reload to the login page.
    const finished = await Promise.race([
      signOut().then(() => true, () => true),
      new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), SIGN_OUT_TIMEOUT_MS)),
    ]);

    if (!finished) {
      for (const store of [window.localStorage, window.sessionStorage]) {
        try {
          Object.keys(store)
            .filter((key) => /^sb-.*-auth-token/.test(key))
            .forEach((key) => store.removeItem(key));
        } catch {
          // Storage blocked: nothing stored to clear.
        }
      }
      window.location.assign('/login');
      return;
    }

    loggingOutRef.current = false;
    navigate('/login', { replace: true });
  }, [signOut, navigate]);

  const staySignedIn = useCallback(() => {
    warningVisibleRef.current = false;
    setSecondsLeft(null);
    recordActivity(true);
  }, [recordActivity]);

  const signedIn = Boolean(session);

  useEffect(() => {
    if (!signedIn) return;

    recordActivity(true);

    const onActivity = () => {
      if (!warningVisibleRef.current) recordActivity();
    };
    ACTIVITY_EVENTS.forEach((evt) => window.addEventListener(evt, onActivity, { passive: true, capture: true }));

    const tick = () => {
      const exempt = EXEMPT_PREFIXES.some((p) => pathRef.current.startsWith(p)) || isSessionHeld();
      if (exempt) {
        warningVisibleRef.current = false;
        setSecondsLeft(null);
        recordActivity();
        return;
      }

      // Another tab may have seen activity more recently than this one.
      const last = Math.max(lastActivityRef.current, readSharedActivity());
      const idleFor = Date.now() - last;

      if (idleFor >= IDLE_LIMIT_MS) {
        void logOut();
      } else if (idleFor >= IDLE_LIMIT_MS - WARNING_MS) {
        warningVisibleRef.current = true;
        setSecondsLeft(Math.max(1, Math.ceil((IDLE_LIMIT_MS - idleFor) / 1000)));
      } else if (warningVisibleRef.current) {
        // Activity elsewhere (another tab chose "Stay signed in") cleared the warning.
        warningVisibleRef.current = false;
        setSecondsLeft(null);
      }
    };

    const interval = window.setInterval(tick, 1000);
    // Timers are throttled in background tabs and paused during sleep: re-check the moment we return.
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);

    return () => {
      ACTIVITY_EVENTS.forEach((evt) => window.removeEventListener(evt, onActivity, { capture: true }));
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
    };
  }, [signedIn, recordActivity, logOut]);

  const warningOpen = signedIn && secondsLeft !== null;

  // Move focus into the dialog when it appears; Escape means "keep me signed in" (the safe choice).
  useEffect(() => {
    if (!warningOpen) return;
    stayButtonRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') staySignedIn();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [warningOpen, staySignedIn]);

  if (!warningOpen || secondsLeft === null) return null;

  // Screen readers get a few spaced announcements instead of a new one every second.
  const announce = [60, 30, 10, 5].includes(secondsLeft)
    ? `You will be logged out in ${secondsLeft} seconds.`
    : null;

  return (
    <div className="tm-modal-overlay" role="presentation">
      <div
        className="tm-modal-card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="idle-title"
        aria-describedby="idle-message"
      >
        <div className="tm-modal-icon" style={{ borderColor: '#C03B0E', color: '#C03B0E' }} aria-hidden="true">
          <Clock size={32} />
        </div>
        <h3 id="idle-title" className="tm-modal-title">Still there?</h3>
        <p id="idle-message" className="tm-modal-message">
          For your security you'll be logged out due to inactivity in
          <strong style={{ display: 'block', fontSize: '2rem', margin: '0.5rem 0 0', color: '#151E17', fontVariantNumeric: 'tabular-nums' }}>
            {formatCountdown(secondsLeft)}
          </strong>
        </p>
        <span aria-live="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>
          {announce}
        </span>
        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-outline" onClick={() => void logOut()} style={{ flex: '1 1 140px' }}>
            Log out now
          </button>
          <button type="button" ref={stayButtonRef} className="btn btn-primary" onClick={staySignedIn} style={{ flex: '1 1 140px' }}>
            Stay signed in
          </button>
        </div>
      </div>
    </div>
  );
}
