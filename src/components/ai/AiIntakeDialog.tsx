import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  FileText,
  Flag,
  ImagePlus,
  Info,
  Loader2,
  RefreshCw,
  Settings,
  Sparkles,
  Tag as TagIcon,
  Trash2,
  X,
} from 'lucide-react';
import { getRepositories } from '../../domain/repositories/current';
import { isAiError } from '../../domain/models/ai';
import { useAiConnections, useAiDefaultModel, useAiModels } from '../../hooks/useAiModels';
import { useTags } from '../../hooks/useTags';
import { useTasks } from '../../hooks/useTasks';
import { useUIStore } from '../../stores/uiStore';
import {
  buildApplyPayload,
  runIntake,
  useIntakeStore,
  type DraftIntakeTask,
} from '../../stores/intakeStore';
import { cn } from '../../lib/cn';
import { errMessage } from '../../lib/errMessage';
import {
  classifyIntakeFile,
  decodeMarkdownBytes,
  formatBytesShort,
  INTAKE_DOC_EXTENSIONS,
  INTAKE_IMAGE_EXTENSIONS,
  INTAKE_MAX_DOCS,
  INTAKE_MAX_IMAGES,
  INTAKE_MAX_TEXT_CHARS,
  prepareImageFromBlob,
  prepareImageFromBytes,
  type PreparedIntakeDoc,
  type PreparedIntakeImage,
} from '../../lib/intakeFiles';
import { PRIORITY_CSS_VAR, priorityLabels } from '../../lib/priority';
import {
  invalidateDashboardStats,
  invalidateTags,
  invalidateTask,
  invalidateTasks,
} from '../../lib/queryKeys';
import { flattenTags } from '../../lib/tagTree';
import { DatePicker } from '../shared/DatePicker';
import { Portal } from '../shared/Portal';
import { dialogSurface, menuSurface } from '../workspace/popupSurface';
import { useElapsedSeconds } from './useElapsedSeconds';

interface AnchorPos {
  top?: number;
  bottom?: number;
  left: number;
}

function calcPopoverPos(el: HTMLElement | null, width: number, approxHeight: number): AnchorPos {
  if (!el) return { top: 80, left: 80 };
  const rect = el.getBoundingClientRect();
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  if (window.innerHeight - rect.bottom >= approxHeight + 8) {
    return { top: rect.bottom + 6, left };
  }
  return { bottom: Math.max(8, window.innerHeight - rect.top + 6), left };
}

function PriorityMenuButton({
  value,
  onChange,
}: {
  value: number;
  onChange: (p: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<AnchorPos>({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);

  const toggle = () => {
    setPos(calcPopoverPos(btnRef.current, 136, 190));
    setOpen((o) => !o);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        className="inline-flex items-center gap-1 text-[11.5px] px-2 py-0.5 rounded-md border border-[var(--line-hairline)] bg-[var(--surface-recessed)]/60 hover:border-[var(--line-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
        title="调整优先级"
      >
        <Flag size={11} style={{ color: PRIORITY_CSS_VAR[value] }} />
        <span>{priorityLabels[value] ?? '无优先级'}</span>
      </button>
      {open && (
        <Portal>
          <div className="fixed inset-0 z-[260]" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            className={cn('fixed z-[270] w-[136px] rounded-xl p-1', menuSurface())}
            style={pos}
          >
            {[0, 1, 2, 3, 4].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  onChange(p);
                  setOpen(false);
                }}
                className={cn(
                  'w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[12px] text-left transition-colors cursor-pointer',
                  p === value
                    ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                    : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)]',
                )}
              >
                <Flag size={11.5} style={{ color: PRIORITY_CSS_VAR[p] }} />
                <span className="flex-1">{priorityLabels[p]}</span>
                {p === value && <Check size={11} className="text-[var(--accent-ink)]" />}
              </button>
            ))}
          </div>
        </Portal>
      )}
    </>
  );
}

function TagMenuButton({
  selectedTagIds,
  flatTags,
  onToggleTag,
}: {
  selectedTagIds: string[];
  flatTags: { id: string; name: string; color: string; depth: number }[];
  onToggleTag: (tagId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<AnchorPos>({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);

  if (flatTags.length === 0) return null;

  const toggle = () => {
    setPos(calcPopoverPos(btnRef.current, 188, 220));
    setOpen((o) => !o);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        className="inline-flex items-center gap-1 text-[11.5px] px-2 py-0.5 rounded-md border border-[var(--line-hairline)] bg-[var(--surface-recessed)]/60 hover:border-[var(--line-strong)] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
        title="选择已有标签"
      >
        <TagIcon size={11} />
        <span>{selectedTagIds.length > 0 ? `标签 (${selectedTagIds.length})` : '标签'}</span>
      </button>
      {open && (
        <Portal>
          <div className="fixed inset-0 z-[260]" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            className={cn(
              'fixed z-[270] w-[188px] max-h-[220px] overflow-y-auto scroll-popover rounded-xl p-1',
              menuSurface(),
            )}
            style={pos}
          >
            {flatTags.map((tag) => {
              const checked = selectedTagIds.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => onToggleTag(tag.id)}
                  className={cn(
                    'w-full flex items-center gap-2 py-1.5 rounded-lg text-[12px] text-left transition-colors cursor-pointer',
                    tag.depth > 0 ? 'pl-5 pr-2.5' : 'px-2.5',
                    checked
                      ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                      : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)]',
                  )}
                >
                  <span
                    className="w-[7px] h-[7px] rounded-full shrink-0"
                    style={{ backgroundColor: tag.color }}
                  />
                  <span className="flex-1 truncate">{tag.name}</span>
                  {checked && <Check size={11} className="text-[var(--accent-ink)] shrink-0" />}
                </button>
              );
            })}
          </div>
        </Portal>
      )}
    </>
  );
}

