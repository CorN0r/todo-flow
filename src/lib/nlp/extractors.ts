import { addDays, addMinutes, addMonths, endOfMonth, format, startOfMonth } from 'date-fns';
import {
  CN_WEEKDAY_TO_ISO,
  EN_WEEKDAY_TO_ISO,
  ISO_WEEKDAY_CN,
  getIsoWeekday,
  parseChineseNumber,
} from './numbers';
import type { NlpEntityKind, TagCandidate } from './types';

export type PeriodKind =
  | '凌晨'
  | '早上'
  | '上午'
  | '中午'
  | '下午'
  | '傍晚'
  | '晚上';

export interface DateCandidate {
  kind: 'date';
  start: number;
  end: number;
  raw: string;
  date: Date; // local start-of-day
  impliedPeriod?: PeriodKind;
  priority: number;
}

export interface TimeCandidate {
  kind: 'time';
  start: number;
  end: number;
  raw: string;
  /** 若为相对时间偏移（如 30分钟后），直接携带完整绝对时间 */
  absoluteDateTime?: Date;
  rawHour?: number;
  minute?: number;
  explicitPeriod?: PeriodKind;
  hasLeadingZero?: boolean;
  isPeriodOnly?: boolean;
  priority: number;
}

export interface RecurrenceAnchor {
  kind: 'weekday' | 'monthday' | 'month_and_day';
  weekdayIso?: number;
  month?: number;
  day?: number;
}

export interface RecurrenceCandidate {
  kind: 'recurrence';
  start: number;
  end: number;
  raw: string;
  recType: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval: number;
  anchor?: RecurrenceAnchor;
  priority: number;
}

export interface ReminderCandidate {
  kind: 'reminder';
  start: number;
  end: number;
  raw: string;
  /** 预设值如 '0m' | '-5m' | '-30m' | '-1h' | '-1d' | '-1w' */
  presetOffset?: string;
  /** 非预设偏移分钟数（正数表示提前 N 分钟），由 Refiner 结合 dueDate 算成 custom: */
  advanceMinutes?: number;
  /** 是否为「提醒我」这类口语词（仅在句中有时间/日期/周期且邻近时生效） */
  conversational?: boolean;
  priority: number;
}

export interface PriorityCandidate {
  kind: 'priority';
  start: number;
  end: number;
  raw: string;
  level: number; // 1..4
  priority: number;
}

export interface TagMatchCandidate {
  kind: 'tag';
  start: number;
  end: number;
  raw: string;
  tagName: string;
  priority: number;
}

export type AnyCandidate =
  | DateCandidate
  | TimeCandidate
  | RecurrenceCandidate
  | ReminderCandidate
  | PriorityCandidate
  | TagMatchCandidate;

export function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function makeValidDate(year: number, month1: number, day: number): Date | null {
  if (month1 < 1 || month1 > 12 || day < 1 || day > 31) return null;
  const d = new Date(year, month1 - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month1 - 1 || d.getDate() !== day) {
    return null;
  }
  return d;
}

export function getThisMonday(today: Date): Date {
  return addDays(today, -getIsoWeekday(today));
}

export function nextWeekdayDate(today: Date, targetIso: number): Date {
  const currentIso = getIsoWeekday(today);
  const diff = (targetIso - currentIso + 7) % 7;
  return addDays(today, diff);
}

export function nextMonthDayDate(today: Date, day: number): Date | null {
  if (day < 1 || day > 31) return null;
  const currentYear = today.getFullYear();
  const currentMonth1 = today.getMonth() + 1;
  const thisMonthCandidate = makeValidDate(currentYear, currentMonth1, day);
  if (thisMonthCandidate && thisMonthCandidate >= today) {
    return thisMonthCandidate;
  }
  for (let offset = 1; offset <= 12; offset++) {
    const base = new Date(currentYear, today.getMonth() + offset, 1);
    const cand = makeValidDate(base.getFullYear(), base.getMonth() + 1, day);
    if (cand) return cand;
  }
  return null;
}

export function nextMonthAndDayDate(today: Date, month1: number, day: number): Date | null {
  const year = today.getFullYear();
  for (let yOffset = 0; yOffset <= 4; yOffset++) {
    const cand = makeValidDate(year + yOffset, month1, day);
    if (cand && cand >= today) return cand;
  }
  return null;
}

export function normalizePeriod(raw: string): PeriodKind {
  switch (raw) {
    case '凌晨':
    case '半夜':
      return '凌晨';
    case '清晨':
    case '早上':
    case '早晨':
    case '早':
      return '早上';
    case '上午':
      return '上午';
    case '中午':
      return '中午';
    case '下午':
      return '下午';
    case '傍晚':
      return '傍晚';
    case '晚上':
    case '晚间':
    case '晚':
    case '夜里':
    case '夜间':
      return '晚上';
    default:
      return '上午';
  }
}

