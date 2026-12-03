const DIGIT_MAP: Record<string, number> = {
  '零': 0,
  '〇': 0,
  '一': 1,
  '二': 2,
  '两': 2,
  '三': 3,
  '四': 4,
  '五': 5,
  '六': 6,
  '七': 7,
  '八': 8,
  '九': 9,
  '十': 10,
};

/**
 * 解析 0..99 的阿拉伯数字或常见中文数字（如 "3"、"十二"、"二十五"、"两"、"三十"）。
 * 非法序列（如 "二三"、"十十"、"零零"）返回 null。
 */
export function parseChineseNumber(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) {
    const n = parseInt(s, 10);
    return Number.isNaN(n) ? null : n;
  }

  if (s === '十') return 10;

  if (s.includes('十')) {
    const parts = s.split('十');
    if (parts.length !== 2) return null;
    const [tensStr, onesStr] = parts;

    let tens = 1;
    if (tensStr.length > 0) {
      if (tensStr.length !== 1) return null;
      const d = DIGIT_MAP[tensStr];
      if (d === undefined || d === 0 || d === 10) return null;
      tens = d;
    }

    let ones = 0;
    if (onesStr.length > 0) {
      if (onesStr.length !== 1) return null;
      const d = DIGIT_MAP[onesStr];
      if (d === undefined || d === 10) return null;
      ones = d;
    }

    return tens * 10 + ones;
  }

  if (s.length === 1 && DIGIT_MAP[s] !== undefined) {
    return DIGIT_MAP[s];
  }

  // 口语分钟如 "零五" / "〇五"
  if (s.length === 2 && (s[0] === '零' || s[0] === '〇')) {
    const d = DIGIT_MAP[s[1]];
    if (d !== undefined && d < 10) return d;
  }

  return null;
}

/** 星期汉字 -> ISO 序号（周一=0 .. 周六=5, 周日=6） */
export const CN_WEEKDAY_TO_ISO: Record<string, number> = {
  '一': 0,
  '二': 1,
  '三': 2,
  '四': 3,
  '五': 4,
  '六': 5,
  '日': 6,
  '天': 6,
  '七': 6,
};

/** 英文星期 -> ISO 序号（Monday=0 .. Sunday=6） */
export const EN_WEEKDAY_TO_ISO: Record<string, number> = {
  mon: 0,
  monday: 0,
  tue: 1,
  tues: 1,
  tuesday: 1,
  wed: 2,
  wednesday: 2,
  thu: 3,
  thur: 3,
  thurs: 3,
  thursday: 3,
  fri: 4,
  friday: 4,
  sat: 5,
  saturday: 5,
  sun: 6,
  sunday: 6,
};

export const ISO_WEEKDAY_CN = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'] as const;

export function getIsoWeekday(date: Date): number {
  return (date.getDay() + 6) % 7;
}
