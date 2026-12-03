import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { TaskQuickAdd } from '../../components/tasks/TaskQuickAdd';
import { buildTag, buildTask, renderWithProviders } from '../test-utils';

const mockCreateTaskMutate = vi.fn();
const mockCreateReminderMutate = vi.fn();
const mockTags = [
  buildTag({ id: 'tag-work', name: '工作', color: '#46688A' }),
  buildTag({ id: 'tag-urgent', name: '紧急', color: '#B83B3B' }),
];

vi.mock('../../hooks/useTasks', () => ({
  useCreateTask: () => ({
    mutate: mockCreateTaskMutate,
  }),
  useCreateTaskReminder: () => ({
    mutate: mockCreateReminderMutate,
  }),
}));

vi.mock('../../hooks/useTags', () => ({
  useTags: () => ({
    data: mockTags,
  }),
}));

describe('TaskQuickAdd - NLP 三层状态同步与工具栏联动', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // 固定时钟为 2026-12-02 10:00（周三），确保「下周六」严格为 2026-12-12
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 2, 10, 0, 0));

    mockCreateTaskMutate.mockImplementation((_input, opts) => {
      opts?.onSuccess?.(buildTask({ id: 'created-task-1', title: _input.title }));
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('输入「下周六下午3点开会」时自动覆盖默认今天、实时更新日期与提醒控件，并在提交时落库准确日期与提醒', () => {
    renderWithProviders(<TaskQuickAdd defaultDueDate="2026-12-02" />);
    const toolbar = screen.getByTestId('quickadd-toolbar');

    // 初始工具栏显示上下文默认日期 12月2日
    expect(within(toolbar).getByText('12月2日')).toBeInTheDocument();

    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '下周六下午3点开会' } });

    // 工具栏 DatePicker 芯片立即同步为下周六 12月12日 15:00（而非卡在 12月2日！）
    expect(within(toolbar).getByText('12月12日 15:00')).toBeInTheDocument();
    expect(within(toolbar).queryByText('12月2日')).not.toBeInTheDocument();

    // 提醒芯片自动预选「到期时」
    expect(within(toolbar).getByLabelText('清除提醒')).toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mockCreateTaskMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '开会',
        due_date: '2026-12-12 15:00',
        reminder: '0m',
      }),
      expect.any(Object),
    );
    expect(mockCreateReminderMutate).toHaveBeenCalledWith({
      taskId: 'created-task-1',
      offset: '0m',
      dueDate: '2026-12-12 15:00',
    });
  });

  it('输入「每天早上9点吃药」实时同步日期、重复与到期提醒，并支持手动点 × 取消自动提醒', () => {
    renderWithProviders(<TaskQuickAdd defaultDueDate="2026-12-02" />);
    const toolbar = screen.getByTestId('quickadd-toolbar');
    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: '每天早上9点吃药' } });

    // 当前 10:00，今天 09:00 已过 → 自动顺延明天 12月3日 09:00，同时重复芯片亮起「每天」且输入框原地高亮
    expect(within(toolbar).getByText('12月3日 09:00')).toBeInTheDocument();
    expect(within(toolbar).getByLabelText('清除重复')).toBeInTheDocument();
    expect(within(toolbar).getAllByText('每天').length).toBe(2);

    // 手动点 × 取消自动提醒
    fireEvent.click(within(toolbar).getByLabelText('清除提醒'));
    expect(within(toolbar).queryByLabelText('清除提醒')).not.toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mockCreateTaskMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '吃药',
        due_date: '2026-12-03 09:00',
        recurrence: '{"type":"daily","interval":1}',
        reminder: undefined,
      }),
      expect.any(Object),
    );
    expect(mockCreateReminderMutate).not.toHaveBeenCalled();
  });

  it('支持在标签页下通过 #标签 并入多标签（不再被当前页 tagId 吞掉）', () => {
    renderWithProviders(<TaskQuickAdd tagId="tag-work" />);
    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: '交方案 #紧急' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mockCreateTaskMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '交方案',
        tag_ids: ['tag-work', 'tag-urgent'],
      }),
      expect.any(Object),
    );
  });

  it('点击已识别胶囊可将误识别片段还原为纯文本，且日期回退至上下文默认', () => {
    renderWithProviders(<TaskQuickAdd defaultDueDate="2026-12-02" />);
    const toolbar = screen.getByTestId('quickadd-toolbar');
    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: '下周六下午3点开会' } });
    expect(within(toolbar).getByText('12月12日 15:00')).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText('取消识别 下周六下午3点'));

    // 日期芯片回退到默认 12月2日，提交时原文完整保留在标题中
    expect(within(toolbar).getByText('12月2日')).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mockCreateTaskMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '下周六下午3点开会',
        due_date: '2026-12-02',
      }),
      expect.any(Object),
    );
  });

  it('可以手动清除 NLP 识别出的优先级与日期，且 IME 组词态按 Enter 不误提交', () => {
    renderWithProviders(<TaskQuickAdd defaultDueDate="2026-12-02" />);
    const toolbar = screen.getByTestId('quickadd-toolbar');
    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: '下周六交稿 !!' } });
    expect(within(toolbar).getByText('12月12日')).toBeInTheDocument();

    // IME 组合态按 Enter 不得触发创建
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true, keyCode: 229 });
    expect(mockCreateTaskMutate).not.toHaveBeenCalled();

    // 手动清除日期与优先级
    fireEvent.click(within(toolbar).getByLabelText('清除日期'));
    fireEvent.click(within(toolbar).getByLabelText('清除中'));

    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mockCreateTaskMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '交稿',
        due_date: undefined,
        priority: undefined,
      }),
      expect.any(Object),
    );
  });

  it('输入框内实时高亮已识别片段，IME 组词态自动暂停高亮镜像，撤销后移除高亮', () => {
    renderWithProviders(<TaskQuickAdd defaultDueDate="2026-12-02" />);
    const input = screen.getByRole('textbox');

    fireEvent.change(input, { target: { value: '下周六下午3点开会' } });
    const mirror = screen.getByTestId('nlp-highlight-mirror');
    expect(mirror.querySelector('mark[data-nlp-kind="datetime"]')).toHaveTextContent('下周六下午3点');

    // IME 组词期间隐藏镜像层，防止遮挡拼音下划线
    fireEvent.compositionStart(input);
    expect(screen.queryByTestId('nlp-highlight-mirror')).not.toBeInTheDocument();
    fireEvent.compositionEnd(input);
    expect(screen.getByTestId('nlp-highlight-mirror')).toBeInTheDocument();

    // 点击取消识别后高亮镜像层消失
    fireEvent.click(screen.getByLabelText('取消识别 下周六下午3点'));
    expect(screen.queryByTestId('nlp-highlight-mirror')).not.toBeInTheDocument();
  });
});
