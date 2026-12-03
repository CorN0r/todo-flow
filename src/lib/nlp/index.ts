import { addDays, addMinutes, addMonths, format } from 'date-fns';
import {
  describeRecurrenceSpan,
  defaultTimeForPeriod,
  extractDates,
  extractPriorities,
  extractRecurrences,
  extractReminders,
  extractTags,
  extractTimes,
  formatDateShortLabel,
  formatHHMM,
  formatLocalDate,
  formatReminderLabel,
  makeValidDate,
  nextMonthAndDayDate,
  nextMonthDayDate,
  nextWeekdayDate,
  resolveClockTime,
  spanKey,
  startOfLocalDay,
  type AnyCandidate,
  type DateCandidate,
  type PriorityCandidate,
  type RecurrenceCandidate,
  type ReminderCandidate,
  type TagMatchCandidate,
  type TimeCandidate,
} from './extractors';
import { findProtectedRanges, overlapsAny } from './protected';
import type { NlpSpan, ParseTaskOptions, ParsedTitle, TagCandidate } from './types';

export type {
  NlpEntityKind,
  NlpSpan,
  ParseTaskOptions,
  ParsedTitle,
  TagCandidate,
} from './types';

function isSuppressed(c: AnyCandidate, suppressed?: ReadonlySet<string>): boolean {
  if (!suppressed || suppressed.size === 0) return false;
  return suppressed.has(spanKey(c.kind, c.raw));
}

function selectNonOverlapping<T extends { start: number; end: number; priority: number }>(
  candidates: T[],
): T[] {
  // 优先保留：匹配更长 > 优先级更高 > 靠前出现
  const sorted = [...candidates].sort((a, b) => {
    const lenDiff = (b.end - b.start) - (a.end - a.start);
    if (lenDiff !== 0) return lenDiff;
    if (b.priority !== a.priority) return b.priority - a.priority;
    return a.start - b.start;
  });

  const chosen: T[] = [];
  for (const cand of sorted) {
    if (chosen.some((x) => cand.start < x.end && cand.end > x.start)) continue;
    chosen.push(cand);
  }
  return chosen.sort((a, b) => a.start - b.start);
}

function isAdjacentGap(input: string, endA: number, startB: number): boolean {
  if (startB < endA) return false;
  const between = input.slice(endA, startB);
  return /^[\s的,，]*$/.test(between);
}

function parseIsoDateLocal(iso: string): Date | null {
  const parts = iso.slice(0, 10).split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  return makeValidDate(parts[0], parts[1], parts[2]);
}

function advanceRecurrenceDate(
  date: Date,
  rec: RecurrenceCandidate,
): Date {
  if (rec.recType === 'daily') return addDays(date, rec.interval);
  if (rec.recType === 'weekly') return addDays(date, rec.interval * 7);
  if (rec.recType === 'monthly') return addMonths(date, rec.interval);
  return addMonths(date, rec.interval * 12);
}

/**
 * 扩展时间/日期 Span 两侧孤立的介词或截止语气词（如「在 下周六 之前 交报告」→ 吸收「在」「之前」），
 * 但保护动词搭配（如「前去」「前往」）与被保护区域。
 */
function expandTemporalBoundaries(
  input: string,
  span: { start: number; end: number },
  occupied: { start: number; end: number }[],
): { start: number; end: number } {
  let { start, end } = span;

  // 前置孤立介词「在」「于」（仅当位于行首或空白/标点之后）
  const beforeSlice = input.slice(0, start);
  const leadMatch = beforeSlice.match(/(^|[\s,，。、])([在于]\s*)$/);
  if (leadMatch) {
    const newStart = start - leadMatch[2].length;
    if (!overlapsAny(newStart, start, occupied)) {
      start = newStart;
    }
  }

  // 后置截止语气词「之前」「以前」「左右」或单字「前」（排除「前去/前往/前进/前端」等常用词）
  const afterSlice = input.slice(end);
  const trailLong = afterSlice.match(/^\s*(?:之前|以前|左右)/);
  if (trailLong) {
    const newEnd = end + trailLong[0].length;
    if (!overlapsAny(end, newEnd, occupied)) {
      end = newEnd;
    }
  } else {
    const trailShort = afterSlice.match(
      /^\s*前(?!(?:去|往|进|来|提|置|端|台|排|面|期|景|途|辈|列|哨|线|沿|锋|天|日|晚|夜|半|年|月|周))/,
    );
    if (trailShort) {
      const newEnd = end + trailShort[0].length;
      if (!overlapsAny(end, newEnd, occupied)) {
        end = newEnd;
      }
    }
  }

  return { start, end };
}