export function defaultTimeForPeriod(period: PeriodKind): { hour: number; minute: number } {
  switch (period) {
    case '凌晨':
      return { hour: 1, minute: 0 };
    case '早上':
    case '上午':
      return { hour: 9, minute: 0 };
    case '中午':
      return { hour: 12, minute: 0 };
    case '下午':
      return { hour: 14, minute: 0 };
    case '傍晚':
      return { hour: 18, minute: 0 };
    case '晚上':
      return { hour: 20, minute: 0 };
  }
}

/**
 * 结合时段词与智能作息推断将原始时分归一化为 24 小时制 HH:MM。
 * - 有明确时段词时按时段语义严格换算（修复「中午11点→11:00」「晚上12点→23:59」）；
 * - 无时段词时：前导零（如 03:00）按字面 24h；否则 1-6 点智能推断为下午 13-18 点，7-12 点为上午/中午。
 */
export function resolveClockTime(
  rawHour: number,
  minute: number,
  period?: PeriodKind,
  hasLeadingZero = false,
): { hour: number; minute: number } | null {
  if (minute < 0 || minute > 59 || rawHour < 0 || rawHour > 24) return null;

  let hour = rawHour;
  let finalMinute = minute;

  if (period) {
    switch (period) {
      case '凌晨':
        if (hour === 12) hour = 0;
        else if (hour > 6) return null;
        break;
      case '早上':
      case '上午':
        if (hour > 12) return null;
        break;
      case '中午':
        if (hour >= 1 && hour <= 3) hour += 12;
        else if (hour === 11 || hour === 12 || (hour >= 13 && hour <= 15)) {
          // keep as-is: 中午11点=11:00, 中午12点=12:00
        } else {
          return null;
        }
        break;
      case '下午':
        if (hour >= 1 && hour <= 11) hour += 12;
        else if (hour < 12 || hour > 23) return null;
        break;
      case '傍晚':
      case '晚上':
        if (hour === 12 && finalMinute === 0) {
          // 中文「晚上12点」指当晚午夜结束，用 23:59 避免回落到当天凌晨 00:00
          hour = 23;
          finalMinute = 59;
        } else if (hour >= 1 && hour <= 11) {
          hour += 12;
        } else if (hour < 12 || hour > 23) {
          return null;
        }
        break;
    }
  } else {
    if (hour === 24 && finalMinute === 0) {
      hour = 23;
      finalMinute = 59;
    } else if (hour > 23) {
      return null;
    } else if (!hasLeadingZero && hour >= 1 && hour <= 6) {
      // 智能作息推断：1–6 点默认下午 13:00–18:00
      hour += 12;
    }
  }

  if (hour < 0 || hour > 23 || finalMinute < 0 || finalMinute > 59) return null;
  return { hour, minute: finalMinute };
}

