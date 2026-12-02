import { NavLink, useLocation } from 'react-router-dom';
import {
  Sun, Plus, PanelLeftClose, PanelLeft,
  Settings, Pencil, Trash2,
  CalendarRange, BarChart3, Target, ListTodo, CalendarDays,
  ChevronDown, ChevronRight,
} from 'lucide-react';
import { cn } from '../../lib/cn';
import { useTags, useCreateTag, useUpdateTag, useDeleteTag, useReorderTags } from '../../hooks/useTags';
import { useUpdateTask } from '../../hooks/useTasks';
import { getTask } from '../../lib/db';
import { isPlannedRange } from '../../lib/dateRanges';
import type { TagWithCount } from '../../types/tag';

import { useUIStore } from '../../stores/uiStore';
import { WorkspaceSwitcher } from '../workspace/WorkspaceSwitcher';
import { Portal } from '../shared/Portal';
import { useState, useEffect, useRef, useLayoutEffect } from 'react';
import { DndContext, closestCenter, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

/* ─── Quiet Instrument Navigation Styles ─── */

const NAV_STYLE = 'flex items-center gap-2.5 px-2.5 rounded-lg text-[13.5px] whitespace-nowrap transition-colors duration-150';
const ACTIVE_NAV = 'bg-[rgba(17,19,24,0.06)] sidebar-selected font-medium';
const INACTIVE_NAV = 'text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)]';
const TAG_STYLE = 'flex items-center gap-2.5 px-2.5 rounded-lg text-[13px] whitespace-nowrap transition-colors duration-150';
const INACTIVE_TAG = 'text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)]';

/* ─── Sortable tag item ─── */

function SortableTagItem({ tag, onEdit, onDelete, onAddChild }: {
  tag: { id: string; name: string; color: string; incomplete_count: number };
  onEdit: () => void;
  onDelete: () => void;
  onAddChild?: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: tag.id });
  const updateTask = useUpdateTask();
  const [dragOver, setDragOver] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; rawX: number; rawY: number } | null>(null);
  const ctxMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = (e: MouseEvent) => {
      if (ctxMenuRef.current && !ctxMenuRef.current.contains(e.target as Node)) setCtxMenu(null);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [ctxMenu]);

  useLayoutEffect(() => {
    if (!ctxMenu || !ctxMenuRef.current) return;
    const menu = ctxMenuRef.current;
    const rect = menu.getBoundingClientRect();
    const padding = 8;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    let { x, y } = ctxMenu;

    if (x + rect.width + padding > viewportW) x = viewportW - rect.width - padding;
    if (x - padding < 0) x = padding;
    if (y + rect.height + padding > viewportH) y = viewportH - rect.height - padding;
    if (y - padding < 0) y = padding;

    if (x !== ctxMenu.x || y !== ctxMenu.y) {
      setCtxMenu(prev => prev ? { ...prev, x, y } : null);
    }
  }, [ctxMenu?.x, ctxMenu?.y]);

  return (
    <>
      <div
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        style={{ transform: CSS.Transform.toString(transform), transition }}
        className={cn('relative group/tag cursor-grab active:cursor-grabbing', isDragging && 'opacity-50 z-50', dragOver && 'ring-1 ring-[var(--line-strong)] bg-[var(--surface-active)] rounded-lg')}
        onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={async (e) => { e.preventDefault(); setDragOver(false); const taskId = e.dataTransfer.getData('text/plain'); if (!taskId) return; try { const detail = await getTask(taskId); const current = detail.task.tag_ids || []; const next = current.includes(tag.id) ? current.filter((id) => id !== tag.id) : [...current, tag.id]; updateTask.mutate({ id: taskId, tag_ids: next }); } catch (err) { console.error('[Sidebar] drop tag failed:', err); } }}
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setCtxMenu({ x: e.clientX, y: e.clientY, rawX: e.clientX, rawY: e.clientY }); }}
      >
        <NavLink to={`/tag/${tag.id}`}
          className={({ isActive }) => cn(
            TAG_STYLE, 'h-[30px]',
            isActive ? ACTIVE_NAV : INACTIVE_TAG,
          )}
        >
          <span className="w-4 h-4 shrink-0 flex items-center justify-center">
            <span className="w-[7px] h-[7px] rounded-full opacity-85" style={{ backgroundColor: tag.color }} />
          </span>
          <span className="flex-1 truncate">{tag.name}</span>
          {tag.incomplete_count > 0 && (
            <span className="text-[11px] tabular-nums text-[var(--ink-tertiary)]">{tag.incomplete_count}</span>
          )}
        </NavLink>
      </div>
      {ctxMenu && (
        <Portal>
          <div className="fixed inset-0 z-[190]" onClick={() => setCtxMenu(null)} aria-hidden="true" />
          <div
            ref={ctxMenuRef}
            className="fixed z-[200] popover-surface border rounded-xl py-1 min-w-[140px]"
            style={{ left: ctxMenu.x, top: ctxMenu.y }}
          >
            <button onClick={(e) => { e.stopPropagation(); setCtxMenu(null); onEdit(); }}
              className="w-full text-left flex items-center gap-2 px-3 py-1.5 text-[13px] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors">
              <Pencil size={13} className="text-[var(--ink-tertiary)]" /> 重命名
            </button>
            {onAddChild && (
              <button onClick={(e) => { e.stopPropagation(); setCtxMenu(null); onAddChild(); }}
                className="w-full text-left flex items-center gap-2 px-3 py-1.5 text-[13px] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors">
                <Plus size={13} className="text-[var(--ink-tertiary)]" /> 添加子标签
              </button>
            )}
            <div className="my-1 border-t border-[var(--line-hairline)]" />
            <button onClick={(e) => { e.stopPropagation(); setCtxMenu(null); onDelete(); }}
              className="w-full text-left flex items-center gap-2 px-3 py-1.5 text-[13px] text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors">
              <Trash2 size={13} /> 删除
            </button>
          </div>
        </Portal>
      )}
    </>
  );
}