function reconstructTitle(input: string, spans: readonly NlpSpan[]): string {
  if (spans.length === 0) return input.trim();

  const sortedDesc = [...spans].sort((a, b) => b.start - a.start);
  let out = input;

  for (const sp of sortedDesc) {
    const left = out.slice(0, sp.start);
    const right = out.slice(sp.end);
    const needSpace =
      left.length > 0 &&
      right.length > 0 &&
      /[A-Za-z0-9]$/.test(left) &&
      /^[A-Za-z0-9]/.test(right);
    out = left + (needSpace ? ' ' : '') + right;
  }

  return out
    // 移除 Span 后若在空白与正文之间遗留孤立逗号/顿号（如 "评审原型 #前端，下周六交付" → "评审原型 ，交付"）
    .replace(/\s+[,，、;；]+\s*/g, ' ')
    .replace(/[,，、;；]{2,}/g, '，')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[,，。、;；:：\s]+/, '')
    .replace(/[,，。、;；:：\s]+$/, '')
    .trim();
}

/**
 * 四阶段自然语言任务解析器：
 * 1. 保护区扫描（引号/书名号/URL/C#/版本号）
 * 2. 位置无关多实体抽取（日期、时间、周期、提醒、显式 #标签、极简独立 !）
 * 3. 冲突消解与语义融合（合并日期+时间、智能作息推断、过时顺延、周期锚点推导、时刻联动 0m 提醒）
 * 4. 精确 Span 切除与标题重构
 */