export function formatHHMM(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function formatRecurrenceLabel(recType: string, interval: number): string {
  if (recType === 'daily') return interval > 1 ? `每${interval}天` : '每天';
  if (recType === 'weekly') return interval > 1 ? `每${interval}周` : '每周';
  if (recType === 'monthly') return interval > 1 ? `每${interval}个月` : '每月';
  if (recType === 'yearly') return interval > 1 ? `每${interval}年` : '每年';
  return '重复';
}

export function formatDateShortLabel(dueDate: string): string {
  const datePart = dueDate.slice(0, 10);
  const [, mStr, dStr] = datePart.split('-');
  const m = parseInt(mStr, 10);
  const d = parseInt(dStr, 10);
  const timePart = dueDate.length > 10 ? ` ${dueDate.slice(11, 16)}` : '';
  return `${m}月${d}日${timePart}`;
}

// ─── 1. 显式 #标签 抽取 ───

export function extractTags(
  input: string,
  existingTags: TagCandidate[] = [],
): TagMatchCandidate[] {
  const results: TagMatchCandidate[] = [];
  const re = /(^|[\s,，。、;；(（[【])#([^\s#.,，。、;；:：!！?？)）\]】"'“”《》「」]+)/g;
  const tagNameSet = new Set(existingTags.map((t) => t.name.toLowerCase()));

  let m: RegExpExecArray | null;
  while ((m = re.exec(input)) !== null) {
    const prefixLen = m[1].length;
    const tagName = m[2];
    // 纯数字如 #123 默认视为编号，除非已有同名标签
    if (/^\d+$/.test(tagName) && !tagNameSet.has(tagName.toLowerCase())) {
      continue;
    }
    const start = m.index + prefixLen;
    const end = start + 1 + tagName.length;
    results.push({
      kind: 'tag',
      start,
      end,
      raw: input.slice(start, end),
      tagName,
      priority: 95,
    });
  }
  return results;
}

// ─── 2. 极简显式优先级（仅独立半角 !–!!!!） ───

export function extractPriorities(input: string): PriorityCandidate[] {
  const results: PriorityCandidate[] = [];
  // 严格要求独立半角感叹号，前后为空白或边界，避免误伤 Hello! / 加油！
  const re = /(^|\s)(!{1,4})(?=\s|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(input)) !== null) {
    const start = m.index + m[1].length;
    const raw = m[2];
    results.push({
      kind: 'priority',
      start,
      end: start + raw.length,
      raw,
      level: raw.length,
      priority: 90,
    });
  }
  return results;
}

// ─── 3. 周期规则抽取（支持句首/句中/句尾 + 带锚点周期） ───

const CN_NUM_SRC = '(?:\\d+|[一二两三四五六七八九十]+)';
const CN_DAY_SRC = '(?:\\d{1,2}|[一二三]?十[一二三四五六七八九]?|[一二三四五六七八九])';
const CN_MONTH_SRC = '(?:\\d{1,2}|十[一二]?|[一二三四五六七八九])';

export function extractRecurrences(input: string): RecurrenceCandidate[] {
  const results: RecurrenceCandidate[] = [];

  const push = (
    m: RegExpExecArray,
    recType: RecurrenceCandidate['recType'],
    interval: number,
    priority: number,
    anchor?: RecurrenceAnchor,
  ) => {
    if (interval < 1 || interval > 99) return;
    results.push({
      kind: 'recurrence',
      start: m.index,
      end: m.index + m[0].length,
      raw: m[0],
      recType,
      interval,
      anchor,
      priority,
    });
  };

  // 每N周的周X（如：每两周周一、每2周的周五）
  {
    const re = new RegExp(
      `每(${CN_NUM_SRC})\\s*(?:个)?(?:周|星期|礼拜)(?:的)?(?:周|星期|礼拜)([一二三四五六日天七])`,
      'g',
    );
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const interval = parseChineseNumber(m[1]);
      const iso = CN_WEEKDAY_TO_ISO[m[2]];
      if (interval && iso !== undefined) {
        push(m, 'weekly', interval, 88, { kind: 'weekday', weekdayIso: iso });
      }
    }
  }

  // 每周X / 每星期X / 每礼拜X / 每逢周X
  {
    const re = /(?:每(?:周|星期|礼拜)|每逢(?:周|星期|礼拜)?)([一二三四五六日天七])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const iso = CN_WEEKDAY_TO_ISO[m[1]];
      if (iso !== undefined) {
        push(m, 'weekly', 1, 86, { kind: 'weekday', weekdayIso: iso });
      }
    }
  }

  // 每年X月X日/号
  {
    const re = new RegExp(`每年(?:的)?(${CN_MONTH_SRC})月(${CN_DAY_SRC})[号日]`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const month = parseChineseNumber(m[1]);
      const day = parseChineseNumber(m[2]);
      if (month && day && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        push(m, 'yearly', 1, 88, { kind: 'month_and_day', month, day });
      }
    }
  }

  // 每N个月的X号/日 或 每月X号/日
  {
    const re = new RegExp(
      `每(?:(${CN_NUM_SRC})\\s*)?个?月(?:的)?(${CN_DAY_SRC})[号日]`,
      'g',
    );
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const interval = m[1] ? parseChineseNumber(m[1]) : 1;
      const day = parseChineseNumber(m[2]);
      if (interval && day && day >= 1 && day <= 31) {
        push(m, 'monthly', interval, 86, { kind: 'monthday', day });
      }
    }
  }

  // 隔天 / 每隔一天 / 隔周 / 隔月
  {
    const re = /每隔(?:一|1)天|隔天/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) push(m, 'daily', 2, 82);
  }
  {
    const re = /每隔(?:一|1)(?:个)?(?:周|星期|礼拜)|隔周/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) push(m, 'weekly', 2, 82);
  }
  {
    const re = /每隔(?:一|1)个月|隔月/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) push(m, 'monthly', 2, 82);
  }

  // 每N天 / 每N周 / 每N个月 / 每N年
  {
    const re = new RegExp(`每(${CN_NUM_SRC})\\s*天`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const n = parseChineseNumber(m[1]);
      if (n) push(m, 'daily', n, 82);
    }
  }
  {
    const re = new RegExp(`每(${CN_NUM_SRC})\\s*(?:个)?(?:周|星期|礼拜)`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const n = parseChineseNumber(m[1]);
      if (n) push(m, 'weekly', n, 82);
    }
  }
  {
    const re = new RegExp(`每(${CN_NUM_SRC})\\s*个?月`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const n = parseChineseNumber(m[1]);
      if (n) push(m, 'monthly', n, 82);
    }
  }
  {
    const re = new RegExp(`每(${CN_NUM_SRC})\\s*年`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const n = parseChineseNumber(m[1]);
      if (n) push(m, 'yearly', n, 82);
    }
  }

  // 每天 / 每日 / 每周 / 每月 / 每年
  {
    const simple: [RegExp, RecurrenceCandidate['recType']][] = [
      [/每天|每日/g, 'daily'],
      [/每周|每星期|每礼拜/g, 'weekly'],
      [/每个?月/g, 'monthly'],
      [/每年/g, 'yearly'],
    ];
    for (const [re, recType] of simple) {
      let m: RegExpExecArray | null;
      while ((m = re.exec(input)) !== null) {
        push(m, recType, 1, 80);
      }
    }
  }

  // English recurrence
  {
    const re = /\bevery\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thurs?|fri|sat|sun)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const iso = EN_WEEKDAY_TO_ISO[m[1].toLowerCase()];
      if (iso !== undefined) {
        push(m, 'weekly', 1, 86, { kind: 'weekday', weekdayIso: iso });
      }
    }
  }
  {
    const re = /\bevery\s+(\d+)\s+(days?|weeks?|months?|years?)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const n = parseInt(m[1], 10);
      const unit = m[2].toLowerCase();
      const recType = unit.startsWith('day')
        ? 'daily'
        : unit.startsWith('week')
          ? 'weekly'
          : unit.startsWith('month')
            ? 'monthly'
            : 'yearly';
      push(m, recType, n, 82);
    }
  }
  {
    const enSimple: [RegExp, RecurrenceCandidate['recType']][] = [
      [/\b(?:every\s+day|daily)\b/gi, 'daily'],
      [/\b(?:every\s+week|weekly)\b/gi, 'weekly'],
      [/\b(?:every\s+month|monthly)\b/gi, 'monthly'],
      [/\b(?:every\s+year|yearly|annually)\b/gi, 'yearly'],
    ];
    for (const [re, recType] of enSimple) {
      let m: RegExpExecArray | null;
      while ((m = re.exec(input)) !== null) {
        push(m, recType, 1, 80);
      }
    }
  }

  return results;
}

