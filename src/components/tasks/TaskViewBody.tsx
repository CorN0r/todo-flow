import type { CreateTaskInput, Task } from '../../types/task';
import type { TaskViewMode } from '../../stores/uiStore';
import { TaskList } from './TaskList';
import { StickyWall } from './StickyWall';
import { UnifiedLayout } from './UnifiedLayout';
import { KanbanBoard } from './KanbanBoard';
import { MatrixBoard } from './MatrixBoard';

interface TaskViewBodyProps {
  mode: TaskViewMode;
  // 当前范围经状态筛选后的任务,带子任务
  tasks: Task[];
  // 完整的根任务顺序,列表/一体式/看板里手动排序时要合并回它
  topLevel?: Task[];
  // 当前清单上下文的默认新建属性（如我的一天、标签页、日期范围）
  createDefaults?: Partial<CreateTaskInput>;
}

export function TaskViewBody({ mode, tasks, topLevel, createDefaults }: TaskViewBodyProps) {
  switch (mode) {
    case 'wall':
      return <StickyWall tasks={tasks} />;
    case 'unified':
      return <UnifiedLayout tasks={tasks} reorderScope={topLevel} />;
    case 'kanban':
      return <KanbanBoard tasks={tasks} reorderScope={topLevel} createDefaults={createDefaults} />;
    case 'matrix':
      return <MatrixBoard tasks={tasks} />;
    default:
      return <TaskList tasks={tasks} reorderScope={topLevel} />;
  }
}
