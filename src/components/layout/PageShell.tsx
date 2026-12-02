import type { ReactNode, RefObject, UIEvent } from 'react';
import { cn } from '../../lib/cn';

/**
 * Pixel-aligned horizontal padding pair for fixed chrome vs. edge-anchored `.scroll-page`.
 * `.scroll-page` reserves a 14px `scrollbar-gutter: stable` on the right edge (WebView2/Chromium),
 * so subtracting 14px from the viewport's right padding keeps centered `max-w-*` content aligned
 * to the exact pixel with the fixed header above while keeping >=14–26px breathing room to the thumb.
 */
export const PAGE_CHROME_PAD = 'px-6 md:px-9';
export const PAGE_SCROLL_PAD = 'pl-6 pr-[10px] md:pl-9 md:pr-[22px]';

export function PageStateWrapper({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('h-full w-full pt-4', PAGE_CHROME_PAD, className)}>
      {children}
    </div>
  );
}

export function PageChrome({
  children,
  scrolled = false,
  maxWidthClass,
  className,
  innerClassName,
}: {
  children: ReactNode;
  scrolled?: boolean;
  maxWidthClass?: string;
  className?: string;
  innerClassName?: string;
}) {
  return (
    <div
      data-scrolled={scrolled ? 'true' : undefined}
      className={cn(
        'shrink-0 pt-4 scroll-header-divider',
        PAGE_CHROME_PAD,
        className,
      )}
    >
      {maxWidthClass ? (
        <div className={cn('mx-auto w-full', maxWidthClass, innerClassName)}>
          {children}
        </div>
      ) : (
        children
      )}
    </div>
  );
}

export function PageScrollViewport({
  children,
  scrollRef,
  onScroll,
  maxWidthClass,
  className,
  contentClassName,
}: {
  children: ReactNode;
  scrollRef?: RefObject<HTMLDivElement | null>;
  onScroll?: (e: UIEvent<HTMLDivElement>) => void;
  maxWidthClass?: string;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <div
      ref={scrollRef}
      onScroll={onScroll}
      className={cn(
        'flex-1 min-h-0 overflow-y-auto scroll-page',
        PAGE_SCROLL_PAD,
        className,
      )}
    >
      {maxWidthClass ? (
        <div className={cn('mx-auto w-full', maxWidthClass, contentClassName)}>
          {children}
        </div>
      ) : (
        children
      )}
    </div>
  );
}

export function PageCanvasBody({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex-1 min-h-0 flex flex-col overflow-hidden', PAGE_CHROME_PAD, className)}>
      {children}
    </div>
  );
}
