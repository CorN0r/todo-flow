import type { TextRange } from './types';

const PAIRED_QUOTE_PATTERNS: RegExp[] = [
  /《[^《》]+》/g,
  /「[^「」]+」/g,
  /『[^『』]+』/g,
  /“[^“”]+”/g,
  /"[^"\n]+"/g,
  /(?<![A-Za-z])'[^'\n]+'(?![A-Za-z])/g,
];

const TECHNICAL_PATTERNS: RegExp[] = [
  /https?:\/\/\S+/gi,
  /\bwww\.\S+/gi,
  // 编程语言如 C# / F# / C++
  /(?<![A-Za-z0-9])[A-Za-z]+#(?![A-Za-z0-9_])/g,
  // 版本号如 v1.2 / v2.10.3
  /\bv\d+\.\d+(?:\.\d+)?\b/gi,
];

/**
 * 扫描原文中受保护的区间（书名号、引号、URL、C#/版本号），
 * 防止自然语言实体抽取误伤专有名词、链接或标题正文。
 */
export function findProtectedRanges(input: string): TextRange[] {
  const ranges: TextRange[] = [];

  for (const re of [...PAIRED_QUOTE_PATTERNS, ...TECHNICAL_PATTERNS]) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(input)) !== null) {
      ranges.push({ start: m.index, end: m.index + m[0].length });
    }
  }

  return ranges;
}

export function overlapsAny(start: number, end: number, ranges: readonly TextRange[]): boolean {
  for (const r of ranges) {
    if (start < r.end && end > r.start) return true;
  }
  return false;
}
