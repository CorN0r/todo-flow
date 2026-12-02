export interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  scale: number;
}

export interface Position {
  x: number;
  y: number;
}

export type DockEdge = 'left' | 'right' | 'top' | 'bottom' | null;
export type ExpandOrigin = 'top left' | 'top right' | 'bottom left' | 'bottom right';

/**
 * 将窗口位置限制在屏幕工作区内，保持 margin 边距。
 * WidgetPage 与 PomodoroWidgetPage 共用。
 */
export function clampPosition(
  pos: Position,
  winW: number,
  winH: number,
  bounds: Bounds,
  margin = 8,
): Position {
  const { left, top, right, bottom } = bounds;
  let x = pos.x;
  let y = pos.y;
  if (x + winW > right) x = right - winW - margin;
  if (y + winH > bottom) y = bottom - winH - margin;
  if (x < left) x = left + margin;
  if (y < top) y = top + margin;
  return { x, y };
}

/**
 * 当窗口距某条屏幕边小于 threshold 时吸附到该边，随后用 clampPosition 保证不越界。
 */
export function snapPosition(
  pos: Position,
  winW: number,
  winH: number,
  bounds: Bounds,
  threshold = 30,
  margin = 8,
): Position {
  const { left, top, right, bottom } = bounds;
  let x = pos.x;
  let y = pos.y;
  const distL = Math.abs(x - left);
  const distR = Math.abs(right - (x + winW));
  const distT = Math.abs(y - top);
  const distB = Math.abs(bottom - (y + winH));
  const minD = Math.min(distL, distR, distT, distB);
  if (minD < threshold) {
    if (minD === distL) x = left + margin;
    else if (minD === distR) x = right - winW - margin;
    else if (minD === distT) y = top + margin;
    else if (minD === distB) y = bottom - winH - margin;
  }
  return clampPosition({ x, y }, winW, winH, bounds, margin);
}

/**
 * 判定窗口是否贴靠在某条屏幕边缘（距边 <= threshold）。
 */
export function detectDockEdge(
  pos: Position,
  winW: number,
  winH: number,
  bounds: Bounds,
  threshold = 32,
): DockEdge {
  const distL = Math.abs(pos.x - bounds.left);
  const distR = Math.abs(bounds.right - (pos.x + winW));
  const distT = Math.abs(pos.y - bounds.top);
  const distB = Math.abs(bounds.bottom - (pos.y + winH));
  const minD = Math.min(distL, distR, distT, distB);
  if (minD > threshold) return null;
  if (minD === distL) return 'left';
  if (minD === distR) return 'right';
  if (minD === distT) return 'top';
  return 'bottom';
}

/**
 * 单步原子计算展开面板的坐标与缩放锚点（origin）：
 * - 收起态位于屏幕右半区 → 右缘对齐向左展开；左半区 → 左缘对齐向右展开
 * - 收起态位于屏幕下半区 → 底缘对齐向上展开；上半区 → 顶缘对齐向下展开
 * 彻底消除先移位再 300ms 二次跳动的割裂感。
 */
export function computeExpandedPosition(
  anchorPos: Position,
  anchorW: number,
  anchorH: number,
  expandedW: number,
  expandedH: number,
  bounds: Bounds,
  margin = 8,
): { pos: Position; origin: ExpandOrigin } {
  const midX = (bounds.left + bounds.right) / 2;
  const midY = (bounds.top + bounds.bottom) / 2;
  const cx = anchorPos.x + anchorW / 2;
  const cy = anchorPos.y + anchorH / 2;

  const rightHalf = cx >= midX;
  const bottomHalf = cy >= midY;

  const rawX = rightHalf ? anchorPos.x + anchorW - expandedW : anchorPos.x;
  const rawY = bottomHalf ? anchorPos.y + anchorH - expandedH : anchorPos.y;
  const pos = clampPosition({ x: rawX, y: rawY }, expandedW, expandedH, bounds, margin);
  const origin: ExpandOrigin = `${bottomHalf ? 'bottom' : 'top'} ${rightHalf ? 'right' : 'left'}`;
  return { pos, origin };
}

/**
 * 悬浮球 ↔ 番茄动态胶囊变形坐标：按所在左右半屏同侧边缘对齐并垂直居中。
 */
export function computePillPosition(
  anchorPos: Position,
  anchorW: number,
  anchorH: number,
  targetW: number,
  targetH: number,
  bounds: Bounds,
  margin = 8,
): { pos: Position; dockSide: 'left' | 'right' } {
  const midX = (bounds.left + bounds.right) / 2;
  const cx = anchorPos.x + anchorW / 2;
  const cy = anchorPos.y + anchorH / 2;
  const rightHalf = cx >= midX;

  const rawX = rightHalf ? anchorPos.x + anchorW - targetW : anchorPos.x;
  const rawY = Math.round(cy - targetH / 2);
  const pos = clampPosition({ x: rawX, y: rawY }, targetW, targetH, bounds, margin);
  return { pos, dockSide: rightHalf ? 'right' : 'left' };
}

/**
 * 侧边抽屉收起态拉手坐标：严丝合缝贴紧左缘或右缘，纵轴保持在屏幕安全范围内。
 */
export function computeDrawerHandlePosition(
  centerY: number,
  handleW: number,
  handleH: number,
  side: 'left' | 'right',
  bounds: Bounds,
  verticalMargin = 16,
): Position {
  const x = side === 'right' ? bounds.right - handleW : bounds.left;
  const minY = bounds.top + verticalMargin;
  const maxY = Math.max(minY, bounds.bottom - handleH - verticalMargin);
  const rawY = Math.round(centerY - handleH / 2);
  const y = Math.min(maxY, Math.max(minY, rawY));
  return { x, y };
}

/**
 * 侧边抽屉展开态坐标：与拉手同侧无缝贴边，纵轴以拉手中心对齐并限制在屏内。
 */
export function computeDrawerExpandedPosition(
  handlePos: Position,
  handleH: number,
  expandedW: number,
  expandedH: number,
  side: 'left' | 'right',
  bounds: Bounds,
  margin = 8,
): Position {
  const x = side === 'right' ? bounds.right - expandedW : bounds.left;
  const cy = handlePos.y + handleH / 2;
  const minY = bounds.top + margin;
  const maxY = Math.max(minY, bounds.bottom - expandedH - margin);
  const rawY = Math.round(cy - expandedH / 2);
  const y = Math.min(maxY, Math.max(minY, rawY));
  return { x, y };
}
