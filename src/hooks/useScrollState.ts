import { useCallback, useRef, useState, type UIEvent } from 'react';

const SCROLL_ACTIVE_SELECTOR = '.scroll-page, .scroll-panel, .scroll-popover';
const SCROLL_IDLE_MS = 700;

let observerInstalled = false;

/**
 * Installs a single capture-phase scroll listener on `document` that marks
 * scrolling containers with `data-scrolling="true"` for 700ms so hover-reveal
 * `.scroll-panel` scrollbars appear smoothly during wheel/trackpad scrolling
 * without React re-renders.
 */
export function installGlobalScrollObserver(): void {
  if (observerInstalled || typeof document === 'undefined') return;
  observerInstalled = true;

  const timers = new WeakMap<HTMLElement, number>();

  document.addEventListener(
    'scroll',
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches(SCROLL_ACTIVE_SELECTOR)) return;

      target.dataset.scrolling = 'true';
      const prev = timers.get(target);
      if (prev !== undefined) window.clearTimeout(prev);

      const timer = window.setTimeout(() => {
        delete target.dataset.scrolling;
        timers.delete(target);
      }, SCROLL_IDLE_MS);
      timers.set(target, timer);
    },
    { capture: true, passive: true },
  );
}

/**
 * Tracks whether a scrollable viewport has been scrolled past the top edge,
 * driving a subtle hairline + shadow divider on the fixed header above it.
 */
export function useScrollShadow() {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);

  const onScroll = useCallback((e: UIEvent<HTMLElement>) => {
    const next = e.currentTarget.scrollTop > 2;
    setScrolled((prev) => (prev === next ? prev : next));
  }, []);

  const resetScroll = useCallback(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
    setScrolled(false);
  }, []);

  return { scrollRef, scrolled, onScroll, resetScroll };
}
