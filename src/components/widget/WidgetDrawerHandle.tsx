import { useEffect, useRef, useState } from 'react';
import type { DrawerHandleStyle, DrawerSide, WidgetVisualTokens } from '../../lib/bubble';
import type { DrawerTickState } from '../../lib/widgetTasks';
import type { WidgetPomodoroSnapshot } from './types';

interface WidgetDrawerHandleProps {
  style: DrawerHandleStyle;
  side: DrawerSide;
  hoverOpen: boolean;
  suppressHoverUntil?: number;
  visual: WidgetVisualTokens;
  count: number;
  overdueCount: number;
  ticks: DrawerTickState[];
  isLoading: boolean;
  summaryText: string;
  pomodoro: WidgetPomodoroSnapshot | null;
  onExpand: (options?: { byHover?: boolean }) => void;
  onDragStart: () => void;
  onContextMenu: (x: number, y: number) => void;
}

/**
 * 侧边弹出抽屉条的收起态贴边拉手：
 * - `ear`（默认 B+F 融合）：反向贝塞尔有机连弧索引签 + 顶部状态微点 + 数字 + 今日进度微刻度；
 * - `ribbon`（文艺彩蛋 A）：燕尾切口织物丝带书签 + 虚线暗纹缝线。
 * 左右屏边自动水平镜像，支持沿屏边上下或跨屏拖拽换边、悬停 280ms 滑出或单击直接展开。
 */
