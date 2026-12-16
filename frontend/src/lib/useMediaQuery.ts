import { useSyncExternalStore } from 'react';

/**
 * Subscribes to a CSS media query. Uses useSyncExternalStore so the value is correct on first
 * render (no flash of the desktop layout on a phone) and updates when the viewport changes,
 * e.g. on rotation.
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** Matches the breakpoint where the chat switches from side-by-side panes to list → thread. */
export const CHAT_SINGLE_PANE_QUERY = '(max-width: 860px)';