export function parseTaskTitle(input: string, options: ParseTaskOptions = {}): ParsedTitle {
  const now = options.now ?? new Date();
  const today = startOfLocalDay(now);
  const todayStr = formatLocalDate(today);
  const nowHHMM = format(now, 'HH:mm');
  const suppressed = options.suppressedKeys;

  const protectedRanges = findProtectedRanges(input);

  const isAllowed = (c: AnyCandidate): boolean => {
    if (overlapsAny(c.start, c.end, protectedRanges)) return false;
    if (isSuppressed(c, suppressed)) return false;
    return true;
  };

  // Stage 2: 抽取全部实体候选
  const tagCands = extractTags(input, options.existingTags).filter(isAllowed);
  const priorityCands = extractPriorities(input).filter(isAllowed);
  const recurrenceCands = extractRecurrences(input).filter(isAllowed);
  const reminderCands = extractReminders(input).filter(isAllowed);
  const dateCands = extractDates(input, now).filter(isAllowed);
  const timeCands = extractTimes(input, now).filter(isAllowed);

  // 先让高确定性的结构化实体（标签/优先级/明确周期/明确提醒/日期/显式时刻）统一竞争非重叠区间
  const nonConvReminders = reminderCands.filter((r) => !r.conversational);
  const explicitTimes = timeCands.filter((t) => !t.isPeriodOnly);
  const periodOnlyTimes = timeCands.filter((t) => t.isPeriodOnly);

  const primaryResolved = selectNonOverlapping<AnyCandidate>([
    ...tagCands,
    ...priorityCands,
    ...recurrenceCands,
    ...nonConvReminders,
    ...dateCands,
    ...explicitTimes,
  ]);

  // 选出各维度主实体（标签允许多枚；日期/时间/周期/提醒/优先级各取首选一枚）
  const activeTags = primaryResolved.filter((c): c is TagMatchCandidate => c.kind === 'tag');
  const activePriority = primaryResolved.find((c): c is PriorityCandidate => c.kind === 'priority') ?? null;
  const activeRecurrence = primaryResolved.find((c): c is RecurrenceCandidate => c.kind === 'recurrence') ?? null;
  let activeReminder: ReminderCandidate | null =
    primaryResolved.find((c): c is ReminderCandidate => c.kind === 'reminder') ?? null;
  const activeDate = primaryResolved.find((c): c is DateCandidate => c.kind === 'date') ?? null;
  let activeTime: TimeCandidate | null =
    primaryResolved.find((c): c is TimeCandidate => c.kind === 'time') ?? null;

  // 若无显式时刻，检查是否有紧跟在日期或周期后面的纯时段词（如「明天下午」「下周六晚上」「每天早上」）
  if (!activeTime) {
    const anchorTemporal = activeDate ?? activeRecurrence;
    if (anchorTemporal) {
      const occupiedPrimary = [
        ...activeTags,
        ...(activePriority ? [activePriority] : []),
        ...(activeRecurrence ? [activeRecurrence] : []),
        ...(activeReminder ? [activeReminder] : []),
        ...(activeDate ? [activeDate] : []),
      ];
      const adjacentPeriod = periodOnlyTimes.find(
        (pt) =>
          !overlapsAny(pt.start, pt.end, occupiedPrimary) &&
          isAdjacentGap(input, anchorTemporal.end, pt.start),
      );
      if (adjacentPeriod) {
        activeTime = adjacentPeriod;
      }
    }
  }

  // 若无明确偏移提醒，检查是否有邻近时间/日期/周期的口语「提醒我」/「提醒」
  if (!activeReminder) {
    const temporals = [activeDate, activeTime, activeRecurrence].filter(
      (x): x is DateCandidate | TimeCandidate | RecurrenceCandidate => x !== null,
    );
    if (temporals.length > 0) {
      const occupiedSoFar = [
        ...activeTags,
        ...(activePriority ? [activePriority] : []),
        ...temporals,
      ];
      const convCands = reminderCands.filter(
        (r) => r.conversational && !overlapsAny(r.start, r.end, occupiedSoFar),
      );
      const matchedConv = convCands.find((rc) => {
        // 位于句首的「提醒我...」或紧跟在日期/时间/周期之后
        const atStart = rc.raw === '提醒我' && input.slice(0, rc.start).trim() === '';
        const rightAfterTemporal = temporals.some((t) => isAdjacentGap(input, t.end, rc.start));
        const rightBeforeTemporal =
          rc.raw === '提醒我' && temporals.some((t) => isAdjacentGap(input, rc.end, t.start));
        return atStart || rightAfterTemporal || rightBeforeTemporal;
      });
      if (matchedConv) {
        activeReminder = matchedConv;
      }
    }
  }

  // Stage 3: 语义融合 —— 算出最终 dueDate / hasExplicitDate / hasExplicitTime / reminderOffset
  let resolvedDate: Date | null = activeDate ? activeDate.date : null;
  let resolvedTimeStr: string | null = null;
  let hasExplicitDate = activeDate !== null;
  let hasExplicitTime = false;

  // 3.1 解析时刻（支持结合前置日期简写如「今晚」「明早」的隐含时段！）
  if (activeTime) {
    if (activeTime.absoluteDateTime) {
      resolvedDate = startOfLocalDay(activeTime.absoluteDateTime);
      resolvedTimeStr = format(activeTime.absoluteDateTime, 'HH:mm');
      hasExplicitDate = true;
      hasExplicitTime = true;
    } else if (activeTime.isPeriodOnly && activeTime.explicitPeriod) {
      const def = defaultTimeForPeriod(activeTime.explicitPeriod);
      resolvedTimeStr = formatHHMM(def.hour, def.minute);
      hasExplicitTime = true;
    } else if (activeTime.rawHour !== undefined && activeTime.minute !== undefined) {
      const inheritedPeriod =
        !activeTime.explicitPeriod &&
        activeDate?.impliedPeriod &&
        isAdjacentGap(input, activeDate.end, activeTime.start)
          ? activeDate.impliedPeriod
          : activeTime.explicitPeriod;

      const clock = resolveClockTime(
        activeTime.rawHour,
        activeTime.minute,
        inheritedPeriod,
        activeTime.hasLeadingZero,
      );
      if (clock) {
        resolvedTimeStr = formatHHMM(clock.hour, clock.minute);
        hasExplicitTime = true;
      } else {
        // 无效时间组合（如「早上18点」）放弃该时间候选
        activeTime = null;
      }
    }
  } else if (activeDate?.impliedPeriod) {
    // 仅有「今晚」「明早」「明晚」且后无具体小时
    const def = defaultTimeForPeriod(activeDate.impliedPeriod);
    resolvedTimeStr = formatHHMM(def.hour, def.minute);
    hasExplicitTime = true;
  }

  // 3.2 若仅有带锚点周期（如「每周五」「每月15号」「每年10月1日」）且无显式日期，推导首次截止日
  if (!resolvedDate && activeRecurrence?.anchor) {
    const anchor = activeRecurrence.anchor;
    if (anchor.kind === 'weekday' && anchor.weekdayIso !== undefined) {
      resolvedDate = nextWeekdayDate(today, anchor.weekdayIso);
      hasExplicitDate = true;
    } else if (anchor.kind === 'monthday' && anchor.day !== undefined) {
      resolvedDate = nextMonthDayDate(today, anchor.day);
      hasExplicitDate = resolvedDate !== null;
    } else if (anchor.kind === 'month_and_day' && anchor.month && anchor.day) {
      resolvedDate = nextMonthAndDayDate(today, anchor.month, anchor.day);
      hasExplicitDate = resolvedDate !== null;
    }
    // 若推导出的首日是今天且明确时刻已过，顺延到下一个周期（如周五 18:00 录「每周五下午5点」）
    if (
      resolvedDate &&
      resolvedTimeStr &&
      formatLocalDate(resolvedDate) === todayStr &&
      resolvedTimeStr <= nowHHMM
    ) {
      resolvedDate = advanceRecurrenceDate(resolvedDate, activeRecurrence);
    }
  }

  // 3.3 仅有时刻（无显式日期、无周期锚点）→ A2 规则：有非今天上下文附着上下文，否则今天未过用今天、已过顺延明天
  if (!resolvedDate && resolvedTimeStr) {
    const baseIso = options.baseDate?.slice(0, 10);
    if (baseIso && baseIso !== todayStr) {
      resolvedDate = parseIsoDateLocal(baseIso) ?? today;
    } else if (resolvedTimeStr <= nowHHMM) {
      resolvedDate = addDays(today, 1);
    } else {
      resolvedDate = today;
    }
  }

  const dueDate = resolvedDate
    ? resolvedTimeStr
      ? `${formatLocalDate(resolvedDate)} ${resolvedTimeStr}`
      : formatLocalDate(resolvedDate)
    : null;

  // 3.4 提醒联动（A3 规则：显式提醒优先；否则有明确时刻自动预选 0m 提醒）
  let reminderOffset: string | null = null;
  let reminderAuto = false;

  if (activeReminder) {
    if (activeReminder.presetOffset) {
      reminderOffset = activeReminder.presetOffset;
      reminderAuto = false;
    } else if (activeReminder.advanceMinutes) {
      const refDue = dueDate ?? options.baseDate ?? null;
      if (refDue) {
        const baseDay = parseIsoDateLocal(refDue) ?? today;
        const [hh, mm] =
          refDue.length > 10 ? refDue.slice(11, 16).split(':').map(Number) : [9, 0];
        const dueDt = new Date(
          baseDay.getFullYear(),
          baseDay.getMonth(),
          baseDay.getDate(),
          hh || 0,
          mm || 0,
        );
        const remDt = addMinutes(dueDt, -activeReminder.advanceMinutes);
        reminderOffset = `custom:${format(remDt, 'yyyy-MM-dd HH:mm')}`;
        reminderAuto = false;
      }
    }
  } else if (hasExplicitTime && dueDate) {
    reminderOffset = '0m';
    reminderAuto = true;
  }

  // 3.5 构建最终互不重叠的 NlpSpan 列表（相邻日期+时间合为单个 datetime span，且检查合并后抑制键）
  const spans: NlpSpan[] = [];
  const fixedRanges = [
    ...protectedRanges,
    ...activeTags.map((t) => ({ start: t.start, end: t.end })),
    ...(activePriority ? [{ start: activePriority.start, end: activePriority.end }] : []),
    ...(activeRecurrence ? [{ start: activeRecurrence.start, end: activeRecurrence.end }] : []),
    ...(activeReminder ? [{ start: activeReminder.start, end: activeReminder.end }] : []),
  ];

  // 日期 / 时间 Span（相邻则合并为一个 datetime span）
  let dateOrTimeSuppressed = false;
  if (activeDate && activeTime && isAdjacentGap(input, activeDate.end, activeTime.start)) {
    const mergedRaw = input.slice(activeDate.start, activeTime.end);
    const mergedKey = spanKey('datetime', mergedRaw);
    if (suppressed?.has(mergedKey)) {
      dateOrTimeSuppressed = true;
    } else {
      const expanded = expandTemporalBoundaries(
        input,
        { start: activeDate.start, end: activeTime.end },
        fixedRanges,
      );
      spans.push({
        key: mergedKey,
        kind: 'datetime',
        start: expanded.start,
        end: expanded.end,
        raw: input.slice(expanded.start, expanded.end),
        label: dueDate ? formatDateShortLabel(dueDate) : mergedRaw,
      });
    }
  } else {
    if (activeDate) {
      const otherRanges = [
        ...fixedRanges,
        ...(activeTime ? [{ start: activeTime.start, end: activeTime.end }] : []),
      ];
      const expanded = expandTemporalBoundaries(
        input,
        { start: activeDate.start, end: activeDate.end },
        otherRanges,
      );
      const label =
        activeDate.impliedPeriod && dueDate
          ? formatDateShortLabel(dueDate)
          : formatDateShortLabel(formatLocalDate(activeDate.date));
      spans.push({
        key: spanKey('date', activeDate.raw),
        kind: 'date',
        start: expanded.start,
        end: expanded.end,
        raw: input.slice(expanded.start, expanded.end),
        label,
      });
    }
    if (activeTime) {
      const otherRanges = [
        ...fixedRanges,
        ...(activeDate ? [{ start: activeDate.start, end: activeDate.end }] : []),
      ];
      const expanded = expandTemporalBoundaries(
        input,
        { start: activeTime.start, end: activeTime.end },
        otherRanges,
      );
      const label = activeTime.absoluteDateTime && dueDate
        ? formatDateShortLabel(dueDate)
        : resolvedTimeStr ?? activeTime.raw;
      spans.push({
        key: spanKey('time', activeTime.raw),
        kind: 'time',
        start: expanded.start,
        end: expanded.end,
        raw: input.slice(expanded.start, expanded.end),
        label,
      });
    }
  }

  // 若整个合并后的 datetime span 被用户抑制，清空日期与自动推导的提醒
  const finalDueDate = dateOrTimeSuppressed ? null : dueDate;
  const finalHasExplicitDate = dateOrTimeSuppressed ? false : hasExplicitDate;
  const finalHasExplicitTime = dateOrTimeSuppressed ? false : hasExplicitTime;
  const finalReminderOffset = dateOrTimeSuppressed && reminderAuto ? null : reminderOffset;
  const finalReminderAuto = dateOrTimeSuppressed && reminderAuto ? false : reminderAuto;

  if (activeRecurrence) {
    spans.push({
      key: spanKey('recurrence', activeRecurrence.raw),
      kind: 'recurrence',
      start: activeRecurrence.start,
      end: activeRecurrence.end,
      raw: activeRecurrence.raw,
      label: describeRecurrenceSpan(activeRecurrence),
    });
  }

  if (activeReminder && finalReminderOffset) {
    spans.push({
      key: spanKey('reminder', activeReminder.raw),
      kind: 'reminder',
      start: activeReminder.start,
      end: activeReminder.end,
      raw: activeReminder.raw,
      label: formatReminderLabel(finalReminderOffset),
    });
  }

  if (activePriority) {
    const pLabels = ['', '低优先级', '中优先级', '高优先级', '紧急'];
    spans.push({
      key: spanKey('priority', activePriority.raw),
      kind: 'priority',
      start: activePriority.start,
      end: activePriority.end,
      raw: activePriority.raw,
      label: pLabels[activePriority.level] || '优先级',
    });
  }

  const tagNames: string[] = [];
  const seenTagLower = new Set<string>();
  for (const t of activeTags) {
    spans.push({
      key: spanKey('tag', t.raw),
      kind: 'tag',
      start: t.start,
      end: t.end,
      raw: t.raw,
      label: `#${t.tagName}`,
    });
    const lower = t.tagName.toLowerCase();
    if (!seenTagLower.has(lower)) {
      seenTagLower.add(lower);
      tagNames.push(t.tagName);
    }
  }

  spans.sort((a, b) => a.start - b.start);

  // Stage 4: 按精确 Span 区间切除并清洗标题
  const cleanedTitle = reconstructTitle(input, spans);
  const recurrence = activeRecurrence
    ? JSON.stringify({ type: activeRecurrence.recType, interval: activeRecurrence.interval })
    : null;

  return {
    title: cleanedTitle || input.trim(),
    dueDate: finalDueDate,
    reminder: finalReminderOffset,
    reminderOffset: finalReminderOffset,
    reminderAuto: finalReminderAuto,
    priority: activePriority?.level ?? null,
    recurrence,
    tagName: tagNames[0] ?? null,
    tagNames,
    hasExplicitDate: finalHasExplicitDate,
    hasExplicitTime: finalHasExplicitTime,
    spans,
  };
}