export function WidgetDrawerHandle({
  style,
  side,
  hoverOpen,
  suppressHoverUntil = 0,
  visual,
  count,
  overdueCount,
  ticks,
  isLoading,
  summaryText,
  pomodoro,
  onExpand,
  onDragStart,
  onContextMenu,
}: WidgetDrawerHandleProps) {
  const [hovered, setHovered] = useState(false);
  const dwellTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragCooldownUntilRef = useRef(0);
  const pointerDownRef = useRef(false);

  const hasActivePomo = Boolean(pomodoro && pomodoro.sessionStartTime);
  const isLeft = side === 'left';

  useEffect(() => {
    return () => {
      if (dwellTimer.current) clearTimeout(dwellTimer.current);
    };
  }, []);

  const clearDwell = () => {
    if (dwellTimer.current) {
      clearTimeout(dwellTimer.current);
      dwellTimer.current = null;
    }
  };

  const handleMouseEnter = () => {
    setHovered(true);
    const now = Date.now();
    if (
      !hoverOpen ||
      pointerDownRef.current ||
      now < suppressHoverUntil ||
      now < dragCooldownUntilRef.current
    ) {
      return;
    }
    clearDwell();
    // 280ms 防误触停留：足够用户点住拉手直接拖动调位，又保持悬停滑出轻快顺手
    dwellTimer.current = setTimeout(() => {
      if (!pointerDownRef.current && Date.now() >= dragCooldownUntilRef.current) {
        onExpand({ byHover: true });
      }
    }, 280);
  };

  const handleMouseLeave = () => {
    setHovered(false);
    clearDwell();
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    // 任意按键按下（含右键唤出菜单）都必须立即取消悬停滑出定时器，避免菜单背后抽屉弹开
    clearDwell();
    if (e.button !== 0) return;
    pointerDownRef.current = true;
    const sx = e.clientX;
    const sy = e.clientY;
    let dragged = false;
    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('blur', onBlur);
      pointerDownRef.current = false;
    };
    const onMove = (ev: MouseEvent) => {
      if (!dragged && (Math.abs(ev.clientX - sx) > 3 || Math.abs(ev.clientY - sy) > 3)) {
        dragged = true;
        // Windows 原生 startDragging() 会吞掉 mouseup：进入拖动瞬间即释放监听并复位 pointerDownRef，
        // 避免拖完抽屉柄后 pointerDownRef 卡死导致悬停展开永久失效；同时设 450ms 冷却防拖动刚结束误弹
        dragCooldownUntilRef.current = Date.now() + 450;
        clearDwell();
        cleanup();
        onDragStart();
      }
    };
    const onUp = () => {
      const wasDragged = dragged;
      cleanup();
      if (!wasDragged) onExpand({ byHover: false });
    };
    const onBlur = () => {
      cleanup();
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('blur', onBlur);
  };

  const label = isLoading
    ? '…'
    : hasActivePomo && pomodoro && hovered
      ? `${pomodoro.minutes}m`
      : String(count);

  if (style === 'ribbon') {
    const w = hovered ? 54 : 36;
    const h = 32;
    const pathD = isLeft
      ? `M 0 0 L ${w - 10} 0 L ${w} 8 L ${w - 6} 16 L ${w} 24 L ${w - 10} ${h} L 0 ${h} Z`
      : `M 10 0 L ${w} 0 L ${w} ${h} L 10 ${h} L 0 24 L 6 16 L 0 8 Z`;
    const stitchTop = isLeft ? `M 2 4.5 L ${w - 11} 4.5` : `M 11 4.5 L ${w - 2} 4.5`;
    const stitchBot = isLeft ? `M 2 ${h - 4.5} L ${w - 11} ${h - 4.5}` : `M 11 ${h - 4.5} L ${w - 2} ${h - 4.5}`;

    return (
      <div
        className={`h-full w-full flex items-center ${isLeft ? 'justify-start' : 'justify-end'} select-none`}
      >
        <button
          type="button"
          data-testid="widget-drawer-ribbon"
          data-side={side}
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          onMouseDown={handleMouseDown}
          onContextMenu={(e) => {
            e.preventDefault();
            clearDwell();
            onContextMenu(e.clientX, e.clientY);
          }}
          title={`${summaryText}（可按住上下或跨屏拖动换边）`}
          className={`relative flex items-center ${isLeft ? 'justify-start pl-2.5' : 'justify-end pr-2.5'} cursor-pointer pointer-events-auto border-0 bg-transparent p-0 transition-[width] duration-200 ease-out outline-none`}
          style={{
            width: w,
            height: h,
            filter: isLeft
              ? 'drop-shadow(2px 2px 5px rgba(0, 0, 0, 0.16))'
              : 'drop-shadow(-2px 2px 5px rgba(0, 0, 0, 0.16))',
          }}
        >
          <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="absolute inset-0 pointer-events-none">
            <path d={pathD} fill={visual.ribbonFill} />
            <path
              d={`${stitchTop} ${stitchBot}`}
              stroke={visual.ribbonStitch}
              strokeWidth="0.9"
              strokeDasharray="2.5 2.5"
              fill="none"
            />
          </svg>
          <span className="relative z-10 flex items-center gap-1 text-white font-semibold tabular-nums text-[11.5px] leading-none">
            {hasActivePomo ? (
              <span className="w-1.5 h-1.5 rounded-full widget-pomo-breathe bg-[#7CE6A8]" />
            ) : overdueCount > 0 ? (
              <span className="w-1.5 h-1.5 rounded-full bg-[#FCA5A5]" />
            ) : null}
            <span>{label}</span>
          </span>
        </button>
      </div>
    );
  }

  // 默认 `ear`：B+F 融合——有机连弧索引签 + 顶部状态微点 + 数字 + 极细今日进度游标刻度
  const w = hovered ? 28 : 22;
  const h = 106;
  const earPath = isLeft
    ? `M 0 0 C 0 14, ${w} 18, ${w} 32 L ${w} ${h - 32} C ${w} ${h - 18}, 0 ${h - 14}, 0 ${h} Z`
    : `M ${w} 0 C ${w} 14, 0 18, 0 32 L 0 ${h - 32} C 0 ${h - 18}, ${w} ${h - 14}, ${w} ${h} Z`;

  const displayTicks = ticks.slice(0, 5);

  return (
    <div
      className={`h-full w-full flex items-center ${isLeft ? 'justify-start' : 'justify-end'} select-none`}
    >
      <button
        type="button"
        data-testid="widget-drawer-ear"
        data-side={side}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onMouseDown={handleMouseDown}
        onContextMenu={(e) => {
          e.preventDefault();
          clearDwell();
          onContextMenu(e.clientX, e.clientY);
        }}
        title={`${summaryText}（可按住上下或跨屏拖动换边）`}
        className="relative flex flex-col items-center justify-center cursor-pointer pointer-events-auto border-0 bg-transparent p-0 transition-[width] duration-200 ease-out outline-none"
        style={{
          width: w,
          height: h,
          filter: isLeft
            ? 'drop-shadow(2px 2px 5px rgba(0, 0, 0, 0.16))'
            : 'drop-shadow(-2px 2px 5px rgba(0, 0, 0, 0.16))',
        }}
      >
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="absolute inset-0 pointer-events-none">
          <path d={earPath} fill={visual.solidFill} stroke={visual.stroke} strokeWidth="1" />
        </svg>

        <div
          className={`relative z-10 flex flex-col items-center gap-1.5 ${isLeft ? 'pr-0.5' : 'pl-0.5'}`}
          style={{ color: visual.textColor }}
        >
          {hasActivePomo ? (
            <span
              data-testid="drawer-pomo-dot"
              className="w-1.5 h-1.5 rounded-full widget-pomo-breathe"
              style={{ backgroundColor: 'var(--signal-success)' }}
            />
          ) : overdueCount > 0 ? (
            <span
              data-testid="drawer-overdue-dot"
              className="w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: 'var(--signal-danger)' }}
            />
          ) : (
            <span className="w-1.5 h-1.5 rounded-full opacity-35" style={{ backgroundColor: visual.textColor }} />
          )}

          <span className="text-[11px] font-bold tabular-nums leading-none">{label}</span>

          {displayTicks.length > 0 && (
            <div className="flex flex-col items-center gap-[3px] mt-0.5" aria-hidden="true">
              {displayTicks.map((tick, idx) => (
                <span
                  key={idx}
                  className="block rounded-full"
                  style={{
                    width: tick === 'overdue' ? 10 : tick === 'done' ? 9 : 6,
                    height: 1.75,
                    backgroundColor:
                      tick === 'overdue'
                        ? 'var(--signal-danger)'
                        : tick === 'done'
                          ? visual.accentColor
                          : visual.textColor,
                    opacity: tick === 'pending' ? 0.32 : 0.95,
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </button>
    </div>
  );
}