function BatchTagMenuButton({
  value,
  flatTags,
  onChange,
  disabled = false,
  compact = false,
  testId,
}: {
  value: string | null;
  flatTags: { id: string; name: string; color: string; depth: number }[];
  onChange: (tagId: string | null) => void;
  disabled?: boolean;
  compact?: boolean;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<AnchorPos>({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);

  if (flatTags.length === 0) return null;

  const selectedTag = value ? flatTags.find((t) => t.id === value) ?? null : null;

  const toggle = () => {
    setPos(calcPopoverPos(btnRef.current, 210, 240));
    setOpen((o) => !o);
  };

  return (
    <>
      <div className="inline-flex items-center">
        <button
          ref={btnRef}
          type="button"
          onClick={toggle}
          disabled={disabled}
          data-testid={testId}
          title="为本次整理的整批主任务统一指定一个归属标签（默认不添加）"
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed',
            compact ? 'text-[11.5px] px-2 py-0.5' : 'text-[12px] px-2.5 py-1.5',
            selectedTag
              ? 'border-[var(--line-strong)] bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
              : 'border-[var(--line-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:border-[var(--line-strong)]',
          )}
        >
          {selectedTag ? (
            <span
              className="w-[7px] h-[7px] rounded-full shrink-0"
              style={{ backgroundColor: selectedTag.color }}
            />
          ) : (
            <TagIcon size={compact ? 11.5 : 13} className="shrink-0" />
          )}
          <span className="truncate max-w-[120px]">
            {selectedTag ? `统一：${selectedTag.name}` : '统一标签：无'}
          </span>
          <ChevronDown size={11} className="shrink-0 opacity-65" />
        </button>
        {selectedTag && !disabled && (
          <button
            type="button"
            onClick={() => onChange(null)}
            aria-label="清除统一归属标签"
            title="改回不添加标签"
            className="ml-0.5 p-1 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--signal-danger)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
          >
            <X size={11.5} />
          </button>
        )}
      </div>
      {open && (
        <Portal>
          <div className="fixed inset-0 z-[260]" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            className={cn(
              'fixed z-[270] w-[210px] max-h-[240px] overflow-y-auto scroll-popover rounded-xl p-1',
              menuSurface(),
            )}
            style={pos}
          >
            <p className="px-2.5 py-1 text-[10.5px] text-[var(--ink-tertiary)]">
              统一套用到本批全部主任务
            </p>
            <button
              type="button"
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
              className={cn(
                'w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[12px] text-left transition-colors cursor-pointer',
                value === null
                  ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                  : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)]',
              )}
            >
              <span className="flex-1">不添加标签</span>
              {value === null && <Check size={11} className="text-[var(--accent-ink)] shrink-0" />}
            </button>
            <div className="my-1 border-t border-[var(--line-hairline)]" />
            {flatTags.map((tag) => {
              const active = value === tag.id;
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => {
                    onChange(tag.id);
                    setOpen(false);
                  }}
                  className={cn(
                    'w-full flex items-center gap-2 py-1.5 rounded-lg text-[12px] text-left transition-colors cursor-pointer',
                    tag.depth > 0 ? 'pl-5 pr-2.5' : 'px-2.5',
                    active
                      ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                      : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)]',
                  )}
                >
                  <span
                    className="w-[7px] h-[7px] rounded-full shrink-0"
                    style={{ backgroundColor: tag.color }}
                  />
                  <span className="flex-1 truncate">{tag.name}</span>
                  {active && <Check size={11} className="text-[var(--accent-ink)] shrink-0" />}
                </button>
              );
            })}
          </div>
        </Portal>
      )}
    </>
  );
}

