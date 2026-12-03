import {
  forwardRef,
  useCallback,
  useRef,
  useState,
  type InputHTMLAttributes,
} from 'react';
import { cn } from '../../lib/cn';
import type { NlpSpan } from '../../lib/nlp';

export interface NlpHighlightInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> {
  value: string;
  spans: readonly NlpSpan[];
  unmatchedTagNames?: readonly string[];
  /** 外层容器附加类名（默认 flex-1 min-w-0） */
  containerClassName?: string;
  /** 镜像文字色（默认 text-[var(--ink-primary)]，移动端可传移动端变量） */
  mirrorTextClassName?: string;
  /** 命中高亮芯片样式（不可含水平 padding 或加粗，避免光标错位） */
  highlightClassName?: string;
  /** 未匹配标签高亮样式 */
  unmatchedHighlightClassName?: string;
}

interface TextSegment {
  text: string;
  span?: NlpSpan;
}

function buildSegments(value: string, spans: readonly NlpSpan[]): TextSegment[] {
  if (!value || spans.length === 0) return [{ text: value }];

  const segments: TextSegment[] = [];
  let cursor = 0;

  for (const sp of spans) {
    if (sp.start < cursor || sp.end > value.length || sp.start >= sp.end) continue;
    if (sp.start > cursor) {
      segments.push({ text: value.slice(cursor, sp.start) });
    }
    segments.push({ text: value.slice(sp.start, sp.end), span: sp });
    cursor = sp.end;
  }

  if (cursor < value.length) {
    segments.push({ text: value.slice(cursor) });
  }

  return segments;
}

/**
 * 带行内实时 NLP 高亮镜像层的输入框：
 * - 识别到的日期/时间/周期/提醒/#标签在输入框正文原地显示柔和主题底色；
 * - 高亮片段零水平 padding、零字重变化，并同步滚动偏移，确保光标 100% 精准对齐；
 * - IME 组词态（onCompositionStart..End）自动退回原生渲染，绝不遮挡拼音下划线。
 */
export const NlpHighlightInput = forwardRef<HTMLInputElement, NlpHighlightInputProps>(
  function NlpHighlightInput(
    {
      value,
      spans,
      unmatchedTagNames = [],
      containerClassName,
      className,
      mirrorTextClassName = 'text-[var(--ink-primary)]',
      highlightClassName = 'bg-[var(--accent-soft)] text-[var(--accent-ink)] rounded-[3px]',
      unmatchedHighlightClassName = 'bg-[var(--signal-danger-soft)] text-[var(--signal-danger)] rounded-[3px]',
      onScroll,
      onKeyUp,
      onSelect,
      onCompositionStart,
      onCompositionEnd,
      onChange,
      ...rest
    },
    forwardedRef,
  ) {
    const innerRef = useRef<HTMLInputElement | null>(null);
    const [scrollLeft, setScrollLeft] = useState(0);
    const [isComposing, setIsComposing] = useState(false);

    const assignRef = useCallback(
      (node: HTMLInputElement | null) => {
        innerRef.current = node;
        if (typeof forwardedRef === 'function') forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
      },
      [forwardedRef],
    );

    const syncScroll = useCallback(() => {
      const el = innerRef.current;
      if (!el) return;
      setScrollLeft(el.scrollLeft);
    }, []);

    const showOverlay = value.length > 0 && spans.length > 0 && !isComposing;
    const segments = showOverlay ? buildSegments(value, spans) : [];

    return (
      <div className={cn('relative flex-1 min-w-0 flex items-center', containerClassName)}>
        {showOverlay && (
          <div
            aria-hidden="true"
            data-testid="nlp-highlight-mirror"
            className={cn(
              'pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre select-none',
              className,
              mirrorTextClassName,
              'border-transparent bg-transparent',
            )}
          >
            <span
              className="inline-block whitespace-pre"
              style={scrollLeft ? { transform: `translateX(-${scrollLeft}px)` } : undefined}
            >
              {segments.map((seg, idx) => {
                if (!seg.span) {
                  return <span key={idx}>{seg.text}</span>;
                }
                const isUnmatchedTag =
                  seg.span.kind === 'tag' &&
                  unmatchedTagNames.includes(seg.span.raw.slice(1));
                return (
                  <mark
                    key={`${seg.span.key}-${seg.span.start}`}
                    data-nlp-kind={seg.span.kind}
                    className={cn(
                      'bg-transparent p-0 font-inherit',
                      isUnmatchedTag ? unmatchedHighlightClassName : highlightClassName,
                    )}
                  >
                    {seg.text}
                  </mark>
                );
              })}
            </span>
          </div>
        )}

        <input
          {...rest}
          ref={assignRef}
          value={value}
          onChange={(e) => {
            onChange?.(e);
            syncScroll();
          }}
          onScroll={(e) => {
            syncScroll();
            onScroll?.(e);
          }}
          onKeyUp={(e) => {
            syncScroll();
            onKeyUp?.(e);
          }}
          onSelect={(e) => {
            syncScroll();
            onSelect?.(e);
          }}
          onCompositionStart={(e) => {
            setIsComposing(true);
            onCompositionStart?.(e);
          }}
          onCompositionEnd={(e) => {
            setIsComposing(false);
            onCompositionEnd?.(e);
            syncScroll();
          }}
          className={cn(
            'relative z-10 w-full bg-transparent outline-none',
            className,
            showOverlay &&
              'text-transparent caret-[var(--ink-primary)] selection:bg-[var(--accent-soft)] selection:text-[var(--ink-primary)]',
          )}
        />
      </div>
    );
  },
);
