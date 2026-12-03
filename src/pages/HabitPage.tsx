import { useState } from 'react';
import { Check, Plus, Pencil, Trash2, Flame, Target, TrendingUp } from 'lucide-react';
import { useHabits, useCreateHabit, useUpdateHabit, useDeleteHabit, useToggleHabitLog } from '../hooks/useHabits';
import { LoadingSkeleton } from '../components/shared/LoadingSkeleton';
import { EmptyState } from '../components/shared/EmptyState';
import { PageChrome, PageScrollViewport, PageStateWrapper } from '../components/layout/PageShell';
import { useScrollShadow } from '../hooks/useScrollState';
import { cn } from '../lib/cn';
import { todayISO } from '../lib/date';

const FREQ_LABELS: Record<string, string> = {
  daily: '每天',
  weekly: '每周',
  monthly: '每月',
};

// 低饱和矿物色板（兼顾浅色与深色/玻璃背景可读性）
const COLORS = ['#567094', '#B83B3B', '#9A7228', '#2F7D57', '#46688A', '#8F4D6B', '#6A588C', '#2E7A75'];

export function HabitPage() {
  const { data: habits, isLoading } = useHabits();
  const createHabit = useCreateHabit();
  const updateHabit = useUpdateHabit();
  const deleteHabit = useDeleteHabit();
  const toggleLog = useToggleHabitLog();
  const today = todayISO();

  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(COLORS[0]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const { scrollRef, scrolled, onScroll } = useScrollShadow();

  const handleCreate = () => {
    if (!newName.trim()) return;
    createHabit.mutate({ name: newName.trim(), color: newColor });
    setNewName('');
    setIsCreating(false);
  };

  const handleToggle = (habitId: string) => {
    toggleLog.mutate({ habitId, date: today });
  };

  if (isLoading) return <PageStateWrapper><LoadingSkeleton count={5} /></PageStateWrapper>;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageChrome scrolled={scrolled} maxWidthClass="max-w-[820px]" className="pb-4">
        <div className="flex items-end justify-between">
          <div>
            <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--ink-primary)]">习惯追踪</h1>
            <p className="text-[12.5px] text-[var(--ink-tertiary)] mt-1">坚持打卡，养成好习惯</p>
          </div>
          <button
            onClick={() => { setIsCreating(true); setNewColor(COLORS[0]); }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] text-[12.5px] font-medium hover:bg-[var(--action-primary-hover)] transition-colors pressable"
          >
            <Plus size={14} />新建习惯
          </button>
        </div>

        {isCreating && (
          <div className="mt-4 p-4 rounded-xl bg-[var(--surface-elevated)] border border-[var(--line-subtle)] shadow-[var(--card-shadow)]">
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleCreate();
                if (e.key === 'Escape') setIsCreating(false);
              }}
              placeholder="习惯名称，如：早起、阅读..."
              className="w-full text-[14px] px-3 py-2 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-recessed)] text-[var(--ink-primary)] outline-none focus:border-[var(--line-strong)] mb-3.5 placeholder:text-[var(--ink-muted)] transition-colors"
            />
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    onClick={() => setNewColor(c)}
                    aria-label={`选择颜色 ${c}`}
                    className={cn(
                      'w-5 h-5 rounded-full transition-transform',
                      newColor === c && 'ring-2 ring-offset-2 ring-offset-[var(--surface-elevated)] ring-[var(--ink-primary)] scale-110',
                    )}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setIsCreating(false)}
                  className="px-3 py-1.5 rounded-lg text-[12.5px] text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] transition-colors"
                >
                  取消
                </button>
                <button
                  onClick={handleCreate}
                  disabled={!newName.trim()}
                  className="px-3.5 py-1.5 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-40 text-[12.5px] font-medium transition-colors pressable"
                >
                  保存
                </button>
              </div>
            </div>
          </div>
        )}
      </PageChrome>

      <PageScrollViewport
        scrollRef={scrollRef}
        onScroll={onScroll}
        maxWidthClass="max-w-[820px]"
        className="pt-2 pb-10"
      >

      {!habits?.length && !isCreating ? (
        <EmptyState
          icon={<Target size={36} />}
          title="还没有习惯"
          description="点击「新建习惯」开始追踪你的日常习惯"
        />
      ) : (
        <div className="divide-y divide-[var(--line-hairline)] border-t border-b border-[var(--line-hairline)]">
          {habits?.map((habit) => {
            const filledCells = Math.min(habit.current_streak, 21);
            return (
              <div
                key={habit.id}
                className="py-4 px-2 -mx-2 rounded-xl hover:bg-[var(--surface-hover)] transition-colors group"
              >
                <div className="flex items-center gap-4">
                  <button
                    onClick={() => handleToggle(habit.id)}
                    aria-label={habit.is_done_today ? `取消今日打卡 ${habit.name}` : `今日打卡 ${habit.name}`}
                    className={cn(
                      'w-7 h-7 rounded-full flex items-center justify-center border-[1.75px] transition-colors shrink-0 pressable',
                      habit.is_done_today
                        ? 'border-transparent text-white'
                        : 'border-[var(--line-strong)] hover:border-[var(--ink-primary)]',
                    )}
                    style={habit.is_done_today ? { backgroundColor: habit.color } : undefined}
                  >
                    {habit.is_done_today && <Check size={14} strokeWidth={2.75} />}
                  </button>

                  <div className="flex-1 min-w-0">
                    {editingId === habit.id ? (
                      <input
                        autoFocus
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            if (editName.trim()) updateHabit.mutate({ id: habit.id, name: editName.trim() });
                            setEditingId(null);
                          }
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        onBlur={() => setEditingId(null)}
                        className="text-[14px] font-medium px-2 py-0.5 rounded-md border border-[var(--line-strong)] bg-[var(--surface-elevated)] text-[var(--ink-primary)] outline-none w-full max-w-xs"
                      />
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="text-[14.5px] font-medium text-[var(--ink-primary)]">{habit.name}</span>
                        <span className="text-[11px] text-[var(--ink-tertiary)]">
                          {FREQ_LABELS[habit.frequency] || habit.frequency}
                        </span>
                      </div>
                    )}

                    <div className="flex items-center gap-4 mt-1.5">
                      <div className="flex items-center gap-1 text-[12px] text-[var(--ink-secondary)]">
                        <Flame size={12} className={habit.current_streak > 0 ? 'text-[var(--signal-warning)]' : 'text-[var(--ink-muted)]'} />
                        <span className="font-semibold tabular-nums text-[var(--ink-primary)]">{habit.current_streak}</span>
                        <span className="text-[var(--ink-tertiary)]">天连续</span>
                        {habit.best_streak > 0 && (
                          <span className="text-[var(--ink-tertiary)] tabular-nums">· 最佳 {habit.best_streak}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 text-[12px] text-[var(--ink-tertiary)]">
                        <TrendingUp size={12} />
                        <span className="tabular-nums">{Math.round(habit.completion_rate)}%</span>
                      </div>
                    </div>

                    {/* 21日极简微格脉冲条 */}
                    <div className="flex items-center gap-1 mt-2.5 max-w-[260px]">
                      {Array.from({ length: 21 }).map((_, i) => {
                        const active = i < filledCells;
                        return (
                          <div
                            key={i}
                            className="h-1 flex-1 rounded-full transition-opacity"
                            style={
                              active
                                ? { backgroundColor: habit.color, opacity: 0.45 + (i / 21) * 0.5 }
                                : { backgroundColor: 'var(--line-hairline)' }
                            }
                          />
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                    <button
                      onClick={() => { setEditingId(habit.id); setEditName(habit.name); }}
                      aria-label="编辑习惯"
                      className="p-1.5 rounded-lg text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-active)] transition-colors"
                    >
                      <Pencil size={13} />
                    </button>
                    <button
                      onClick={() => { if (confirm(`确定删除"${habit.name}"？`)) deleteHabit.mutate(habit.id); }}
                      aria-label="删除习惯"
                      className="p-1.5 rounded-lg text-[var(--ink-tertiary)] hover:text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      </PageScrollViewport>
    </div>
  );
}