// ─── 4. 显式提醒短语抽取 ───

function minutesToPresetOffset(minutes: number): string | undefined {
  if (minutes === 0) return '0m';
  if (minutes === 5) return '-5m';
  if (minutes === 30) return '-30m';
  if (minutes === 60) return '-1h';
  if (minutes === 1440) return '-1d';
  if (minutes === 10080) return '-1w';
  return undefined;
}

export function extractReminders(input: string): ReminderCandidate[] {
  const results: ReminderCandidate[] = [];

  // 提前半小时提醒 / 提前15分钟提醒 / 提前1小时提醒我 / 提前1天提醒 / 提前1周提醒
  {
    const re = new RegExp(
      `提前\\s*(半|${CN_NUM_SRC})\\s*(?:个)?\\s*(分钟|分|小时|钟头|天|周|星期)\\s*提醒我?`,
      'g',
    );
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const amountRaw = m[1];
      const unit = m[2];
      let mins: number | null = null;
      if (amountRaw === '半') {
        if (unit === '小时' || unit === '钟头') mins = 30;
        else if (unit === '天') mins = 720;
      } else {
        const n = parseChineseNumber(amountRaw);
        if (n !== null && n > 0) {
          if (unit === '分钟' || unit === '分') mins = n;
          else if (unit === '小时' || unit === '钟头') mins = n * 60;
          else if (unit === '天') mins = n * 1440;
          else if (unit === '周' || unit === '星期') mins = n * 10080;
        }
      }
      if (mins !== null) {
        const preset = minutesToPresetOffset(mins);
        results.push({
          kind: 'reminder',
          start: m.index,
          end: m.index + m[0].length,
          raw: m[0],
          presetOffset: preset,
          advanceMinutes: preset ? undefined : mins,
          priority: 85,
        });
      }
    }
  }

  // 到点提醒 / 准时提醒 / 准点提醒 / 按时提醒
  {
    const re = /(?:到点|准时|准点|按时)提醒我?/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      results.push({
        kind: 'reminder',
        start: m.index,
        end: m.index + m[0].length,
        raw: m[0],
        presetOffset: '0m',
        priority: 84,
      });
    }
  }

  // 口语「提醒我」/「提醒」（Refiner 仅在邻近日期/时间/周期时采纳，避免误伤「修提醒弹窗」）
  {
    const re = /提醒我?/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      results.push({
        kind: 'reminder',
        start: m.index,
        end: m.index + m[0].length,
        raw: m[0],
        presetOffset: '0m',
        conversational: true,
        priority: 40,
      });
    }
  }

  return results;
}

// ─── 5. 日期抽取（自然周周一为始，严格校验合法日历日） ───