/* ─── Recursive tag tree item ─── */

function TagTreeItem({ tag, depth, editingTagId, editName, setEditName, setEditingTagId, creatingChildUnder, setCreatingChildUnder, newChildName, setNewChildName, handleCreateChild, updateTag, deleteTag }: {
  tag: TagWithCount;
  depth: number;
  editingTagId: string | null;
  editName: string;
  setEditName: (v: string) => void;
  setEditingTagId: (v: string | null) => void;
  creatingChildUnder: string | null;
  setCreatingChildUnder: (v: string | null) => void;
  newChildName: string;
  setNewChildName: (v: string) => void;
  handleCreateChild: (parentId: string) => void;
  updateTag: ReturnType<typeof useUpdateTag>;
  deleteTag: ReturnType<typeof useDeleteTag>;
}) {
  const [expanded, setExpanded] = useState(true);
  const hasChildren = tag.children && tag.children.length > 0;

  return (
    <div>
      <div className="relative group/tag" style={{ paddingLeft: depth * 12 }}>
        {editingTagId === tag.id ? (
          <div className="flex items-center gap-2.5 px-2.5 h-[30px]">
            <span className="w-4 h-4 shrink-0 flex items-center justify-center">
              <span className="w-[7px] h-[7px] rounded-full opacity-85" style={{ backgroundColor: tag.color }} />
            </span>
            <input autoFocus value={editName} onChange={(e) => setEditName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { if (editName.trim()) updateTag.mutate({ id: tag.id, name: editName.trim() }); setEditingTagId(null); } if (e.key === 'Escape') setEditingTagId(null); }}
              onBlur={() => setEditingTagId(null)}
              className="flex-1 text-[13px] px-1.5 py-0.5 rounded-md border border-[var(--line-strong)] bg-[var(--surface-elevated)] text-[var(--ink-primary)] outline-none" />
          </div>
        ) : (
          <div className="flex items-center">
            {hasChildren && (
              <button onClick={() => setExpanded(!expanded)} className="p-0.5 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] transition-colors">
                {expanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
              </button>
            )}
            <div className="flex-1 min-w-0">
              <SortableTagItem
                tag={tag}
                onEdit={() => { setEditingTagId(tag.id); setEditName(tag.name); }}
                onDelete={() => { if (confirm(`确定删除"${tag.name}"？`)) deleteTag.mutate(tag.id); }}
                onAddChild={depth === 0 ? () => { setCreatingChildUnder(tag.id); setNewChildName(''); setExpanded(true); } : undefined}
              />
            </div>
          </div>
        )}
      </div>
      {creatingChildUnder === tag.id && (
        <div style={{ paddingLeft: (depth + 1) * 12 }} className="flex items-center gap-2.5 px-2.5 h-[30px] mt-[2px]">
          <span className="w-4 h-4 shrink-0 flex items-center justify-center">
            <span className="w-[7px] h-[7px] rounded-full opacity-85" style={{ backgroundColor: tag.color }} />
          </span>
          <input
            autoFocus
            value={newChildName}
            onChange={(e) => setNewChildName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleCreateChild(tag.id);
              if (e.key === 'Escape') setCreatingChildUnder(null);
            }}
            onBlur={() => { if (!newChildName.trim()) setCreatingChildUnder(null); }}
            placeholder="子标签名称..."
            className="flex-1 text-[13px] px-1.5 py-0.5 rounded-md border border-[var(--line-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-primary)] outline-none focus:border-[var(--line-strong)] placeholder:text-[var(--ink-tertiary)]"
          />
        </div>
      )}
      {hasChildren && expanded && tag.children.map((child) => (
        <TagTreeItem
          key={child.id}
          tag={child}
          depth={depth + 1}
          editingTagId={editingTagId}
          editName={editName}
          setEditName={setEditName}
          setEditingTagId={setEditingTagId}
          creatingChildUnder={creatingChildUnder}
          setCreatingChildUnder={setCreatingChildUnder}
          newChildName={newChildName}
          setNewChildName={setNewChildName}
          handleCreateChild={handleCreateChild}
          updateTag={updateTag}
          deleteTag={deleteTag}
        />
      ))}
    </div>
  );
}

