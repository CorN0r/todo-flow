import { useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { useTasks } from '../hooks/useTasks';
import { useTags } from '../hooks/useTags';
import { useUIStore } from '../stores/uiStore';
import { TaskViewBody } from '../components/tasks/TaskViewBody';
import { OrganizeWorkspace } from '../components/tasks/OrganizeWorkspace';
import { isFlowTaskView } from '../lib/taskView';
import { TaskQuickAdd } from '../components/tasks/TaskQuickAdd';
import { LoadingSkeleton } from '../components/shared/LoadingSkeleton';
import { EmptyState } from '../components/shared/EmptyState';
import { PageTitle } from '../components/shared/PageTitle';
import { FilteredTaskEmptyState } from '../components/shared/FilteredTaskEmptyState';
import { PageCanvasBody, PageChrome, PageScrollViewport, PageStateWrapper } from '../components/layout/PageShell';
import { useScrollShadow } from '../hooks/useScrollState';
import { Tag, AlertTriangle } from 'lucide-react';
import { sortTasks, nestChildren } from '../lib/sortTasks';
import { useDesktopTaskStatusFilter } from '../hooks/useDesktopTaskStatusFilter';

export function TagPage() {
  const { tagId } = useParams<{ tagId: string }>();
  const { data: tasks, isLoading, isError } = useTasks(
    tagId ? { tag_ids: [tagId], include_children: true } : { include_children: true },
  );
  const { data: tags } = useTags();
  const tag = tagId ? tags?.find((t) => t.id === tagId) : undefined;
  const sortMode = useUIStore((s) => s.sortMode);
  const setSortMode = useUIStore((s) => s.setSortMode);
  const taskViewMode = useUIStore((s) => s.taskViewMode);
  const setTaskViewMode = useUIStore((s) => s.setTaskViewMode);
  const organizeMode = useUIStore((s) => s.organizeMode);
  const enterOrganizeMode = useUIStore((s) => s.enterOrganizeMode);
  const exitOrganizeMode = useUIStore((s) => s.exitOrganizeMode);
  const showNewTask = useUIStore((s) => s.showQuickAdd);
  const setShowNewTask = useUIStore((s) => s.setShowQuickAdd);

  const sorted = useMemo(() => sortTasks(tasks || [], sortMode), [tasks, sortMode]);
  const topLevel = useMemo(() => nestChildren(sorted), [sorted]);
  const { filteredTasks, statusCounts, statusFilter, setStatusFilter } = useDesktopTaskStatusFilter(topLevel, {
    scope: tagId ? `tag:${tagId}` : 'tag',
  });

  const { scrollRef, scrolled, onScroll } = useScrollShadow();

  if (isLoading) return <PageStateWrapper><LoadingSkeleton count={5} /></PageStateWrapper>;
  if (isError) return <PageStateWrapper><EmptyState icon={<AlertTriangle size={36} />} title="加载失败" description="请检查数据库连接后重试" /></PageStateWrapper>;

  if (organizeMode) {
    return (
      <OrganizeWorkspace
        contextLabel={tag?.name || '标签'}
        initialTagFilter={tagId ?? null}
        onExit={exitOrganizeMode}
      />
    );
  }

  const isList = taskViewMode === 'list';
  const isFlow = isFlowTaskView(taskViewMode);
  const maxWidthClass = isList ? 'max-w-[920px]' : undefined;

  const bodyContent = (
    <>
      {filteredTasks.length > 0 && (
        <TaskViewBody
          mode={taskViewMode}
          tasks={filteredTasks}
          topLevel={topLevel}
          createDefaults={tagId ? { tag_ids: [tagId] } : undefined}
        />
      )}
      {topLevel.length > 0 && filteredTasks.length === 0 && statusFilter !== 'all' && (
        <FilteredTaskEmptyState filter={statusFilter} onShowAll={() => setStatusFilter('all')} />
      )}
      {topLevel.length === 0 && !showNewTask && (
        <EmptyState
          icon={<Tag size={36} />}
          title="此标签下暂无任务"
          description="点击右上角新建任务按钮添加"
        />
      )}
    </>
  );

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageChrome scrolled={isFlow && scrolled} maxWidthClass={maxWidthClass} className="pb-3">
        <div className="flex items-center gap-2.5">
          {tag && (
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: tag.color }}
            />
          )}
          <div className="flex-1 min-w-0">
            <PageTitle
              title={tag?.name || 'Tag'}
              taskCount={topLevel.length}
              statusCounts={statusCounts}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              sortMode={sortMode}
              onSortChange={setSortMode}
              onNewTask={() => setShowNewTask(true)}
              organizeMode={organizeMode}
              onToggleOrganize={enterOrganizeMode}
              taskViewMode={taskViewMode}
              onViewChange={setTaskViewMode}
            />
          </div>
        </div>

        {showNewTask && (
          <div className="mt-3">
            <TaskQuickAdd
              tagId={tagId}
              onCreated={() => setShowNewTask(false)}
              onCancel={() => setShowNewTask(false)}
            />
          </div>
        )}
      </PageChrome>

      {isFlow ? (
        <PageScrollViewport
          scrollRef={scrollRef}
          onScroll={onScroll}
          maxWidthClass={maxWidthClass}
          className="pt-2 pb-8"
        >
          {bodyContent}
        </PageScrollViewport>
      ) : (
        <PageCanvasBody className="pt-1">
          {bodyContent}
        </PageCanvasBody>
      )}
    </div>
  );
}
