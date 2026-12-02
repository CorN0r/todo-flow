import type { TagWithCount } from '../types/tag';

/** 拍平嵌套标签树（保留父子遍历顺序） */
export function flattenTags(tags: TagWithCount[] | undefined): TagWithCount[] {
  if (!tags || tags.length === 0) return [];
  const out: TagWithCount[] = [];
  const walk = (list: TagWithCount[]) => {
    for (const tag of list) {
      out.push(tag);
      if (tag.children && tag.children.length > 0) {
        walk(tag.children);
      }
    }
  };
  walk(tags);
  return out;
}

/** 构造 id -> TagWithCount 的拍平映射，确保子标签在日历/回顾/看板中不丢颜色与名称 */
export function buildTagMap(tags: TagWithCount[] | undefined): Map<string, TagWithCount> {
  return new Map(flattenTags(tags).map((t) => [t.id, t]));
}