export function AiIntakeDialog() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const aiIntakeOpen = useUIStore((s) => s.aiIntakeOpen);
  const closeAiIntake = useUIStore((s) => s.closeAiIntake);
  const theme = useUIStore((s) => s.theme);
  const isGlass = theme === 'glass';

  const rawText = useIntakeStore((s) => s.rawText);
  const userNote = useIntakeStore((s) => s.userNote);
  const documents = useIntakeStore((s) => s.documents);
  const images = useIntakeStore((s) => s.images);
  const selectedModelEntryId = useIntakeStore((s) => s.selectedModelEntryId);
  const batchTagId = useIntakeStore((s) => s.batchTagId);
  const status = useIntakeStore((s) => s.status);
  const requestId = useIntakeStore((s) => s.requestId);
  const proposalId = useIntakeStore((s) => s.proposalId);
  const modelSnapshot = useIntakeStore((s) => s.modelSnapshot);
  const assumptions = useIntakeStore((s) => s.assumptions);
  const tasks = useIntakeStore((s) => s.tasks);
  const operationId = useIntakeStore((s) => s.operationId);
  const startedAt = useIntakeStore((s) => s.startedAt);
  const error = useIntakeStore((s) => s.error);
  const errorCode = useIntakeStore((s) => s.errorCode);

  const setRawText = useIntakeStore((s) => s.setRawText);
  const setUserNote = useIntakeStore((s) => s.setUserNote);
  const setSelectedModelEntryId = useIntakeStore((s) => s.setSelectedModelEntryId);
  const setBatchTagId = useIntakeStore((s) => s.setBatchTagId);
  const addDocuments = useIntakeStore((s) => s.addDocuments);
  const removeDocument = useIntakeStore((s) => s.removeDocument);
  const addImages = useIntakeStore((s) => s.addImages);
  const removeImage = useIntakeStore((s) => s.removeImage);
  const clearImages = useIntakeStore((s) => s.clearImages);
  const toggleTask = useIntakeStore((s) => s.toggleTask);
  const toggleAllTasks = useIntakeStore((s) => s.toggleAllTasks);
  const updateTask = useIntakeStore((s) => s.updateTask);
  const toggleTaskTag = useIntakeStore((s) => s.toggleTaskTag);
  const removeTask = useIntakeStore((s) => s.removeTask);
  const toggleSubtask = useIntakeStore((s) => s.toggleSubtask);
  const updateSubtask = useIntakeStore((s) => s.updateSubtask);
  const removeSubtask = useIntakeStore((s) => s.removeSubtask);
  const promoteSubtask = useIntakeStore((s) => s.promoteSubtask);
  const clearProposal = useIntakeStore((s) => s.clearProposal);
  const resetAll = useIntakeStore((s) => s.resetAll);

  const { data: allTasks = [] } = useTasks({ include_children: false });
  const { data: tagTree = [] } = useTags();
  const { data: aiModels = [] } = useAiModels();
  const { data: aiConnections = [] } = useAiConnections();
  const { data: defaultModelId = null } = useAiDefaultModel();

  const [progressText, setProgressText] = useState('');
  const [generatedChars, setGeneratedChars] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);
  const [inputCollapsed, setInputCollapsed] = useState(false);
  const [previewImage, setPreviewImage] = useState<PreparedIntakeImage | null>(null);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelMenuPos, setModelMenuPos] = useState<AnchorPos>({ top: 0, left: 0 });
  const [applying, setApplying] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const modelBtnRef = useRef<HTMLButtonElement>(null);
  const docInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);

  const generating = status === 'generating';
  const showResults = !generating && tasks.length > 0;
  const elapsed = useElapsedSeconds(generating, startedAt ?? undefined);

  // 可用模型清单(仅启用且已配 API Key 的连接)
  const availableModels = useMemo(() => {
    const connMap = new Map(aiConnections.map((c) => [c.id, c]));
    return aiModels
      .map((m) => {
        const conn = connMap.get(m.connection_id);
        return { model: m, connection: conn };
      })
      .filter(({ connection }) => Boolean(connection && connection.enabled && connection.credential_present));
  }, [aiModels, aiConnections]);

  const activeModelLabel = useMemo(() => {
    if (selectedModelEntryId) {
      const hit = availableModels.find((x) => x.model.id === selectedModelEntryId);
      if (hit) return `${hit.connection?.name ?? ''} · ${hit.model.display_name || hit.model.model_id}`;
    }
    if (defaultModelId) {
      const def = availableModels.find((x) => x.model.id === defaultModelId);
      if (def) return `默认 · ${def.model.display_name || def.model.model_id}`;
    }
    return availableModels.length > 0 ? '选择模型' : '未配置模型';
  }, [selectedModelEntryId, defaultModelId, availableModels]);

  const flatTags = useMemo(
    () =>
      flattenTags(tagTree).map((t) => ({
        id: t.id,
        name: t.name,
        color: t.color,
        depth: t.parent_tag_id ? 1 : 0,
      })),
    [tagTree],
  );
  const tagById = useMemo(() => new Map(flatTags.map((t) => [t.id, t])), [flatTags]);

  const activeRootTitles = useMemo(
    () =>
      allTasks
        .filter((t) => !t.parent_task_id && !t.is_completed && !t.is_archived && !t.is_abandoned)
        .map((t) => t.title),
    [allTasks],
  );
  const existingLowerSet = useMemo(
    () => new Set(activeRootTitles.map((t) => t.trim().toLowerCase())),
    [activeRootTitles],
  );

  const totalTextChars = useMemo(() => {
    const rawCount = Array.from(rawText.trim()).length;
    const docCount = documents.reduce((sum, d) => sum + d.charCount, 0);
    return rawCount + docCount;
  }, [rawText, documents]);

  const hasAnyInput = totalTextChars > 0 || images.length > 0;

  // Esc 关闭弹窗(若先有图片预览则先关图片预览)
  useEffect(() => {
    if (!aiIntakeOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        if (previewImage) {
          setPreviewImage(null);
        } else if (modelMenuOpen) {
          setModelMenuOpen(false);
        } else {
          closeAiIntake();
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [aiIntakeOpen, previewImage, modelMenuOpen, closeAiIntake]);

  // 订阅流式进度事件(按 request_id 过滤,关窗再开可续接)
  useEffect(() => {
    if (!generating || !requestId) return;
    let unlisten: (() => void) | null = null;
    let cancelled = false;
    (async () => {
      try {
        const { listen } = await import('@tauri-apps/api/event');
        const fn = await listen<{ request_id: string; delta?: string }>(
          'ai-request-progress',
          (event) => {
            if (cancelled) return;
            if (event.payload.request_id !== requestId) return;
            if (event.payload.delta) {
              setProgressText((prev) => (prev + event.payload.delta!).slice(-400));
              setGeneratedChars((c) => c + event.payload.delta!.length);
            }
          },
        );
        if (cancelled) fn();
        else unlisten = fn;
      } catch {
        // 测试/Web 环境无事件,静默
      }
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [generating, requestId]);

  // 导入本地路径列表(桌面端 chooseFiles 与原生拖放共用)
  const ingestFilePaths = useCallback(
    async (paths: string[]) => {
      const docsToAdd: PreparedIntakeDoc[] = [];
      const imgsToAdd: PreparedIntakeImage[] = [];
      const errors: string[] = [];

      for (const p of paths) {
        const kind = classifyIntakeFile(p);
        if (!kind) {
          errors.push(`暂不支持该文件格式：${p.split(/[\\/]/).pop() ?? p}`);
          continue;
        }
        try {
          const bytes = await getRepositories().platform.readFileBytes(p);
          if (kind === 'doc') {
            docsToAdd.push(decodeMarkdownBytes(bytes, p));
          } else {
            imgsToAdd.push(await prepareImageFromBytes(bytes, p));
          }
        } catch (err) {
          errors.push(errMessage(err));
        }
      }

      if (docsToAdd.length > 0) {
        const res = addDocuments(docsToAdd);
        if (res.skippedReason) toast.warning(res.skippedReason);
        const stripped = docsToAdd.reduce((sum, d) => sum + d.strippedInlineImages, 0);
        if (stripped > 0) {
          toast.info(`已自动略去文档中 ${stripped} 处内嵌图片数据`);
        }
      }
      if (imgsToAdd.length > 0) {
        const res = addImages(imgsToAdd);
        if (res.skippedReason) toast.warning(res.skippedReason);
      }
      if (errors.length > 0) {
        toast.error(errors[0]);
      }
    },
    [addDocuments, addImages],
  );

  // Tauri 原生文件拖放监听(仅弹窗打开时激活)
  useEffect(() => {
    if (!aiIntakeOpen) return;
    let active = true;
    let unlisten: (() => void) | null = null;
    getRepositories()
      .platform.onFileDrop((ev) => {
        if (!active || ev.paths.length === 0) return;
        void ingestFilePaths(ev.paths);
      })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      })
      .catch(() => {});
    return () => {
      active = false;
      unlisten?.();
    };
  }, [aiIntakeOpen, ingestFilePaths]);

  // Web/测试环境 File 对象导入
  const ingestBrowserFiles = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files);
      const docsToAdd: PreparedIntakeDoc[] = [];
      const imgsToAdd: PreparedIntakeImage[] = [];
      const errors: string[] = [];

      for (const file of list) {
        const kind = file.type.startsWith('image/')
          ? 'image'
          : classifyIntakeFile(file.name);
        if (!kind) {
          errors.push(`暂不支持该文件格式：${file.name}`);
          continue;
        }
        try {
          if (kind === 'doc') {
            const buf = await file.arrayBuffer();
            docsToAdd.push(decodeMarkdownBytes(new Uint8Array(buf), file.name));
          } else {
            imgsToAdd.push(await prepareImageFromBlob(file, file.name));
          }
        } catch (err) {
          errors.push(errMessage(err));
        }
      }

      if (docsToAdd.length > 0) {
        const res = addDocuments(docsToAdd);
        if (res.skippedReason) toast.warning(res.skippedReason);
      }
      if (imgsToAdd.length > 0) {
        const res = addImages(imgsToAdd);
        if (res.skippedReason) toast.warning(res.skippedReason);
      }
      if (errors.length > 0) {
        toast.error(errors[0]);
      }
    },
    [addDocuments, addImages],
  );

  const handlePickDocs = async () => {
    if (documents.length >= INTAKE_MAX_DOCS) {
      toast.warning(`单次最多附加 ${INTAKE_MAX_DOCS} 个文档`);
      return;
    }
    if (getRepositories().platform.kind === 'desktop') {
      try {
        const paths = await getRepositories().platform.chooseFiles({
          multiple: true,
          filters: [{ name: 'Markdown / 文本', extensions: [...INTAKE_DOC_EXTENSIONS] }],
        });
        if (paths.length > 0) await ingestFilePaths(paths);
      } catch (err) {
        toast.error(errMessage(err));
      }
    } else {
      docInputRef.current?.click();
    }
  };

  const handlePickImages = async () => {
    if (images.length >= INTAKE_MAX_IMAGES) {
      toast.warning(`单次最多附加 ${INTAKE_MAX_IMAGES} 张图片`);
      return;
    }
    if (getRepositories().platform.kind === 'desktop') {
      try {
        const paths = await getRepositories().platform.chooseFiles({
          multiple: true,
          filters: [{ name: '图片', extensions: [...INTAKE_IMAGE_EXTENSIONS] }],
        });
        if (paths.length > 0) await ingestFilePaths(paths);
      } catch (err) {
        toast.error(errMessage(err));
      }
    } else {
      imgInputRef.current?.click();
    }
  };

  // 弹窗内任意位置 Ctrl+V 粘贴截图
  const handlePaste = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const pastedImages: File[] = [];
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) pastedImages.push(f);
      }
    }
    if (pastedImages.length === 0) return;
    e.preventDefault();
    const prepared: PreparedIntakeImage[] = [];
    for (let i = 0; i < pastedImages.length; i++) {
      try {
        const name = pastedImages[i].name || `剪贴板截图_${Date.now()}_${i + 1}.png`;
        prepared.push(await prepareImageFromBlob(pastedImages[i], name));
      } catch (err) {
        toast.error(errMessage(err));
      }
    }
    if (prepared.length > 0) {
      const res = addImages(prepared);
      if (res.added > 0) toast.success(`已粘贴 ${res.added} 张图片`);
      if (res.skippedReason) toast.warning(res.skippedReason);
    }
  };

  const handleGenerate = async () => {
    if (!hasAnyInput || generating) return;
    if (totalTextChars > INTAKE_MAX_TEXT_CHARS) {
      toast.error(`文本与文档总字数超过 ${INTAKE_MAX_TEXT_CHARS} 字上限，请精简后重试`);
      return;
    }
    setProgressText('');
    setGeneratedChars(0);
    await runIntake(activeRootTitles);
    if (useIntakeStore.getState().status === 'done') {
      setInputCollapsed(true);
    }
  };

  const handleCancel = async () => {
    if (!requestId) return;
    useIntakeStore.getState().fail('已取消', 'cancelled');
    try {
      await getRepositories().ai.cancelRequest(requestId);
    } catch {
      // 忽略晚到取消错误
    }
  };

  const selectedSummary = useMemo(() => {
    let rootCount = 0;
    let subCount = 0;
    for (const t of tasks) {
      if (!t.selected || !t.title.trim()) continue;
      rootCount += 1;
      subCount += t.subtasks.filter((s) => s.selected && s.title.trim()).length;
    }
    return { rootCount, subCount };
  }, [tasks]);

  const allSelected = tasks.length > 0 && tasks.every((t) => t.selected);

  const duplicateReasonOf = (task: DraftIntakeTask, idx: number): string | null => {
    const key = task.title.trim().toLowerCase();
    if (!key) return null;
    if (existingLowerSet.has(key)) return '与已有未完成任务同名';
    if (tasks.some((other, i) => i !== idx && other.title.trim().toLowerCase() === key)) {
      return '与本批其他任务同名';
    }
    return null;
  };

  const handleApply = async () => {
    if (!proposalId || applying) return;
    const payload = buildApplyPayload(tasks);
    if (payload.length === 0) return;

    setApplying(true);
    try {
      const result = await getRepositories().ai.applyIntake(proposalId, operationId, payload);
      const rootIds = result.created_root_ids;
      const rootTotal = rootIds.length;
      const subTotal = result.created_subtask_ids.length;

      resetAll();
      setInputCollapsed(false);
      closeAiIntake();

      invalidateTasks(queryClient);
      invalidateTask(queryClient);
      invalidateTags(queryClient);
      invalidateDashboardStats(queryClient);

      if (result.already_applied) {
        toast.success('本次整理此前已创建，未重复添加');
      } else {
        const msg =
          subTotal > 0
            ? `已创建 ${rootTotal} 个主任务和 ${subTotal} 个子任务`
            : `已创建 ${rootTotal} 个任务`;
        toast.success(msg, {
          duration: 8000,
          action:
            rootIds.length > 0
              ? {
                  label: '撤销',
                  onClick: () => {
                    void (async () => {
                      try {
                        const taskRepo = getRepositories().tasks;
                        for (const id of rootIds) {
                          await taskRepo.delete(id);
                        }
                        invalidateTasks(queryClient);
                        invalidateTask(queryClient);
                        invalidateTags(queryClient);
                        invalidateDashboardStats(queryClient);
                        toast.success('已撤销本次导入的任务');
                      } catch (e) {
                        toast.error(errMessage(e));
                      }
                    })();
                  },
                }
              : undefined,
        });
      }
    } catch (e) {
      if (isAiError(e)) {
        toast.error(e.message);
      } else {
        toast.error(errMessage(e));
      }
    } finally {
      setApplying(false);
    }
  };

  const openModelMenu = () => {
    setModelMenuPos(calcPopoverPos(modelBtnRef.current, 240, 220));
    setModelMenuOpen((o) => !o);
  };

  return (
    <AnimatePresence>
      {aiIntakeOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.1, ease: 'easeOut' }}
          role="dialog"
          aria-modal="true"
          aria-label="AI 任务收集与整理"
          data-testid="ai-intake-dialog"
          className="fixed inset-0 bg-[var(--scrim)] z-[160] flex items-center justify-center p-4"
          onClick={() => closeAiIntake()}
        >
          <motion.div
            ref={dialogRef}
            initial={{ opacity: 0, scale: 0.985, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.985, y: 6 }}
            transition={{ duration: 0.12, ease: [0.23, 1, 0.32, 1] }}
            onClick={(e) => e.stopPropagation()}
            onPaste={handlePaste}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragOver(true);
            }}
            onDragLeave={(e) => {
              if (!dialogRef.current?.contains(e.relatedTarget as Node | null)) {
                setIsDragOver(false);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragOver(false);
              if (getRepositories().platform.kind !== 'desktop' && e.dataTransfer?.files?.length) {
                void ingestBrowserFiles(e.dataTransfer.files);
              }
            }}
            className={dialogSurface(
              isGlass,
              cn(
                'w-full max-w-[780px] max-h-[86vh] rounded-2xl flex flex-col overflow-hidden transition-shadow',
                isDragOver && 'ring-2 ring-[var(--action-primary)]',
              ),
            )}
          >
            {/* 头部:标题 + 临时模型切换 + 取消/关闭 */}
            <div className="shrink-0 flex items-center gap-2.5 px-4 py-3 border-b border-[var(--line-hairline)]">
              <span className="w-7 h-7 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-ink)] flex items-center justify-center shrink-0">
                <Sparkles size={14} />
              </span>
              <div className="flex-1 min-w-0">
                <h2 className="text-[14px] font-semibold text-[var(--ink-primary)] truncate">
                  AI 任务收集与整理
                </h2>
                <p className="text-[11px] text-[var(--ink-tertiary)] truncate">
                  支持自由文本、Markdown 文档与截图/图片，自动整理为主任务与子任务
                </p>
              </div>

              {/* 会话级模型选择 */}
              {availableModels.length > 0 ? (
                <button
                  ref={modelBtnRef}
                  type="button"
                  onClick={openModelMenu}
                  disabled={generating}
                  data-testid="ai-intake-model-select"
                  className="inline-flex items-center gap-1.5 text-[11.5px] px-2.5 py-1 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-recessed)]/70 hover:border-[var(--line-strong)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] disabled:opacity-50 max-w-[200px] transition-colors cursor-pointer"
                  title="仅本次整理临时切换模型，不修改全局默认模型"
                >
                  <Cpu size={12} className="shrink-0 text-[var(--accent-ink)]" />
                  <span className="truncate">{activeModelLabel}</span>
                  <ChevronDown size={11} className="shrink-0 opacity-70" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    closeAiIntake();
                    navigate('/settings');
                  }}
                  className="inline-flex items-center gap-1 text-[11.5px] px-2.5 py-1 rounded-lg bg-[var(--signal-warning-soft)] text-[var(--signal-warning)] hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <Settings size={11.5} />
                  <span>配置 AI 模型</span>
                </button>
              )}

              {generating && (
                <button
                  type="button"
                  onClick={handleCancel}
                  className="text-[11.5px] px-2.5 py-1 rounded-lg text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors cursor-pointer"
                >
                  取消分析
                </button>
              )}

              <button
                type="button"
                onClick={closeAiIntake}
                title={generating ? '关闭弹窗（分析将在后台继续）' : '关闭'}
                aria-label="关闭弹窗"
                className="w-7 h-7 flex items-center justify-center rounded-lg text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
              >
                <X size={15} />
              </button>
            </div>

            {/* 模型下拉菜单(Portal) */}
            {modelMenuOpen && (
              <Portal>
                <div
                  className="fixed inset-0 z-[260]"
                  onClick={() => setModelMenuOpen(false)}
                  aria-hidden="true"
                />
                <div
                  className={cn(
                    'fixed z-[270] w-[240px] max-h-[240px] overflow-y-auto scroll-popover rounded-xl p-1',
                    menuSurface(),
                  )}
                  style={modelMenuPos}
                >
                  <p className="px-2.5 py-1 text-[10.5px] text-[var(--ink-tertiary)]">
                    仅影响本次整理（图片需选择视觉模型）
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedModelEntryId(null);
                      setModelMenuOpen(false);
                    }}
                    className={cn(
                      'w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[12px] text-left transition-colors cursor-pointer',
                      selectedModelEntryId === null
                        ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                        : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)]',
                    )}
                  >
                    <span className="flex-1 truncate">跟随全局默认模型</span>
                    {selectedModelEntryId === null && (
                      <Check size={11.5} className="text-[var(--accent-ink)] shrink-0" />
                    )}
                  </button>
                  <div className="my-1 border-t border-[var(--line-hairline)]" />
                  {availableModels.map(({ model, connection }) => {
                    const active = selectedModelEntryId === model.id;
                    return (
                      <button
                        key={model.id}
                        type="button"
                        onClick={() => {
                          setSelectedModelEntryId(model.id);
                          setModelMenuOpen(false);
                        }}
                        className={cn(
                          'w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[12px] text-left transition-colors cursor-pointer',
                          active
                            ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                            : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)]',
                        )}
                      >
                        <div className="flex-1 min-w-0">
                          <div className="truncate">{model.display_name || model.model_id}</div>
                          <div className="text-[10.5px] text-[var(--ink-tertiary)] truncate">
                            {connection?.name}
                          </div>
                        </div>
                        {active && <Check size={11.5} className="text-[var(--accent-ink)] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </Portal>
            )}

            {/* 隐藏文件输入框(非桌面端/测试兜底) */}
            <input
              ref={docInputRef}
              type="file"
              accept=".md,.markdown,.txt,text/markdown,text/plain"
              multiple
              hidden
              data-testid="ai-intake-doc-input"
              onChange={(e) => {
                if (e.target.files?.length) void ingestBrowserFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={imgInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/bmp,image/gif"
              multiple
              hidden
              data-testid="ai-intake-image-input"
              onChange={(e) => {
                if (e.target.files?.length) void ingestBrowserFiles(e.target.files);
                e.target.value = '';
              }}
            />

            {/* 主体滚动区 */}
            <div className="flex-1 min-h-0 overflow-y-auto scroll-page px-4 py-3.5 space-y-3.5">
              {/* 输入区(产出结果后支持折叠节省空间) */}
              <div className="rounded-xl border border-[var(--line-subtle)] bg-[var(--surface-recessed)]/45 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--ink-primary)]">
                    <span>原始输入</span>
                    <span
                      className={cn(
                        'text-[11px] font-normal tabular-nums',
                        totalTextChars > INTAKE_MAX_TEXT_CHARS
                          ? 'text-[var(--signal-danger)]'
                          : 'text-[var(--ink-tertiary)]',
                      )}
                    >
                      {totalTextChars} / {INTAKE_MAX_TEXT_CHARS} 字
                      {documents.length > 0 && ` · ${documents.length} 文档`}
                      {images.length > 0 && ` · ${images.length} 图片`}
                    </span>
                  </div>
                  {showResults && (
                    <button
                      type="button"
                      onClick={() => setInputCollapsed((c) => !c)}
                      className="inline-flex items-center gap-1 text-[11.5px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
                    >
                      {inputCollapsed ? (
                        <>
                          <ChevronDown size={13} />
                          <span>展开编辑输入</span>
                        </>
                      ) : (
                        <>
                          <ChevronUp size={13} />
                          <span>收起输入区</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {!inputCollapsed && (
                  <>
                    <textarea
                      value={rawText}
                      onChange={(e) => setRawText(e.target.value)}
                      disabled={generating}
                      rows={showResults ? 3 : 5}
                      data-testid="ai-intake-textarea"
                      placeholder="粘贴会议纪要、聊天记录、需求描述或脑暴想法…&#10;支持直接 Ctrl+V 粘贴截图，或拖入 .md 文档与图片"
                      className="w-full text-[13px] leading-relaxed px-3 py-2 rounded-lg border border-[var(--line-hairline)] bg-[var(--surface-elevated)] outline-none focus:border-[var(--line-strong)] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] resize-y disabled:opacity-60 transition-colors"
                    />

                    {/* 附加 Markdown 文档筹码 */}
                    {documents.length > 0 && (
                      <div className="flex flex-wrap gap-1.5" data-testid="ai-intake-doc-list">
                        {documents.map((doc) => (
                          <span
                            key={doc.id}
                            className="inline-flex items-center gap-1.5 text-[11.5px] px-2 py-1 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] max-w-[260px]"
                          >
                            <FileText size={12} className="text-[var(--accent-ink)] shrink-0" />
                            <span className="truncate font-medium text-[var(--ink-primary)]">
                              {doc.name}
                            </span>
                            <span className="text-[10.5px] text-[var(--ink-tertiary)] tabular-nums shrink-0">
                              {doc.charCount} 字
                            </span>
                            {!generating && (
                              <button
                                type="button"
                                onClick={() => removeDocument(doc.id)}
                                aria-label={`移除文档 ${doc.name}`}
                                className="text-[var(--ink-tertiary)] hover:text-[var(--signal-danger)] transition-colors cursor-pointer shrink-0"
                              >
                                <X size={11.5} />
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* 附加图片缩略图条 */}
                    {images.length > 0 && (
                      <div className="flex flex-wrap gap-2" data-testid="ai-intake-image-list">
                        {images.map((img) => (
                          <div
                            key={img.id}
                            className="group relative w-[76px] rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() => setPreviewImage(img)}
                              className="block w-full h-[58px] overflow-hidden cursor-pointer"
                              title={`点击查看大图：${img.name}`}
                            >
                              <img
                                src={img.dataUrl}
                                alt={img.name}
                                className="w-full h-full object-cover"
                              />
                            </button>
                            <div className="px-1.5 py-0.5 text-[10px] text-[var(--ink-tertiary)] truncate tabular-nums">
                              {formatBytesShort(img.sizeBytes)}
                            </div>
                            {!generating && (
                              <button
                                type="button"
                                onClick={() => removeImage(img.id)}
                                aria-label={`移除图片 ${img.name}`}
                                className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[var(--surface-overlay-solid)] text-[var(--ink-primary)] border border-[var(--line-subtle)] flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-[var(--signal-danger)] transition-opacity cursor-pointer"
                              >
                                <X size={10} />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* 操作栏:导入 MD + 添加图片 + 补充要求 + 生成 */}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handlePickDocs}
                        disabled={generating || documents.length >= INTAKE_MAX_DOCS}
                        data-testid="ai-intake-add-doc"
                        className="inline-flex items-center gap-1.5 text-[12px] px-2.5 py-1.5 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:border-[var(--line-strong)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      >
                        <FileText size={13} />
                        <span>导入 Markdown</span>
                      </button>
                      <button
                        type="button"
                        onClick={handlePickImages}
                        disabled={generating || images.length >= INTAKE_MAX_IMAGES}
                        data-testid="ai-intake-add-image"
                        className="inline-flex items-center gap-1.5 text-[12px] px-2.5 py-1.5 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:border-[var(--line-strong)] disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      >
                        <ImagePlus size={13} />
                        <span>添加图片</span>
                      </button>
                      <BatchTagMenuButton
                        value={batchTagId}
                        flatTags={flatTags}
                        onChange={setBatchTagId}
                        disabled={generating}
                        testId="ai-intake-batch-tag"
                      />
                      <input
                        value={userNote}
                        onChange={(e) => setUserNote(e.target.value)}
                        disabled={generating}
                        maxLength={200}
                        placeholder="整理要求（可选，例如：拆细一点 / 优先标注高优）"
                        className="flex-1 min-w-[180px] text-[12px] px-2.5 py-1.5 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] outline-none focus:border-[var(--line-strong)] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] disabled:opacity-60 transition-colors"
                      />
                      <button
                        type="button"
                        onClick={handleGenerate}
                        disabled={!hasAnyInput || generating || totalTextChars > INTAKE_MAX_TEXT_CHARS}
                        data-testid="ai-intake-generate"
                        className="shrink-0 inline-flex items-center gap-1.5 text-[12px] font-medium px-3.5 py-1.5 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors pressable cursor-pointer"
                      >
                        {generating ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : tasks.length > 0 ? (
                          <RefreshCw size={12.5} />
                        ) : (
                          <Sparkles size={13} />
                        )}
                        <span>{generating ? '分析中…' : tasks.length > 0 ? '重新分析' : '开始分析'}</span>
                      </button>
                    </div>

                    <p className="flex items-start gap-1.5 text-[11px] text-[var(--ink-tertiary)] leading-relaxed">
                      <Info size={11.5} className="mt-0.5 shrink-0" />
                      <span>
                        将发送：输入文本、附加 Markdown 文档与图片及本地日期；不会发送已有任务或标签，图片仅用于本次推理，不写入数据库或调用日志。
                      </span>
                    </p>
                  </>
                )}
              </div>

              {/* 流式分析进度 */}
              {generating && (
                <div
                  className="rounded-xl bg-[var(--surface-recessed)]/70 border border-[var(--line-hairline)] px-3.5 py-3 space-y-1.5"
                  data-testid="ai-intake-progress"
                >
                  <div className="flex items-center gap-2 text-[12px] text-[var(--ink-secondary)] tabular-nums">
                    <Loader2 size={13} className="animate-spin text-[var(--accent-ink)] shrink-0" />
                    <span>
                      已等待 {elapsed} 秒 ·{' '}
                      {generatedChars > 0
                        ? `已接收 ${generatedChars} 字`
                        : images.length > 0
                          ? '正在识别图片并整理任务结构…（可关闭弹窗，分析将在后台继续）'
                          : '等待模型响应…（可关闭弹窗，分析将在后台继续）'}
                    </span>
                  </div>
                  {progressText && (
                    <div className="text-[11px] text-[var(--ink-tertiary)] font-mono break-all max-h-20 overflow-hidden">
                      {progressText}
                    </div>
                  )}
                </div>
              )}

              {/* 错误提示(带快捷恢复动作,保留已有预览) */}
              {status === 'error' && error && (
                <div
                  className="rounded-xl bg-[var(--signal-danger-soft)] px-3.5 py-2.5 space-y-2 text-[12px] text-[var(--signal-danger)]"
                  data-testid="ai-intake-error"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle size={13.5} className="mt-0.5 shrink-0" />
                    <span className="flex-1 leading-relaxed">{error}</span>
                  </div>
                  {errorCode === 'unsupported' && images.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pl-5">
                      {availableModels.length > 1 && (
                        <button
                          type="button"
                          onClick={openModelMenu}
                          className="text-[11.5px] font-medium px-2.5 py-1 rounded-md bg-[var(--surface-elevated)] text-[var(--ink-primary)] border border-[var(--line-subtle)] hover:border-[var(--line-strong)] transition-colors cursor-pointer"
                        >
                          切换视觉模型
                        </button>
                      )}
                      {totalTextChars > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            clearImages();
                            void handleGenerate();
                          }}
                          className="text-[11.5px] font-medium px-2.5 py-1 rounded-md bg-[var(--surface-elevated)] text-[var(--ink-primary)] border border-[var(--line-subtle)] hover:border-[var(--line-strong)] transition-colors cursor-pointer"
                        >
                          移除图片并仅分析文本
                        </button>
                      )}
                    </div>
                  )}
                  {errorCode === 'config_missing' && (
                    <div className="pl-5">
                      <button
                        type="button"
                        onClick={() => {
                          closeAiIntake();
                          navigate('/settings');
                        }}
                        className="text-[11.5px] font-medium px-2.5 py-1 rounded-md bg-[var(--surface-elevated)] text-[var(--ink-primary)] border border-[var(--line-subtle)] hover:border-[var(--line-strong)] transition-colors cursor-pointer"
                      >
                        前往设置配置 AI 模型
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 假设提醒 */}
              {showResults && assumptions.length > 0 && (
                <div className="rounded-xl border-l-2 border-[var(--signal-warning)] bg-[var(--signal-warning-soft)] px-3.5 py-2.5 space-y-1">
                  <p className="text-[11.5px] font-medium text-[var(--signal-warning)]">
                    分析整理时做了以下假设，请确认：
                  </p>
                  {assumptions.map((a, i) => (
                    <p key={i} className="text-[12px] text-[var(--ink-secondary)] leading-relaxed">
                      · {a}
                    </p>
                  ))}
                </div>
              )}

              {/* 树形预览列表 */}
              {showResults && (
                <div className="space-y-2.5" data-testid="ai-intake-preview">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-[12px] font-medium text-[var(--ink-primary)]">
                      <span>整理结果（{tasks.length} 组任务）</span>
                      {modelSnapshot && (
                        <span className="text-[11px] font-normal text-[var(--ink-tertiary)]">
                          {modelSnapshot}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <BatchTagMenuButton
                        value={batchTagId}
                        flatTags={flatTags}
                        onChange={setBatchTagId}
                        compact
                        testId="ai-intake-preview-batch-tag"
                      />
                      <button
                        type="button"
                        onClick={() => toggleAllTasks(!allSelected)}
                        className="text-[11.5px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
                      >
                        {allSelected ? '取消全选' : '全选'}
                      </button>
                      <span className="text-[var(--line-strong)]">·</span>
                      <button
                        type="button"
                        onClick={() => {
                          clearProposal();
                          setInputCollapsed(false);
                        }}
                        className="text-[11.5px] text-[var(--ink-tertiary)] hover:text-[var(--signal-danger)] transition-colors cursor-pointer"
                      >
                        清空预览
                      </button>
                    </div>
                  </div>

                  {tasks.map((task, idx) => {
                    const dup = duplicateReasonOf(task, idx);
                    return (
                      <div
                        key={task.key}
                        data-testid={`ai-intake-task-${idx}`}
                        className={cn(
                          'rounded-xl border p-3 space-y-2 transition-colors',
                          task.selected
                            ? 'border-[var(--line-strong)] bg-[var(--task-card-bg)] shadow-[var(--card-shadow)]'
                            : 'border-[var(--line-hairline)] bg-[var(--surface-recessed)]/35 opacity-60',
                        )}
                      >
                        {/* 主任务标题行 */}
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => toggleTask(task.key)}
                            aria-label={task.selected ? '取消勾选主任务' : '勾选主任务'}
                            className={cn(
                              'w-[16px] h-[16px] rounded border-[1.5px] flex items-center justify-center shrink-0 transition-colors cursor-pointer',
                              task.selected
                                ? 'bg-[var(--action-primary)] border-[var(--action-primary)] text-[var(--action-primary-ink)]'
                                : 'border-[var(--line-strong)] hover:border-[var(--ink-primary)]',
                            )}
                          >
                            {task.selected && <Check size={10} strokeWidth={3} />}
                          </button>
                          <input
                            value={task.title}
                            onChange={(e) => updateTask(task.key, { title: e.target.value })}
                            placeholder="主任务标题"
                            className="flex-1 min-w-0 text-[13.5px] font-medium bg-transparent outline-none text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
                          />
                          {dup && (
                            <span
                              title={dup}
                              className="shrink-0 text-[10.5px] px-1.5 py-0.5 rounded-md bg-[var(--signal-warning-soft)] text-[var(--signal-warning)]"
                            >
                              同名
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => removeTask(task.key)}
                            title="移除此任务"
                            aria-label="移除此任务"
                            className="p-1 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors cursor-pointer shrink-0"
                          >
                            <Trash2 size={12.5} />
                          </button>
                        </div>

                        {/* 元数据编辑行 */}
                        <div className="flex flex-wrap items-center gap-1.5 pl-6">
                          <PriorityMenuButton
                            value={task.priority}
                            onChange={(priority) => updateTask(task.key, { priority })}
                          />
                          <DatePicker
                            value={task.due_date ?? ''}
                            onChange={(val) => updateTask(task.key, { due_date: val || null })}
                            iconOnly="label"
                            showTime
                            placeholder="截止日期"
                          />
                          <TagMenuButton
                            selectedTagIds={task.tag_ids}
                            flatTags={flatTags}
                            onToggleTag={(tid) => toggleTaskTag(task.key, tid)}
                          />
                          {!task.showDescription && (
                            <button
                              type="button"
                              onClick={() => updateTask(task.key, { showDescription: true })}
                              className="text-[11px] px-1.5 py-0.5 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                            >
                              + 备注
                            </button>
                          )}
                          {task.tag_ids.map((tid) => {
                            const tag = tagById.get(tid);
                            if (!tag) return null;
                            return (
                              <span
                                key={tid}
                                className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-md bg-[var(--surface-recessed)] text-[var(--ink-secondary)]"
                              >
                                <span
                                  className="w-[6px] h-[6px] rounded-full shrink-0"
                                  style={{ backgroundColor: tag.color }}
                                />
                                <span>{tag.name}</span>
                                <button
                                  type="button"
                                  onClick={() => toggleTaskTag(task.key, tid)}
                                  aria-label={`移除标签 ${tag.name}`}
                                  className="text-[var(--ink-muted)] hover:text-[var(--signal-danger)] cursor-pointer"
                                >
                                  <X size={10} />
                                </button>
                              </span>
                            );
                          })}
                        </div>

                        {/* 主任务描述 */}
                        {task.showDescription && (
                          <div className="pl-6">
                            <textarea
                              value={task.description}
                              onChange={(e) => updateTask(task.key, { description: e.target.value })}
                              placeholder="任务说明 / 背景补充（可选）"
                              rows={task.description ? 2 : 1}
                              className="w-full text-[12px] px-2.5 py-1.5 rounded-lg border border-[var(--line-hairline)] bg-[var(--surface-recessed)]/45 outline-none focus:border-[var(--line-strong)] text-[var(--ink-secondary)] placeholder:text-[var(--ink-muted)] resize-y"
                            />
                          </div>
                        )}

                        {/* 子任务列表 */}
                        {task.subtasks.length > 0 && (
                          <div className="pl-6 pt-1 space-y-1.5">
                            <div className="border-l-2 border-[var(--line-subtask)] pl-3 space-y-1.5">
                              {task.subtasks.map((sub, sIdx) => (
                                <div
                                  key={sub.key}
                                  data-testid={`ai-intake-subtask-${idx}-${sIdx}`}
                                  className={cn(
                                    'rounded-lg border px-2.5 py-1.5 space-y-1 transition-colors',
                                    sub.selected && task.selected
                                      ? 'border-[var(--line-hairline)] bg-[var(--surface-recessed)]/50'
                                      : 'border-transparent bg-transparent opacity-55',
                                  )}
                                >
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => toggleSubtask(task.key, sub.key)}
                                      aria-label={sub.selected ? '取消勾选子任务' : '勾选子任务'}
                                      className={cn(
                                        'w-[14px] h-[14px] rounded border-[1.5px] flex items-center justify-center shrink-0 transition-colors cursor-pointer',
                                        sub.selected && task.selected
                                          ? 'bg-[var(--action-primary)] border-[var(--action-primary)] text-[var(--action-primary-ink)]'
                                          : 'border-[var(--line-strong)] hover:border-[var(--ink-primary)]',
                                      )}
                                    >
                                      {sub.selected && task.selected && <Check size={9} strokeWidth={3} />}
                                    </button>
                                    <input
                                      value={sub.title}
                                      onChange={(e) =>
                                        updateSubtask(task.key, sub.key, { title: e.target.value })
                                      }
                                      placeholder="子任务标题"
                                      className="flex-1 min-w-0 text-[12.5px] bg-transparent outline-none text-[var(--ink-subtask)]"
                                    />
                                    <DatePicker
                                      value={sub.due_date ?? ''}
                                      onChange={(val) =>
                                        updateSubtask(task.key, sub.key, { due_date: val || null })
                                      }
                                      iconOnly
                                      showTime
                                    />
                                    <button
                                      type="button"
                                      onClick={() => promoteSubtask(task.key, sub.key)}
                                      title="提升为独立主任务"
                                      aria-label={`将 ${sub.title} 提升为主任务`}
                                      className="p-1 rounded text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer shrink-0"
                                    >
                                      <ArrowUpRight size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => removeSubtask(task.key, sub.key)}
                                      title="移除子任务"
                                      aria-label={`移除子任务 ${sub.title}`}
                                      className="p-1 rounded text-[var(--ink-tertiary)] hover:text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors cursor-pointer shrink-0"
                                    >
                                      <X size={12} />
                                    </button>
                                  </div>
                                  <input
                                    value={sub.instructions}
                                    onChange={(e) =>
                                      updateSubtask(task.key, sub.key, {
                                        instructions: e.target.value,
                                      })
                                    }
                                    placeholder="执行说明（可选）"
                                    className="w-full pl-5 text-[11.5px] bg-transparent outline-none text-[var(--ink-tertiary)] placeholder:text-[var(--ink-muted)]"
                                  />
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 底部采纳操作栏 */}
            {showResults && (
              <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 border-t border-[var(--line-hairline)] bg-[var(--surface-recessed)]/40">
                <span className="text-[12px] text-[var(--ink-secondary)] tabular-nums">
                  本次将创建 <strong>{selectedSummary.rootCount}</strong> 个主任务
                  {selectedSummary.subCount > 0 && (
                    <>
                      、<strong>{selectedSummary.subCount}</strong> 个子任务
                    </>
                  )}
                  <span className="text-[var(--ink-tertiary)]">（来源标记为 AI）</span>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeAiIntake}
                    className="text-[12px] px-3 py-1.5 rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                  >
                    稍后处理
                  </button>
                  <button
                    type="button"
                    onClick={handleApply}
                    disabled={selectedSummary.rootCount === 0 || applying}
                    data-testid="ai-intake-apply"
                    className="inline-flex items-center gap-1.5 text-[12px] font-medium px-4 py-1.5 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors pressable cursor-pointer"
                  >
                    {applying && <Loader2 size={12.5} className="animate-spin" />}
                    <span>采纳并创建</span>
                  </button>
                </div>
              </div>
            )}
          </motion.div>

          {/* 附加图片大图预览(Portal) */}
          {previewImage && (
            <Portal>
              <div
                className="fixed inset-0 z-[290] bg-[var(--scrim)] flex items-center justify-center p-6"
                onClick={() => setPreviewImage(null)}
              >
                <div
                  className={dialogSurface(
                    isGlass,
                    'max-w-[90vw] max-h-[88vh] rounded-2xl overflow-hidden flex flex-col',
                  )}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[var(--line-hairline)]">
                    <span className="text-[12.5px] font-medium text-[var(--ink-primary)] truncate">
                      {previewImage.name}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewImage(null)}
                      className="p-1 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
                    >
                      <X size={15} />
                    </button>
                  </div>
                  <div className="p-3 overflow-auto flex items-center justify-center">
                    <img
                      src={previewImage.dataUrl}
                      alt={previewImage.name}
                      className="max-w-full max-h-[75vh] object-contain rounded-lg"
                    />
                  </div>
                </div>
              </div>
            </Portal>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