export function extractDates(input: string, now: Date): DateCandidate[] {
  const results: DateCandidate[] = [];
  const today = startOfLocalDay(now);
  const thisMon = getThisMonday(today);

  const push = (
    start: number,
    end: number,
    date: Date,
    priority: number,
    impliedPeriod?: PeriodKind,
  ) => {
    results.push({
      kind: 'date',
      start,
      end,
      raw: input.slice(start, end),
      date,
      impliedPeriod,
      priority,
    });
  };

  // 5.1 完整公历年-月-日：2026年12月5日 / 2026-12-05 / 2026/12/5
  {
    const re = /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*[号日]?/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const d = makeValidDate(parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10));
      if (d) push(m.index, m.index + m[0].length, d, 88);
    }
  }
  {
    const re = /(?<![\d.])(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?![\d.])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const d = makeValidDate(parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10));
      if (d) push(m.index, m.index + m[0].length, d, 88);
    }
  }

  // 5.2 月日：12月5日 / 12月5号 / 十二月五号
  {
    const re = new RegExp(`(${CN_MONTH_SRC})\\s*月\\s*(${CN_DAY_SRC})\\s*[号日]`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const month = parseChineseNumber(m[1]);
      const day = parseChineseNumber(m[2]);
      if (month && day) {
        const d = nextMonthAndDayDate(today, month, day);
        if (d) push(m.index, m.index + m[0].length, d, 82);
      }
    }
  }

  // 5.3 短数字月日：12/5 或 12-5（排除进度分数如「完成 1/3 项」「占 1/2」）
  {
    const re = /(?<![\dA-Za-z./-])(\d{1,2})([-/])(\d{1,2})(?![\dA-Za-z./-])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const month = parseInt(m[1], 10);
      const sep = m[2];
      const day = parseInt(m[3], 10);
      if (month < 1 || month > 12 || day < 1 || day > 31) continue;
      if (sep === '/') {
        const before = input.slice(Math.max(0, m.index - 4), m.index);
        const after = input.slice(m.index + m[0].length, m.index + m[0].length + 2);
        if (/(?:完成|进度|第|占|约|比例|共|剩)\s*$/.test(before)) continue;
        if (/^\s*[项个人页步份次条倍]/.test(after)) continue;
      }
      const d = nextMonthAndDayDate(today, month, day);
      if (d) push(m.index, m.index + m[0].length, d, 72);
    }
  }

  // 5.4 下个月X号/日、下月初、下月底、月底
  {
    const re = new RegExp(`下(?:个)?月\\s*(${CN_DAY_SRC})\\s*[号日]`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const day = parseChineseNumber(m[1]);
      if (day) {
        const nextMonthStart = startOfMonth(addMonths(today, 1));
        const d = makeValidDate(nextMonthStart.getFullYear(), nextMonthStart.getMonth() + 1, day);
        if (d) push(m.index, m.index + m[0].length, d, 82);
      }
    }
  }
  {
    const re = /下(?:个)?月初/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      push(m.index, m.index + m[0].length, startOfMonth(addMonths(today, 1)), 80);
    }
  }
  {
    const re = /下(?:个)?月底/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      push(m.index, m.index + m[0].length, startOfLocalDay(endOfMonth(addMonths(today, 1))), 80);
    }
  }
  {
    const re = /(?:本|这)(?:个)?月底|月底/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      push(m.index, m.index + m[0].length, startOfLocalDay(endOfMonth(today)), 76);
    }
  }

  // 5.5 相对偏移：N天后 / N周后 / 半个月后 / N个月后 / in N days/weeks
  {
    const re = new RegExp(`(${CN_NUM_SRC})\\s*天(?:之)?后`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const n = parseChineseNumber(m[1]);
      if (n !== null && n > 0 && n <= 3650) {
        push(m.index, m.index + m[0].length, addDays(today, n), 80);
      }
    }
  }
  {
    const re = new RegExp(`(${CN_NUM_SRC})\\s*(?:个)?(?:周|星期|礼拜)(?:之)?后`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const n = parseChineseNumber(m[1]);
      if (n !== null && n > 0 && n <= 520) {
        push(m.index, m.index + m[0].length, addDays(today, n * 7), 80);
      }
    }
  }
  {
    const re = /半(?:个)?月(?:之)?后/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      push(m.index, m.index + m[0].length, addDays(today, 15), 80);
    }
  }
  {
    const re = new RegExp(`(${CN_NUM_SRC})\\s*个月(?:之)?后`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const n = parseChineseNumber(m[1]);
      if (n !== null && n > 0 && n <= 120) {
        push(m.index, m.index + m[0].length, addMonths(today, n), 80);
      }
    }
  }
  {
    const re = /\bin\s+(\d+)\s+(days?|weeks?|months?)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const n = parseInt(m[1], 10);
      const u = m[2].toLowerCase();
      if (n > 0) {
        const d = u.startsWith('day')
          ? addDays(today, n)
          : u.startsWith('week')
            ? addDays(today, n * 7)
            : addMonths(today, n);
        push(m.index, m.index + m[0].length, d, 80);
      }
    }
  }

  // 5.6 自然周周历（ISO 周一为始）：下下周X / 下周X / 本周X / 这周X / 周末 / 裸周X / 下周
  {
    const re = /下下(?:个)?(?:周|星期|礼拜)([一二三四五六日天七])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const iso = CN_WEEKDAY_TO_ISO[m[1]];
      if (iso !== undefined) push(m.index, m.index + m[0].length, addDays(thisMon, 14 + iso), 84);
    }
  }
  {
    const re = /下(?:个)?(?:周|星期|礼拜)([一二三四五六日天七])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const iso = CN_WEEKDAY_TO_ISO[m[1]];
      if (iso !== undefined) push(m.index, m.index + m[0].length, addDays(thisMon, 7 + iso), 82);
    }
  }
  {
    const re = /(?:本|这)(?:个)?(?:周|星期|礼拜)([一二三四五六日天七])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const iso = CN_WEEKDAY_TO_ISO[m[1]];
      if (iso !== undefined) push(m.index, m.index + m[0].length, addDays(thisMon, iso), 82);
    }
  }
  {
    const re = /下下(?:个)?周末/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      push(m.index, m.index + m[0].length, addDays(thisMon, 14 + 5), 82);
    }
  }
  {
    const re = /下(?:个)?周末/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      push(m.index, m.index + m[0].length, addDays(thisMon, 7 + 5), 80);
    }
  }
  {
    const re = /(?:本|这)(?:个)?周末|(?<![上下本这])周末/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const iso = getIsoWeekday(today);
      const target = iso >= 5 ? today : addDays(thisMon, 5);
      push(m.index, m.index + m[0].length, target, 76);
    }
  }
  {
    // 裸「周X / 星期X / 礼拜X」（排除上/下/本/这/每前缀）
    const re = /(?<![上下本这每])(?:周|星期|礼拜)([一二三四五六日天七])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const iso = CN_WEEKDAY_TO_ISO[m[1]];
      if (iso !== undefined) push(m.index, m.index + m[0].length, nextWeekdayDate(today, iso), 74);
    }
  }
  {
    // 裸「下周 / 下星期 / 下礼拜」（非下周X / 下周末 / 下周后）→ 下周一
    const re = /(?<!下)下(?:个)?(?:周|星期|礼拜)(?![一二三四五六日天七末])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      push(m.index, m.index + m[0].length, addDays(thisMon, 7), 70);
    }
  }

  // 5.7 日期 + 时段简写：今早 / 今晨 / 今晚 / 今夜 / 明早 / 明晨 / 明晚
  {
    const shorthands: [RegExp, number, PeriodKind][] = [
      [/今(?:早|晨)/g, 0, '早上'],
      [/今(?:晚|夜)/g, 0, '晚上'],
      [/明(?:早|晨)/g, 1, '早上'],
      [/明(?:晚|夜)/g, 1, '晚上'],
    ];
    for (const [re, dayOffset, period] of shorthands) {
      let m: RegExpExecArray | null;
      while ((m = re.exec(input)) !== null) {
        push(m.index, m.index + m[0].length, addDays(today, dayOffset), 80, period);
      }
    }
  }

  // 5.8 相对日关键词：大后天 / 后天 / 明天 / 明日 / 今天 / 今日
  {
    const relDays: [RegExp, number][] = [
      [/大后天/g, 3],
      [/(?<!大)后天/g, 2],
      [/明天|明日/g, 1],
      [/今天|今日/g, 0],
    ];
    for (const [re, offset] of relDays) {
      let m: RegExpExecArray | null;
      while ((m = re.exec(input)) !== null) {
        push(m.index, m.index + m[0].length, addDays(today, offset), 78);
      }
    }
  }

  // 5.9 裸几号/几日：如 15号交房租（排除 3号楼 / 2号线 / 第15号 / 12月5号）
  {
    const re = /(?<![\d年月份第])(\d{1,2})\s*[号日](?![楼座室层栋单元排线床桌门口窗电])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const day = parseInt(m[1], 10);
      const d = nextMonthDayDate(today, day);
      if (d) push(m.index, m.index + m[0].length, d, 66);
    }
  }

  // 5.10 英文日期表达
  {
    const re = /\bday\s+after\s+tomorrow\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) push(m.index, m.index + m[0].length, addDays(today, 2), 80);
  }
  {
    const re = /\b(today|tomorrow|tmr)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const w = m[1].toLowerCase();
      push(m.index, m.index + m[0].length, w === 'today' ? today : addDays(today, 1), 78);
    }
  }
  {
    const re = /\b(next|this)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thurs?|fri|sat|sun)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const mod = m[1].toLowerCase();
      const iso = EN_WEEKDAY_TO_ISO[m[2].toLowerCase()];
      if (iso !== undefined) {
        const d = mod === 'next' ? addDays(thisMon, 7 + iso) : addDays(thisMon, iso);
        push(m.index, m.index + m[0].length, d, 82);
      }
    }
  }
  {
    const re = /\bnext\s+week\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      push(m.index, m.index + m[0].length, addDays(thisMon, 7), 74);
    }
  }
  {
    const re = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thurs?|fri|sat|sun)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const iso = EN_WEEKDAY_TO_ISO[m[1].toLowerCase()];
      if (iso !== undefined) push(m.index, m.index + m[0].length, nextWeekdayDate(today, iso), 72);
    }
  }

  return results;
}

