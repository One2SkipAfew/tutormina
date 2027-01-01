import { useCallback, useEffect, useRef, useState } from 'react';
import { useHref, useLocation, useNavigate } from 'react-router-dom';
import { Clock } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  ACTIVITY_KEY, clearIdleLogoutFlag, clearSharedActivity, readSharedActivity, setIdleLogoutFlag,
  writeSharedActivity,
} from '../../lib/sessionActivity';
import { isSessionHeld, KEEPALIVE_CHANGE_EVENT } from '../../lib/sessionKeepAlive';
import { clearStoredSession } from '../../lib/supabaseClient';

/** Signed-in users are logged out after this long without any interaction. */
const IDLE_LIMIT_MS = 30 * 60 * 1000;
/** How long before that the countdown warning is shown. */
const WARNING_MS = 60 * 1000;

/** Pages where 30 minutes without input is normal (a video call), so the timer is suspended. */
const EXEMPT_PREFIXES = ['/dashboard/video-room/', '/dashboard/live-session', '/app/live/'];

const ACTIVITY_EVENTS = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'wheel', 'click'] as const;
const WRITE_THROTTLE_MS = 5000;
const SIGN_OUT_TIMEOUT_MS = 5000;

const isExempt = (path: string) => EXEMPT_PREFIXES.some((p) => path.startsWith(p)) || isSessionHeld();

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/**
 * Logs the user out after 30 minutes of inactivity, with a one-minute countdown warning.
 *
 * - Idle time is computed from stored timestamps (not by counting timer ticks), so a laptop that was
 *   asleep, a throttled background tab, or a tab that was closed and reopened all log out on time.
 * - The last-activity time is shared through localStorage, so using one tab keeps the others alive,
 *   and a decision in one tab ("Stay signed in") dismisses the warning in the rest.
 * - While the warning is showing, stray mouse movement does not dismiss it: the user has to choose.
 *
 * `loginPath` is where to go afterwards ("/signin" in TutorMina Schools).
 */
export default function InactivityLogout({ loginPath = '/login' }: { loginPath?: string }) {
  const { session, loading: authLoading, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const loginHref = useHref(loginPath);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);

  const userId = session?.user?.id;

  const lastActivityRef = useRef(0);
  const lastWriteRef = useRef(0);
  const warningVisibleRef = useRef(false);
  const loggingOutRef = useRef(false);
  const pathRef = useRef(location.pathname);
  const stayButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    pathRef.current = location.pathname;
  }, [location.pathname]);

  // Signed out (by any route): forget the old timestamp so it can't count against the next sign-in.
  useEffect(() => {
    if (!authLoading && !userId) {
      lastActivityRef.current = 0;
      clearSharedActivity();
    }
  }, [authLoading, userId]);

  const recordActivity = useCallback(
    (force = false) => {
      if (!userId || loggingOutRef.current) return;
      const now = Date.now();
      lastActivityRef.current = now;
      if (force || now - lastWriteRef.current >= WRITE_THROTTLE_MS) {
        lastWriteRef.current = now;
        writeSharedActivity(userId, now);
      }
    },
    [userId]
  );

  const logOut = useCallback(async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    setIdleLogoutFlag();
    setSecondsLeft(null);
    warningVisibleRef.current = false;

    await Promise.race([
      signOut().catch(() => undefined),
      new Promise((resolve) => window.setTimeout(resolve, SIGN_OUT_TIMEOUT_MS)),
    ]);

    // With no network (e.g. a laptop that just woke up) Supabase keeps the session when sign-out
    // fails. The user must not stay signed in, so clear it ourselves and reload the login page.
    if (clearStoredSession()) {
      clearSharedActivity();
      window.location.assign(loginHref);
      return;
    }

    loggingOutRef.current = false;
    navigate(loginPath, { replace: true });
  }, [signOut, navigate, loginPath, loginHref]);

  const staySignedIn = useCallback(() => {
    warningVisibleRef.current = false;
    setSecondsLeft(null);
    recordActivity(true);
  }, [recordActivity]);

  useEffect(() => {
    if (!userId) return;
    if (!loggingOutRef.current) clearIdleLogoutFlag(); // Signed in again: the sign-in notice is done.

    // Check the stored time before overwriting it, so reopening the site after the limit logs the
    // user out instead of restarting the clock.
    const lastSeen = readSharedActivity(userId);
    if (lastSeen > 0) {
      lastActivityRef.current = lastSeen;
      if (!isExempt(pathRef.current) && Date.now() - lastSeen >= IDLE_LIMIT_MS) {
        void logOut();
        return;
      }
    } else {
      recordActivity(true);
    }

    const tick = () => {
      if (loggingOutRef.current) return;
      if (isExempt(pathRef.current)) {
        warningVisibleRef.current = false;
        setSecondsLeft(null);
        recordActivity();
        return;
      }

      // Another tab may have seen activity more recently than this one.
      lastActivityRef.current = Math.max(lastActivityRef.current, readSharedActivity(userId));
      const idleFor = Date.now() - lastActivityRef.current;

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

    // On waking from sleep a mouse movement can arrive before the next tick. It must not restart the
    // clock once the warning is due, so let tick() decide first.
    const onActivity = () => {
      if (Date.now() - lastActivityRef.current >= IDLE_LIMIT_MS - WARNING_MS) tick();
      else if (!warningVisibleRef.current) recordActivity();
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === ACTIVITY_KEY) tick();
    };

    // A call, recording or AI job starting or finishing counts as activity.
    const onKeepAliveChange = () => {
      warningVisibleRef.current = false;
      setSecondsLeft(null);
      recordActivity(true);
    };

    ACTIVITY_EVENTS.forEach((evt) => window.addEventListener(evt, onActivity, { passive: true, capture: true }));
    const interval = window.setInterval(tick, 1000);
    // Timers are throttled in background tabs and paused during sleep: re-check the moment we return.
    document.addEventListener('visibilitychange', tick);
    window.addEventListener('focus', tick);
    window.addEventListener('storage', onStorage);
    window.addEventListener(KEEPALIVE_CHANGE_EVENT, onKeepAliveChange);

    return () => {
      ACTIVITY_EVENTS.forEach((evt) => window.removeEventListener(evt, onActivity, { capture: true }));
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
      window.removeEventListener('focus', tick);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(KEEPALIVE_CHANGE_EVENT, onKeepAliveChange);
    };
  }, [userId, recordActivity, logOut]);

  const warningOpen = Boolean(userId) && secondsLeft !== null;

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
          You&apos;ve been inactive for a while. For your security, you&apos;ll be logged out in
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
