import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AiIntakeDialog } from '../../components/ai/AiIntakeDialog';
import { createMemoryRepositories } from '../../domain/adapters/memory';
import { resetRepositories, setRepositoriesForTesting } from '../../domain/repositories/current';
import { useIntakeStore } from '../../stores/intakeStore';
import { useUIStore } from '../../stores/uiStore';
import { renderWithProviders } from '../test-utils';

describe('AiIntakeDialog', () => {
  beforeEach(() => {
    resetRepositories();
    useIntakeStore.getState().resetAll();
    useUIStore.setState({ aiIntakeOpen: true, theme: 'light', resolvedTheme: 'light' });
    vi.restoreAllMocks();
  });

  it('analyzes text + markdown + image and creates tasks on apply', async () => {
    const user = userEvent.setup();
    const { repositories, state } = createMemoryRepositories({
      tags: [
        {
          id: 'tag-work',
          name: '工作',
          color: '#3B82F6',
          icon: 'tag',
          sort_order: 0,
          parent_tag_id: null,
          created_at: '2026-12-01',
          updated_at: '2026-12-01',
        },
      ],
    });
    const genSpy = vi.spyOn(repositories.ai, 'generateIntake');
    setRepositoriesForTesting(repositories);

    renderWithProviders(<AiIntakeDialog />);

    const textarea = screen.getByTestId('ai-intake-textarea');
    await user.type(textarea, '下周完成版本发布与客户回访');

    // 通过隐藏 input 导入 Markdown 与图片(模拟非桌面/拖放导入)
    const mdFile = new File(['# 发布清单\n- [ ] 核对版本号'], 'release.md', { type: 'text/markdown' });
    const docInput = screen.getByTestId('ai-intake-doc-input') as HTMLInputElement;
    await user.upload(docInput, mdFile);

    const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const imgFile = new File([pngBytes], 'whiteboard.png', { type: 'image/png' });
    const imgInput = screen.getByTestId('ai-intake-image-input') as HTMLInputElement;
    await user.upload(imgInput, imgFile);

    await waitFor(() => {
      expect(screen.getByTestId('ai-intake-doc-list')).toHaveTextContent('release.md');
      expect(screen.getByTestId('ai-intake-image-list')).toBeInTheDocument();
    });

    await user.click(screen.getByTestId('ai-intake-generate'));

    await waitFor(() => {
      expect(screen.getByTestId('ai-intake-preview')).toBeInTheDocument();
    });

    expect(genSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        rawText: '下周完成版本发布与客户回访',
        documents: [expect.objectContaining({ name: 'release.md', content: '# 发布清单\n- [ ] 核对版本号' })],
        images: [expect.objectContaining({ name: 'whiteboard.png' })],
      }),
    );

    // 默认不打标签
    expect(useIntakeStore.getState().tasks[0].tag_ids).toEqual([]);

    // 在预览区通过「统一标签」一键给整批指定标签
    await user.click(screen.getByTestId('ai-intake-preview-batch-tag'));
    await user.click(screen.getByRole('button', { name: '工作' }));
    expect(useIntakeStore.getState().tasks[0].tag_ids).toEqual(['tag-work']);

    await user.click(screen.getByTestId('ai-intake-apply'));

    await waitFor(() => {
      expect(useUIStore.getState().aiIntakeOpen).toBe(false);
    });
    // memory adapter 生成 1 个主任务 + 2 个子任务,均标记 source: agent,且主任务带上统一标签
    const roots = state.tasks.filter((t) => !t.parent_task_id);
    const children = state.tasks.filter((t) => Boolean(t.parent_task_id));
    expect(roots).toHaveLength(1);
    expect(children).toHaveLength(2);
    expect(roots[0].source).toBe('agent');
    expect(roots[0].tag_ids).toEqual(['tag-work']);
    expect(children.every((c) => c.source === 'agent')).toBe(true);
  });

  it('shows recovery action when model does not support vision images', async () => {
    const user = userEvent.setup();
    const { repositories } = createMemoryRepositories();
    const genMock = vi
      .fn()
      .mockRejectedValueOnce({
        code: 'unsupported',
        message: '当前模型可能不支持图片输入，请在弹窗顶部切换支持视觉的模型，或移除图片后重试',
      })
      .mockResolvedValueOnce({
        proposal_id: 'p-text-only',
        request_id: 'r-text-only',
        model_snapshot: 'text-only',
        assumptions: [],
        tasks: [
          {
            title: '纯文本整理任务',
            description: '',
            priority: 1,
            due_date: null,
            tag_ids: [],
            subtasks: [],
          },
        ],
        used_stream: false,
        json_fallback: false,
        stripped_inline_images: 0,
      });
    setRepositoriesForTesting({
      ...repositories,
      ai: { ...repositories.ai, generateIntake: genMock },
    });

    useIntakeStore.getState().setRawText('整理周报');
    useIntakeStore.getState().addImages([
      { id: 'img-1', name: 'shot.png', dataUrl: 'data:image/png;base64,AAAA', sizeBytes: 12 },
    ]);

    renderWithProviders(<AiIntakeDialog />);
    await user.click(screen.getByTestId('ai-intake-generate'));

    await waitFor(() => {
      expect(screen.getByTestId('ai-intake-error')).toHaveTextContent('不支持图片输入');
    });

    // 一键移除图片并仅分析文本
    const retryBtn = screen.getByRole('button', { name: '移除图片并仅分析文本' });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByTestId('ai-intake-preview')).toBeInTheDocument();
    });
    expect(useIntakeStore.getState().images).toHaveLength(0);
    expect(genMock).toHaveBeenCalledTimes(2);
    expect(genMock.mock.calls[1][0].images).toEqual([]);
  });
});