// ─── 6. 时间与相对时长抽取 ───

const PERIOD_SRC = '(?:凌晨|清晨|早上|早晨|上午|中午|下午|傍晚|晚上|晚间|夜里|夜间|半夜)';
const BARE_PERIOD_SHORT =
  '(?:凌晨|清晨|早上|早晨|上午|中午|下午|傍晚|晚上|晚间|夜里|夜间|半夜|(?<![今明])[早晚])';

export function extractTimes(input: string, now: Date): TimeCandidate[] {
  const results: TimeCandidate[] = [];

  // 6.1 相对时长：半小时后 / 1个半小时后 / 2小时后 / 30分钟后 / in 30 mins
  {
    const re = new RegExp(
      `(?:(${CN_NUM_SRC})\\s*个?半\\s*(?:小时|钟头)|半\\s*个?\\s*(?:小时|钟头)|(${CN_NUM_SRC})\\s*(?:个)?\\s*(?:小时|钟头)(?:\\s*(${CN_NUM_SRC})\\s*分钟?)?)(?:之)?后`,
      'g',
    );
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      let totalMins = 0;
      if (m[1]) {
        const h = parseChineseNumber(m[1]);
        if (h !== null && h >= 0) totalMins = h * 60 + 30;
      } else if (m[2]) {
        const h = parseChineseNumber(m[2]);
        const extraM = m[3] ? parseChineseNumber(m[3]) : 0;
        if (h !== null && h > 0 && extraM !== null && extraM >= 0) {
          totalMins = h * 60 + extraM;
        }
      } else {
        totalMins = 30;
      }
      if (totalMins > 0) {
        results.push({
          kind: 'time',
          start: m.index,
          end: m.index + m[0].length,
          raw: m[0],
          absoluteDateTime: addMinutes(now, totalMins),
          priority: 86,
        });
      }
    }
  }
  {
    const re = new RegExp(`(${CN_NUM_SRC})\\s*分钟(?:之)?后`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const mins = parseChineseNumber(m[1]);
      if (mins !== null && mins > 0 && mins <= 10080) {
        results.push({
          kind: 'time',
          start: m.index,
          end: m.index + m[0].length,
          raw: m[0],
          absoluteDateTime: addMinutes(now, mins),
          priority: 86,
        });
      }
    }
  }
  {
    const re = /\bin\s+(\d+)\s+(hours?|hrs?|minutes?|mins?)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const n = parseInt(m[1], 10);
      const u = m[2].toLowerCase();
      if (n > 0) {
        const mins = u.startsWith('h') ? n * 60 : n;
        results.push({
          kind: 'time',
          start: m.index,
          end: m.index + m[0].length,
          raw: m[0],
          absoluteDateTime: addMinutes(now, mins),
          priority: 86,
        });
      }
    }
  }

  // 6.2 冒号时刻：[时段] HH:MM / HH：MM（支持 03:00、下午 3:30、15：30）
  {
    const re = new RegExp(
      `(?:(${BARE_PERIOD_SHORT})\\s*)?(?<![\\d:])(\\d{1,2})\\s*[:：]\\s*(\\d{2})(?![:\\d])`,
      'g',
    );
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const period = m[1] ? normalizePeriod(m[1]) : undefined;
      const rawHourStr = m[2];
      const rawHour = parseInt(rawHourStr, 10);
      const minute = parseInt(m[3], 10);
      const hasLeadingZero = rawHourStr.length === 2 && rawHourStr.startsWith('0');
      if (rawHour <= 24 && minute <= 59) {
        results.push({
          kind: 'time',
          start: m.index,
          end: m.index + m[0].length,
          raw: m[0],
          rawHour,
          minute,
          explicitPeriod: period,
          hasLeadingZero,
          priority: 84,
        });
      }
    }
  }

  // 6.3 中文点/时表达：[时段] (数字|中文数字) 点|时 [半|一刻|三刻|整|数字分|中文分]
  {
    const re = new RegExp(
      `(?:(${BARE_PERIOD_SHORT})\\s*)?(?:(\\d{1,2})|([零〇一二两三四五六七八九十]{1,3}))\\s*([点时])\\s*(?:(半|三刻|一刻|整)|(\\d{2})(?![\\d号楼座室层栋线元块个天周月年次份项件张本套把条只台名位])|(\\d{1,2})分|([零〇一二三四五六七八九]?十[一二三四五六七八九]?|[零〇][一二三四五六七八九])分?|([一二三四五六七八九])分)?`,
      'g',
    );
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const periodRaw = m[1];
      const digitHourStr = m[2];
      const cnHourStr = m[3];
      const unitChar = m[4]; // 点 | 时
      const specialMin = m[5]; // 半 | 三刻 | 一刻 | 整
      const twoDigitMin = m[6];
      const digitMinWithFen = m[7];
      const cnMinLong = m[8];
      const cnMinShortWithFen = m[9];

      const hasMinutePart = Boolean(
        specialMin || twoDigitMin || digitMinWithFen || cnMinLong || cnMinShortWithFen,
      );

      // 防止「一时兴起」「平时」误伤：中文数字 + 裸「时」不带时段词和分钟时忽略
      if (cnHourStr && unitChar === '时' && !periodRaw && !hasMinutePart) {
        continue;
      }

      // 防止「1.5点」「100点」这类前接数字/小数点的误伤
      if (digitHourStr && m.index > 0 && /[\d.]/.test(input[m.index - 1]) && !periodRaw) {
        continue;
      }

      const rawHour = digitHourStr
        ? parseInt(digitHourStr, 10)
        : cnHourStr
          ? parseChineseNumber(cnHourStr)
          : null;
      if (rawHour === null || rawHour < 0 || rawHour > 24) continue;

      // 防止中文常用词误伤：裸「一点」（买一点水果/有一点问题/早点）、「两点意见」
      if (cnHourStr === '一' && !periodRaw && !hasMinutePart) {
        // 仅允许紧跟在日期词后面（如「明天一点开会」），由后面前缀检查决定
        const prevSlice = input.slice(Math.max(0, m.index - 4), m.index).trimEnd();
        const afterDateWord = /(?:今天|明天|后天|大后天|今早|今晚|明早|明晚|[周礼拜期][一二三四五六日天七]|[号日])$/.test(
          prevSlice,
        );
        if (!afterDateWord) continue;
      }
      if (cnHourStr === '两' && !periodRaw && !hasMinutePart) {
        const before = input.slice(Math.max(0, m.index - 3), m.index);
        const after = input.slice(m.index + m[0].length, m.index + m[0].length + 2);
        if (/[这那有第]/.test(before) || /^(?:意见|建议|问题|原因|要求|想法|区别|说明|注意)/.test(after)) {
          continue;
        }
      }

      let minute = 0;
      if (specialMin === '半') minute = 30;
      else if (specialMin === '一刻') minute = 15;
      else if (specialMin === '三刻') minute = 45;
      else if (specialMin === '整') minute = 0;
      else if (twoDigitMin) minute = parseInt(twoDigitMin, 10);
      else if (digitMinWithFen) minute = parseInt(digitMinWithFen, 10);
      else if (cnMinLong) {
        const parsedMin = parseChineseNumber(cnMinLong);
        if (parsedMin === null) continue;
        minute = parsedMin;
      } else if (cnMinShortWithFen) {
        const parsedMin = parseChineseNumber(cnMinShortWithFen);
        if (parsedMin === null) continue;
        minute = parsedMin;
      }

      if (minute < 0 || minute > 59) continue;

      const period = periodRaw ? normalizePeriod(periodRaw) : undefined;
      const hasLeadingZero = Boolean(
        digitHourStr && digitHourStr.length === 2 && digitHourStr.startsWith('0'),
      );

      // 若是「3点」后面紧跟非数字字符且未命中分钟，不把尾随空白吃进 raw
      const rawMatched = m[0].trimEnd();
      const end = m.index + rawMatched.length;

      results.push({
        kind: 'time',
        start: m.index,
        end,
        raw: rawMatched,
        rawHour,
        minute,
        explicitPeriod: period,
        hasLeadingZero,
        priority: period ? 83 : 78,
      });
    }
  }

  // 6.4 英文 AM/PM：3pm / 9:30am / 12 pm
  {
    const re = /(?<![\dA-Za-z])(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      const h = parseInt(m[1], 10);
      const min = m[2] ? parseInt(m[2], 10) : 0;
      const ampm = m[3].toLowerCase();
      if (h < 1 || h > 12 || min > 59) continue;
      const hour24 = ampm === 'am' ? (h === 12 ? 0 : h) : (h === 12 ? 12 : h + 12);
      results.push({
        kind: 'time',
        start: m.index,
        end: m.index + m[0].length,
        raw: m[0],
        rawHour: hour24,
        minute: min,
        hasLeadingZero: true,
        priority: 82,
      });
    }
  }

  // 6.5 纯时段词（上午/下午/中午/早上/晚上/傍晚，无小时数）——仅在 Refiner 确认紧跟日期或周期时采纳
  {
    const re = new RegExp(`${PERIOD_SRC}(?!茶|班|休|餐|饭|觉|自习)`, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      results.push({
        kind: 'time',
        start: m.index,
        end: m.index + m[0].length,
        raw: m[0],
        explicitPeriod: normalizePeriod(m[0]),
        isPeriodOnly: true,
        priority: 50,
      });
    }
  }

  return results;
}