/* ─── Sidebar ─── */

export function Sidebar() {
  const { data: tags } = useTags();
  const createTag = useCreateTag();
  const updateTag = useUpdateTag();
  const deleteTag = useDeleteTag();
  const reorderTags = useReorderTags();
  const { sidebarOpen, toggleSidebar, theme } = useUIStore();
  const lastPlannedRange = useUIStore((s) => s.lastPlannedRange);
  const location = useLocation();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  const handleTagsDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const rootTags = tags ?? [];
    const oldIndex = rootTags.findIndex((t) => t.id === active.id);
    const newIndex = rootTags.findIndex((t) => t.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const reordered = arrayMove(rootTags, oldIndex, newIndex);
    reorderTags.mutate(reordered.map((t, i) => ({ id: t.id, sort_order: i })));
  };
  const isGlass = theme === 'glass';
  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [creatingChildUnder, setCreatingChildUnder] = useState<string | null>(null);
  const [newChildName, setNewChildName] = useState('');
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [tagsExpanded, setTagsExpanded] = useState(true);

  const handleCreateTag = () => { if (newName.trim()) { createTag.mutate({ name: newName.trim() }); setNewName(''); setIsCreating(false); } };
  const handleCreateChild = (parentId: string) => {
    if (newChildName.trim()) {
      createTag.mutate({ name: newChildName.trim(), parent_tag_id: parentId });
      setNewChildName('');
      setCreatingChildUnder(null);
    }
  };
  const secHeaderCls = 'sidebar-section-label';

  const currentFilter = location.pathname.startsWith('/date/') ? location.pathname.slice('/date/'.length) : '';
  const plannedTo = isPlannedRange(currentFilter) ? location.pathname : `/date/${lastPlannedRange}`;
  const isDashboardFamily = location.pathname === '/dashboard' || location.pathname.startsWith('/review');

  const sidebarSurface = isGlass
    ? 'glass-panel border-r border-[var(--line-hairline)]'
    : 'bg-[#EFF2F6] dark:bg-[#0E1116] border-r border-[var(--line-hairline)]';

  if (!sidebarOpen) {
    const collapsedBtnCls = ({ isActive }: { isActive?: boolean } = {}) => cn(
      'p-2 rounded-lg transition-colors duration-150',
      isActive
        ? 'bg-[rgba(17,19,24,0.06)] sidebar-selected'
        : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
    );
    return (
      <aside className={`flex flex-col h-full transition-[width] duration-200 shrink-0 w-14 items-center ${sidebarSurface}`} role="navigation">
        <button onClick={toggleSidebar} className="mt-3 p-1.5 rounded-lg text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors pressable" aria-label="展开侧边栏">
          <PanelLeft size={16} strokeWidth={1.75} />
        </button>
        <WorkspaceSwitcher collapsed />
        <nav className="flex-1 flex flex-col gap-1 mt-2" aria-label="主导航">
          <NavLink to="/date/all" className={collapsedBtnCls} aria-label="全部任务"><ListTodo size={16} strokeWidth={1.75} /></NavLink>
          <NavLink to="/myday" className={collapsedBtnCls} aria-label="我的一天"><Sun size={16} strokeWidth={1.75} /></NavLink>
          <NavLink to={plannedTo} className={collapsedBtnCls} aria-label="计划"><CalendarRange size={16} strokeWidth={1.75} /></NavLink>
          <NavLink to="/calendar" className={collapsedBtnCls} aria-label="日历"><CalendarDays size={16} strokeWidth={1.75} /></NavLink>
          <NavLink to="/habits" className={collapsedBtnCls} aria-label="习惯追踪"><Target size={16} strokeWidth={1.75} /></NavLink>
        </nav>
        <div className="flex flex-col items-center gap-1 pt-2 pb-3 border-t border-[var(--line-hairline)] w-8">
          <NavLink to="/dashboard" className={({ isActive }) => collapsedBtnCls({ isActive: isActive || isDashboardFamily })} aria-label="数据面板"><BarChart3 size={16} strokeWidth={1.75} /></NavLink>
          <NavLink to="/settings" className={collapsedBtnCls} aria-label="设置"><Settings size={16} strokeWidth={1.75} /></NavLink>
        </div>
      </aside>
    );
  }

  const footerLink = 'flex items-center gap-2.5 px-2.5 h-[32px] rounded-lg text-[13px] whitespace-nowrap transition-colors duration-150';
  const footerLinkActive = 'bg-[rgba(17,19,24,0.06)] sidebar-selected font-medium';
  const footerLinkInactive = 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]';

  return (
    <aside className={`flex flex-col h-full transition-[width] duration-200 shrink-0 w-[236px] overflow-hidden ${sidebarSurface}`} role="navigation">
      <div className="flex flex-col h-full w-[236px] shrink-0">
        {/* 顶行: 折叠按钮 + 工作区切换器 */}
        <div className="h-11 shrink-0 flex items-center gap-1 px-2.5 pt-1">
          <button onClick={toggleSidebar} className="shrink-0 p-1.5 rounded-lg text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors pressable" aria-label="Collapse sidebar">
            <PanelLeftClose size={16} strokeWidth={1.75} />
          </button>
          <WorkspaceSwitcher collapsed={false} fallback={<span className="text-[14.5px] font-semibold tracking-[-0.02em] truncate text-[var(--ink-primary)] px-1">TodoFlow</span>} />
        </div>

        {/* 目的地 */}
        <nav className="flex flex-col gap-0.5 px-2.5 pt-2 pb-3" aria-label="主导航">
          <NavLink to="/date/all" className={({ isActive }) => cn(NAV_STYLE, 'h-[33px]', isActive ? ACTIVE_NAV : INACTIVE_NAV)}>
            <ListTodo size={15} strokeWidth={1.75} className="shrink-0" /><span className="flex-1 truncate">全部任务</span>
          </NavLink>
          <NavLink to="/myday" className={({ isActive }) => cn(NAV_STYLE, 'h-[33px]', isActive ? ACTIVE_NAV : INACTIVE_NAV)}>
            <Sun size={15} strokeWidth={1.75} className="shrink-0" /><span className="flex-1 truncate">我的一天</span>
          </NavLink>
          <NavLink to={plannedTo} end className={({ isActive }) => cn(NAV_STYLE, 'h-[33px]', isActive ? ACTIVE_NAV : INACTIVE_NAV)}>
            <CalendarRange size={15} strokeWidth={1.75} className="shrink-0" /><span className="flex-1 truncate">计划</span>
          </NavLink>
          <NavLink to="/calendar" className={({ isActive }) => cn(NAV_STYLE, 'h-[33px]', isActive ? ACTIVE_NAV : INACTIVE_NAV)}>
            <CalendarDays size={15} strokeWidth={1.75} className="shrink-0" /><span className="flex-1 truncate">日历</span>
          </NavLink>
          <NavLink to="/habits" className={({ isActive }) => cn(NAV_STYLE, 'h-[33px]', isActive ? ACTIVE_NAV : INACTIVE_NAV)}>
            <Target size={15} strokeWidth={1.75} className="shrink-0" /><span className="flex-1 truncate">习惯追踪</span>
          </NavLink>
        </nav>

        {/* 标签 */}
        <div className="px-3.5 pt-3 pb-1.5 flex items-center justify-between shrink-0 border-t border-[var(--line-hairline)] mx-2.5">
          <button onClick={() => setTagsExpanded(!tagsExpanded)} aria-expanded={tagsExpanded}
            className={cn('flex items-center gap-1 whitespace-nowrap hover:text-[var(--ink-primary)] transition-colors -ml-1', secHeaderCls)}>
            {tagsExpanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
            标签
          </button>
          <button onClick={() => { setTagsExpanded(true); setIsCreating(true); }} className="p-1 -mr-1 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors" aria-label="新建标签">
            <Plus size={13} strokeWidth={1.75} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto scroll-panel scroll-gutter pb-2">
          {tagsExpanded && (
            <div className="flex flex-col gap-0.5 pl-2.5 pr-1">
              {isCreating && (
                <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleCreateTag(); if (e.key === 'Escape') setIsCreating(false); }}
                  onBlur={() => { if (!newName.trim()) setIsCreating(false); }}
                  placeholder="标签名称..." className="mt-1 w-full text-[13px] px-2.5 py-1 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-primary)] outline-none focus:border-[var(--line-strong)] placeholder:text-[var(--ink-tertiary)]" />
              )}
              {tags?.length === 0 && !isCreating && <p className="text-[12px] text-[var(--ink-tertiary)] px-2.5 py-1.5">暂无标签</p>}
              {tags && tags.length > 0 && (
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleTagsDragEnd}>
                  <SortableContext items={tags.map((t) => t.id)} strategy={verticalListSortingStrategy}>
                    <div className="flex flex-col gap-0.5">
                      {tags.map((tag) => (
                        <TagTreeItem
                          key={tag.id}
                          tag={tag}
                          depth={0}
                          editingTagId={editingTagId}
                          editName={editName}
                          setEditName={setEditName}
                          setEditingTagId={setEditingTagId}
                          creatingChildUnder={creatingChildUnder}
                          setCreatingChildUnder={setCreatingChildUnder}
                          newChildName={newChildName}
                          setNewChildName={setNewChildName}
                          handleCreateChild={handleCreateChild}
                          updateTag={updateTag}
                          deleteTag={deleteTag}
                        />
                      ))}
                    </div>
                  </SortableContext>
                </DndContext>
              )}
            </div>
          )}
        </div>

        {/* 底部组: 极细发丝分隔，移除异色底块 */}
        <div className="shrink-0 border-t border-[var(--line-hairline)] mx-2.5 py-2 flex flex-col gap-0.5">
          <NavLink to="/dashboard" className={({ isActive }) => cn(footerLink, (isActive || isDashboardFamily) ? footerLinkActive : footerLinkInactive)}>
            <BarChart3 size={15} strokeWidth={1.75} className="shrink-0" /><span className="truncate">数据面板</span>
          </NavLink>
          <NavLink to="/settings" className={({ isActive }) => cn(footerLink, isActive ? footerLinkActive : footerLinkInactive)}>
            <Settings size={15} strokeWidth={1.75} className="shrink-0" /><span className="truncate">设置</span>
          </NavLink>
        </div>
      </div>
    </aside>
  );
}
