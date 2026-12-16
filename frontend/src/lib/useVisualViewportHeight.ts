import { useEffect } from 'react';

/**
 * Publishes the *visible* viewport height as the CSS variable `--vv-height` while `active`.
 *
 * Why: on iOS Safari the on-screen keyboard does not shrink the layout viewport (neither 100vh nor
 * 100dvh change), so a bottom-pinned chat composer ends up hidden behind the keyboard. The
 * VisualViewport API reports the area that is actually visible; sizing the chat to it keeps the
 * composer above the keyboard. Android Chrome already resizes via `interactive-widget` in the
 * viewport meta, in which case this just reports the same number.
 */
export function useVisualViewportHeight(active: boolean): void {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!active || !vv) return;

    const root = document.documentElement;
    const update = () => {
      root.style.setProperty('--vv-height', `${Math.round(vv.height)}px`);
      // iOS scrolls the page to reveal a focused field; a fixed-height chat doesn't need that.
      if (vv.offsetTop > 0) window.scrollTo(0, 0);
    };

    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      root.style.removeProperty('--vv-height');
    };
  }, [active]);
}