export function describeRecurrenceSpan(c: RecurrenceCandidate): string {
  if (c.anchor?.kind === 'weekday' && c.anchor.weekdayIso !== undefined) {
    const dayName = ISO_WEEKDAY_CN[c.anchor.weekdayIso];
    return c.interval > 1 ? `每${c.interval}周${dayName}` : `每${dayName}`;
  }
  if (c.anchor?.kind === 'monthday' && c.anchor.day !== undefined) {
    return c.interval > 1 ? `每${c.interval}个月${c.anchor.day}日` : `每月${c.anchor.day}日`;
  }
  if (c.anchor?.kind === 'month_and_day' && c.anchor.month && c.anchor.day) {
    return `每年${c.anchor.month}月${c.anchor.day}日`;
  }
  return formatRecurrenceLabel(c.recType, c.interval);
}

export function spanKey(kind: NlpEntityKind, raw: string): string {
  return `${kind}:${raw.trim()}`;
}

export function formatReminderLabel(offset: string): string {
  const map: Record<string, string> = {
    '0m': '到期时提醒',
    '-5m': '提前5分钟提醒',
    '-30m': '提前30分钟提醒',
    '-1h': '提前1小时提醒',
    '-1d': '提前1天提醒',
    '-1w': '提前1周提醒',
  };
  if (map[offset]) return map[offset];
  if (offset.startsWith('custom:')) {
    return `提醒 ${formatDateShortLabel(offset.slice(7))}`;
  }
  return offset;
}

export function formatLocalDate(d: Date): string {
  return format(d, 'yyyy-MM-dd');
}