export function matchTagName(
  tagName: string | null,
  tags: TagCandidate[],
): string | undefined {
  if (!tagName) return undefined;
  const exact = tags.find((t) => t.name === tagName);
  if (exact) return exact.id;
  const lower = tagName.toLowerCase();
  const fuzzy = tags.find((t) => t.name.toLowerCase() === lower);
  return fuzzy?.id;
}

export function matchTagNames(
  tagNames: readonly string[],
  tags: TagCandidate[],
): { matchedIds: string[]; unmatchedNames: string[] } {
  const matchedIds: string[] = [];
  const unmatchedNames: string[] = [];
  const seenId = new Set<string>();

  for (const name of tagNames) {
    const id = matchTagName(name, tags);
    if (id) {
      if (!seenId.has(id)) {
        seenId.add(id);
        matchedIds.push(id);
      }
    } else {
      unmatchedNames.push(name);
    }
  }

  return { matchedIds, unmatchedNames };
}

export function parseTaskInput(
  input: string,
  existingTags: TagCandidate[] = [],
  options: Omit<ParseTaskOptions, 'existingTags'> = {},
) {
  const parsed = parseTaskTitle(input, { ...options, existingTags });
  const { matchedIds, unmatchedNames } = matchTagNames(parsed.tagNames, existingTags);
  return {
    ...parsed,
    tagId: matchedIds[0],
    tagIds: matchedIds,
    unmatchedTagNames: unmatchedNames,
  };
}
