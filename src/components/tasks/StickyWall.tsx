import { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import type { Task } from '../../types/task';
import { useUIStore } from '../../stores/uiStore';
import { StickyNote } from './StickyNote';
import { ExpandedNote } from './ExpandedNote';

interface StickyWallProps {
  tasks: Task[];
}

function hashId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = ((h << 5) - h + id.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export interface StickyNoteColorScheme {
  bg: string;
  border: string;
  darkBg: string;
  darkBorder: string;
  accent?: string;
  darkAccent?: string;
  divider?: string;
  darkDivider?: string;
  glassBg?: string;
  glassBorder?: string;
  tape?: string;
  darkTape?: string;
  topGlow?: string;
  darkTopGlow?: string;
}

/* Light/Lumina: Morandi Washi Paper (equal-luminance L≈91%, 6 distinct hues)
   Dark/Warm: Velvet Jewel Cards (rich L≈22% jewel tones, light ink)
   Glass: Stained Frosted Glass (translucent jewel gradient + blur) */
const NOTE_COLORS: StickyNoteColorScheme[] = [
  {
    // 奶油鹅黄 / 琥珀金
    bg: '#FBF3D9',
    border: '#E6D49E',
    divider: 'rgba(180, 146, 56, 0.22)',
    darkBg: '#3E3219',
    darkBorder: 'rgba(232, 190, 88, 0.40)',
    darkDivider: 'rgba(232, 190, 88, 0.22)',
    glassBg: 'linear-gradient(155deg, rgba(236, 192, 82, 0.26) 0%, rgba(180, 136, 38, 0.13) 100%)',
    glassBorder: 'rgba(242, 204, 104, 0.38)',
    accent: '#D4A537',
    darkAccent: '#E5B84B',
    tape: 'linear-gradient(90deg, rgba(224, 178, 66, 0.54) 0%, rgba(242, 206, 108, 0.66) 50%, rgba(218, 170, 58, 0.52) 100%)',
    darkTape: 'linear-gradient(90deg, rgba(235, 190, 76, 0.62) 0%, rgba(250, 216, 120, 0.74) 50%, rgba(226, 180, 68, 0.60) 100%)',
    topGlow: 'linear-gradient(180deg, rgba(212, 165, 55, 0.09) 0%, rgba(212, 165, 55, 0) 48px)',
    darkTopGlow: 'linear-gradient(180deg, rgba(229, 184, 75, 0.11) 0%, rgba(229, 184, 75, 0) 52px)',
  },
  {
    // 樱花蜜桃 / 覆盆子
    bg: '#FAE8E6',
    border: '#E8C0C2',
    divider: 'rgba(188, 96, 102, 0.20)',
    darkBg: '#45222A',
    darkBorder: 'rgba(235, 126, 142, 0.40)',
    darkDivider: 'rgba(235, 126, 142, 0.22)',
    glassBg: 'linear-gradient(155deg, rgba(236, 118, 136, 0.26) 0%, rgba(176, 68, 88, 0.13) 100%)',
    glassBorder: 'rgba(242, 134, 150, 0.38)',
    accent: '#CC6B70',
    darkAccent: '#E27A84',
    tape: 'linear-gradient(90deg, rgba(214, 114, 122, 0.52) 0%, rgba(234, 144, 152, 0.64) 50%, rgba(208, 108, 116, 0.50) 100%)',
    darkTape: 'linear-gradient(90deg, rgba(234, 120, 136, 0.62) 0%, rgba(248, 150, 166, 0.74) 50%, rgba(226, 112, 128, 0.60) 100%)',
    topGlow: 'linear-gradient(180deg, rgba(204, 107, 112, 0.08) 0%, rgba(204, 107, 112, 0) 48px)',
    darkTopGlow: 'linear-gradient(180deg, rgba(226, 122, 132, 0.11) 0%, rgba(226, 122, 132, 0) 52px)',
  },
  {
    // 雾海晴蓝 / 海雾蓝
    bg: '#E6F0FA',
    border: '#BDD4EB',
    divider: 'rgba(77, 130, 184, 0.20)',
    darkBg: '#1D334A',
    darkBorder: 'rgba(116, 178, 242, 0.40)',
    darkDivider: 'rgba(116, 178, 242, 0.22)',
    glassBg: 'linear-gradient(155deg, rgba(96, 168, 244, 0.26) 0%, rgba(48, 108, 184, 0.13) 100%)',
    glassBorder: 'rgba(124, 186, 248, 0.38)',
    accent: '#4D82B8',
    darkAccent: '#6CA8E6',
    tape: 'linear-gradient(90deg, rgba(90, 146, 206, 0.52) 0%, rgba(124, 174, 228, 0.64) 50%, rgba(84, 140, 200, 0.50) 100%)',
    darkTape: 'linear-gradient(90deg, rgba(104, 170, 240, 0.62) 0%, rgba(146, 200, 252, 0.74) 50%, rgba(96, 162, 234, 0.60) 100%)',
    topGlow: 'linear-gradient(180deg, rgba(77, 130, 184, 0.08) 0%, rgba(77, 130, 184, 0) 48px)',
    darkTopGlow: 'linear-gradient(180deg, rgba(108, 168, 230, 0.11) 0%, rgba(108, 168, 230, 0) 52px)',
  },
  {
    // 鼠尾草绿 / 森林绿
    bg: '#E6F4EC',
    border: '#B9DAC6',
    divider: 'rgba(68, 142, 104, 0.20)',
    darkBg: '#1B382B',
    darkBorder: 'rgba(104, 204, 156, 0.40)',
    darkDivider: 'rgba(104, 204, 156, 0.22)',
    glassBg: 'linear-gradient(155deg, rgba(84, 198, 144, 0.24) 0%, rgba(40, 132, 92, 0.12) 100%)',
    glassBorder: 'rgba(108, 210, 162, 0.38)',
    accent: '#448E68',
    darkAccent: '#5EC293',
    tape: 'linear-gradient(90deg, rgba(76, 158, 116, 0.52) 0%, rgba(108, 186, 146, 0.64) 50%, rgba(70, 152, 110, 0.50) 100%)',
    darkTape: 'linear-gradient(90deg, rgba(90, 196, 148, 0.62) 0%, rgba(128, 222, 178, 0.74) 50%, rgba(82, 188, 140, 0.60) 100%)',
    topGlow: 'linear-gradient(180deg, rgba(68, 142, 104, 0.08) 0%, rgba(68, 142, 104, 0) 48px)',
    darkTopGlow: 'linear-gradient(180deg, rgba(94, 194, 147, 0.11) 0%, rgba(94, 194, 147, 0) 52px)',
  },
  {
    // 暖杏陶橘 / 焦糖橘
    bg: '#FCECDD',
    border: '#E8C7A8',
    divider: 'rgba(198, 120, 62, 0.20)',
    darkBg: '#462B1B',
    darkBorder: 'rgba(238, 154, 94, 0.40)',
    darkDivider: 'rgba(238, 154, 94, 0.22)',
    glassBg: 'linear-gradient(155deg, rgba(240, 148, 84, 0.26) 0%, rgba(182, 96, 42, 0.13) 100%)',
    glassBorder: 'rgba(244, 162, 102, 0.38)',
    accent: '#D27D3E',
    darkAccent: '#E59454',
    tape: 'linear-gradient(90deg, rgba(216, 132, 70, 0.52) 0%, rgba(236, 160, 104, 0.64) 50%, rgba(210, 126, 64, 0.50) 100%)',
    darkTape: 'linear-gradient(90deg, rgba(236, 148, 84, 0.62) 0%, rgba(250, 178, 122, 0.74) 50%, rgba(228, 140, 76, 0.60) 100%)',
    topGlow: 'linear-gradient(180deg, rgba(210, 125, 62, 0.08) 0%, rgba(210, 125, 62, 0) 48px)',
    darkTopGlow: 'linear-gradient(180deg, rgba(229, 148, 84, 0.11) 0%, rgba(229, 148, 84, 0) 52px)',
  },
  {
    // 烟雨丁香 / 暮光紫
    bg: '#EFEAF9',
    border: '#CFC3EB',
    divider: 'rgba(126, 104, 184, 0.20)',
    darkBg: '#31254A',
    darkBorder: 'rgba(172, 148, 242, 0.40)',
    darkDivider: 'rgba(172, 148, 242, 0.22)',
    glassBg: 'linear-gradient(155deg, rgba(162, 134, 244, 0.26) 0%, rgba(102, 78, 184, 0.13) 100%)',
    glassBorder: 'rgba(178, 156, 248, 0.38)',
    accent: '#7E68B8',
    darkAccent: '#A68EEB',
    tape: 'linear-gradient(90deg, rgba(138, 116, 198, 0.52) 0%, rgba(168, 148, 224, 0.64) 50%, rgba(130, 108, 192, 0.50) 100%)',
    darkTape: 'linear-gradient(90deg, rgba(164, 138, 240, 0.62) 0%, rgba(196, 174, 252, 0.74) 50%, rgba(156, 130, 234, 0.60) 100%)',
    topGlow: 'linear-gradient(180deg, rgba(126, 104, 184, 0.08) 0%, rgba(126, 104, 184, 0) 48px)',
    darkTopGlow: 'linear-gradient(180deg, rgba(166, 142, 235, 0.11) 0%, rgba(166, 142, 235, 0) 52px)',
  },
];

const TAPE_TILTS = [-1.8, 1.5, -1.1, 1.7, -1.4, 1.0];

export function StickyWall({ tasks }: StickyWallProps) {
  const theme = useUIStore((s) => s.theme);
  const isDark = theme === 'dark' || theme === 'glass' || theme === 'warm' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(null);

  const noteData = tasks.map((task) => {
    const h = hashId(task.id);
    const colorIdx = h % NOTE_COLORS.length;
    const rotation = TAPE_TILTS[(h >> 3) % TAPE_TILTS.length];
    return { task, colorIdx, rotation };
  });

  const expandedData = expandedTaskId ? noteData.find((n) => n.task.id === expandedTaskId) : null;

  return (
    <div className="pb-6 pt-2">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-3.5 gap-y-4">
        {noteData.map(({ task, colorIdx, rotation }) => (
          <StickyNote key={task.id}
            task={task}
            colors={NOTE_COLORS[colorIdx]}
            rotation={rotation}
            isExpanded={expandedTaskId === task.id}
            onExpand={() => setExpandedTaskId(task.id)}
          />
        ))}
      </div>

      <AnimatePresence>
        {expandedData && (
          <ExpandedNote
            task={expandedData.task}
            colors={NOTE_COLORS[expandedData.colorIdx]}
            colorIdx={expandedData.colorIdx}
            rotation={expandedData.rotation}
            isDark={isDark}
            onClose={() => setExpandedTaskId(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
