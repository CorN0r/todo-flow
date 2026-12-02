import { RotateCcw, Globe, Navigation, CheckSquare, Layout } from 'lucide-react';
import { toast } from 'sonner';
import { useShortcutStore } from '../../stores/shortcutStore';
import { getShortcutDefsSorted } from '../../types/shortcuts';
import { KeyCapture } from './KeyCapture';

const CATEGORY_ICONS: Record<string, React.ReactNode> = {
  global: <Globe size={14} />,
  navigation: <Navigation size={14} />,
  task: <CheckSquare size={14} />,
  view: <Layout size={14} />,
};

const CATEGORY_LABELS: Record<string, string> = {
  global: '全局快捷键',
  navigation: '页面导航',
  task: '任务操作',
  view: '视图',
};

export function ShortcutEditor() {
  const shortcutMap = useShortcutStore((s) => s.shortcutMap);
  const conflicts = useShortcutStore((s) => s.conflicts);
  const isLoaded = useShortcutStore((s) => s.isLoaded);
  const updateShortcut = useShortcutStore((s) => s.updateShortcut);
  const resetToDefaults = useShortcutStore((s) => s.resetToDefaults);

  const defs = getShortcutDefsSorted();

  // 按分类分组
  const groups = new Map<string, typeof defs>();
  for (const def of defs) {
    if (!groups.has(def.category)) groups.set(def.category, []);
    groups.get(def.category)!.push(def);
  }

  // 检查某个快捷键 ID 是否在冲突列表中
  const conflictIds = new Set<string>();
  const conflictMessages: Record<string, string> = {};
  for (const c of conflicts) {
    for (const id of c.ids) {
      conflictIds.add(id);
    }
    const labels = c.ids
      .map((id) => defs.find((d) => d.id === id)?.label || id)
      .join('、');
    for (const id of c.ids) {
      conflictMessages[id] = `与「${labels}」冲突`;
    }
  }

  const handleUpdate = async (id: string, keys: string) => {
    const result = await updateShortcut(id, keys);
    if (!result.success && result.error !== '快捷键冲突') {
      toast.error(result.error || '保存失败');
    }
  };

  const handleReset = async () => {
    await resetToDefaults();
    toast.success('快捷键已恢复为默认设置');
  };

  if (!isLoaded) {
    return (
      <div className="text-[13px] text-[var(--ink-tertiary)] py-4">加载中...</div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 冲突警告 */}
      {conflicts.length > 0 && (
        <div className="rounded-xl border border-[var(--signal-danger)]/30 bg-[var(--signal-danger-soft)] p-3.5">
          <p className="text-[13px] font-medium text-[var(--signal-danger)] mb-1.5">快捷键冲突</p>
          <ul className="text-[12px] text-[var(--signal-danger)] space-y-0.5">
            {conflicts.map((c, i) => (
              <li key={i}>
                {c.keys}: {c.ids.map((id) => defs.find((d) => d.id === id)?.label || id).join(' 与 ')}
              </li>
            ))}
          </ul>
        </div>
      )}

      {Array.from(groups.entries()).map(([category, items]) => (
        <div key={category}>
          <h4 className="flex items-center gap-1.5 section-label mb-2.5">
            {CATEGORY_ICONS[category]}
            {CATEGORY_LABELS[category] || category}
          </h4>
          <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-elevated)] overflow-hidden divide-y divide-[var(--line-hairline)]">
            {items.map((def) => {
              const config = shortcutMap[def.id];
              const keys = config?.keys || '';
              const isConflict = conflictIds.has(def.id);

              return (
                <div
                  key={def.id}
                  className={`flex items-center justify-between px-4 py-2.5 ${
                    isConflict ? 'bg-[var(--signal-danger-soft)]' : ''
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[13px] text-[var(--ink-primary)]">{def.label}</span>
                    {isConflict && (
                      <span className="text-[11px] text-[var(--signal-danger)] truncate">
                        {conflictMessages[def.id]}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <KeyCapture
                      currentKeys={keys}
                      onSave={(newKeys) => handleUpdate(def.id, newKeys)}
                      conflict={isConflict ? conflictMessages[def.id] : undefined}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {/* 重置按钮 */}
      <div className="flex justify-end">
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] rounded-lg hover:bg-[var(--surface-hover)] transition-colors"
        >
          <RotateCcw size={12} />
          恢复默认快捷键
        </button>
      </div>
    </div>
  );
}
