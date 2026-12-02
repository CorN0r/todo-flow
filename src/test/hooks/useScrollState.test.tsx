import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, screen, act } from '@testing-library/react';
import { installGlobalScrollObserver, useScrollShadow } from '../../hooks/useScrollState';

function ScrollHarness() {
  const { scrollRef, scrolled, onScroll, resetScroll } = useScrollShadow();
  return (
    <div>
      <div data-testid="header" data-scrolled={scrolled ? 'true' : undefined} />
      <button type="button" onClick={resetScroll}>reset</button>
      <div
        ref={scrollRef}
        data-testid="viewport"
        className="scroll-panel"
        onScroll={onScroll}
      />
    </div>
  );
}

describe('useScrollState', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    installGlobalScrollObserver();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('toggles data-scrolled on header when scrollTop crosses threshold and resets cleanly', () => {
    render(<ScrollHarness />);
    const header = screen.getByTestId('header');
    const viewport = screen.getByTestId('viewport');

    expect(header).not.toHaveAttribute('data-scrolled');

    Object.defineProperty(viewport, 'scrollTop', { value: 24, writable: true });
    fireEvent.scroll(viewport);
    expect(header).toHaveAttribute('data-scrolled', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'reset' }));
    expect(viewport.scrollTop).toBe(0);
    expect(header).not.toHaveAttribute('data-scrolled');
  });

  it('marks .scroll-panel containers with data-scrolling during scroll and clears after idle timeout', () => {
    render(<ScrollHarness />);
    const viewport = screen.getByTestId('viewport');

    expect(viewport).not.toHaveAttribute('data-scrolling');
    fireEvent.scroll(viewport);
    expect(viewport).toHaveAttribute('data-scrolling', 'true');

    act(() => {
      vi.advanceTimersByTime(699);
    });
    expect(viewport).toHaveAttribute('data-scrolling', 'true');

    act(() => {
      vi.advanceTimersByTime(2);
    });
    expect(viewport).not.toHaveAttribute('data-scrolling');
  });
});
