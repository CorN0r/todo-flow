export type NlpEntityKind =
  | 'date'
  | 'time'
  | 'datetime'
  | 'recurrence'
  | 'reminder'
  | 'priority'
  | 'tag';

export interface NlpSpan {
  /** 稳定抑制键（如 "date:下周六"），文本前部增删时仍保持可抑制 */
  key: string;
  kind: NlpEntityKind;
  /** 原文 UTF-16 起始下标 */
  start: number;
  /** 原文 UTF-16 结束下标 */
  end: number;
  /** 原文切片（保证 input.slice(start, end) === raw） */
  raw: string;
  /** 面向 UI 展示的简明语义标签 */
  label: string;
}

export interface TagCandidate {
  id: string;
  name: string;
}

export interface ParseTaskOptions {
  /** 基准当前时间（默认 new Date()），测试可注入固定时间 */
  now?: Date;
  /** 页面上下文日期 YYYY-MM-DD（仅写时间无日期且上下文非今天时，附着到该日） */
  baseDate?: string;
  /** 已有标签列表，用于判定纯数字 #123 是否命中真实标签及多标签 ID 匹配 */
  existingTags?: TagCandidate[];
  /** 用户手动点击还原为纯文本的 span key 集合 */
  suppressedKeys?: ReadonlySet<string>;
}

/** 兼容旧版及新版完整解析结果 */
export interface ParsedTitle {
  title: string;
  dueDate: string | null;
  /** 向后兼容旧字段：等同 reminderOffset */
  reminder: string | null;
  /** 提醒偏移（'0m' | '-5m' | '-30m' | '-1h' | '-1d' | '-1w' | 'custom:YYYY-MM-DD HH:MM'） */
  reminderOffset: string | null;
  /** 提醒是否由精确时刻自动推导（true），还是由用户显式写「提醒」触发（false） */
  reminderAuto: boolean;
  priority: number | null;
  recurrence: string | null;
  /** 向后兼容旧字段：首个标签名 */
  tagName: string | null;
  /** 全部显式 #标签 名（去重、按出现顺序） */
  tagNames: string[];
  /** 是否显式写出了日期 */
  hasExplicitDate: boolean;
  /** 是否显式写出了时刻（含相对时长与时段简写） */
  hasExplicitTime: boolean;
  /** 按 start 升序、互不重叠的命中区间列表 */
  spans: NlpSpan[];
}

export interface TextRange {
  start: number;
  end: number;
}
