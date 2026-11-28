import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { ExpandedNote } from '../../components/tasks/ExpandedNote';
import { buildTask, renderWithProviders } from '../test-utils';

const mocks = vi.hoisted(() => ({
  updateMutate: vi.fn(),
  tags: [
    { id: 'tag-a', name: '工作', color: '#60A5FA' },
    { id: 'tag-b', name: '学习', color: '#34D399' },
  ],
}));

vi.mock('../../hooks/useTasks', () => ({
  useUpdateTask: () => ({ mutate: mocks.updateMutate }),
  useDeleteTask: () => ({ mutate: vi.fn() }),
  useCreateTask: () => ({ mutateAsync: vi.fn() }),
  useToggleMyDay: () => vi.fn(),
}));

vi.mock('../../hooks/useTags', () => ({ useTags: () => ({ data: mocks.tags }) }));

vi.mock('../../components/shared/RichTextEditor', () => ({ RichTextEditor: () => <div data-testid="rich-editor" /> }));

// 测试环境没有样式表,层级只能从类名上读:z-50 → 50,z-[250] → 250
function zIndex(el: Element): number {
  const name = el.className.split(/\s+/).find((c) => c.startsWith('z-'))!;
  return Number(name.slice(2).replace(/[^\d]/g, ''));
}

const COLORS = { bg: '#FFF3C4', border: '#E8C460', darkBg: '#4A4028', darkBorder: '#8A7A50' };

// 展开一张便签并点开标签选择菜单,返回量层级要用的几个元素
async function openPicker(tagIds = ['tag-a']) {
  const task = buildTask({ tag_ids: tagIds });
  const onClose = vi.fn();
  renderWithProviders(<ExpandedNote task={task} colors={COLORS} colorIdx={0} rotation={0} onClose={onClose} isDark={false} />);
  // 描述编辑器是 lazy 加载,等 Suspense 落定再操作
  await screen.findByTestId('rich-editor');
  const detail = document.querySelector('.fixed.inset-0.z-\\[250\\]')!;
  fireEvent.click(screen.getByRole('button', { name: tagIds.length ? '添加' : '标签' }));
  const picker = screen.getByRole('button', { name: '学习' }).closest('.popover-surface')!;
  return { task, onClose, detail, picker, backdrop: picker.previousElementSibling! };
}

// 便签墙的展开详情自己是盖住全屏的一层(z-[250]),菜单挂在 body 上,
// 层级比它低的话会被盖在详情底下:按钮点了有反应,菜单却看不见也点不到
describe('ExpandedNote 标签选择菜单', () => {
  beforeEach(() => {
    mocks.updateMutate.mockClear();
  });

  it('菜单和它的遮罩都压在详情层上面', async () => {
    const { detail, picker, backdrop } = await openPicker();
    expect(zIndex(backdrop)).toBeGreaterThan(zIndex(detail));
    expect(zIndex(picker)).toBeGreaterThan(zIndex(detail));
  });

  it('点一行就加上或去掉这个标签并保存', async () => {
    const { task } = await openPicker();
    fireEvent.click(screen.getByRole('button', { name: '学习' }));
    expect(mocks.updateMutate).toHaveBeenLastCalledWith({ id: task.id, tag_ids: ['tag-a', 'tag-b'] });

    fireEvent.click(screen.getByRole('button', { name: '工作' }));
    expect(mocks.updateMutate).toHaveBeenLastCalledWith({ id: task.id, tag_ids: ['tag-b'] });
  });

  it('点菜单外面只关菜单,不关详情', async () => {
    const { backdrop, onClose } = await openPicker();
    fireEvent.click(backdrop);
    expect(screen.queryByRole('button', { name: '学习' })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });
});
