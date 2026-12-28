import { useEffect, useLayoutEffect, useMemo, useCallback, useState, useRef } from 'react';
import { useEditor, EditorContent, BubbleMenu } from '@tiptap/react';
import { Portal } from './Portal';
import { getRepositories } from '../../domain/repositories/current';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import Link from '@tiptap/extension-link';
import Underline from '@tiptap/extension-underline';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Highlight from '@tiptap/extension-highlight';
import TextStyle from '@tiptap/extension-text-style';
import Placeholder from '@tiptap/extension-placeholder';
import { Plugin, PluginKey, TextSelection, NodeSelection, type EditorState } from '@tiptap/pm/state';
import {
  Bold, Italic, Underline as UnderlineIcon, Strikethrough, Heading1, Heading2,
  Heading3, Quote, Code, List, ListOrdered, CheckSquare, Link as LinkIcon,
  ImageIcon, Table as TableIcon, Pilcrow, ChevronDown, ChevronUp,
  ArrowUp, ArrowDown, ArrowLeft, ArrowRight,
  Trash2, SquareSlash, Maximize2, Minimize2,
} from 'lucide-react';
import { cn } from '../../lib/cn';
import { toast } from 'sonner';
import { open as openUrl } from '@tauri-apps/plugin-shell';

export interface RichTextEditorActions {
  openFullscreen: () => void;
}

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  variant?: 'default' | 'sticky';
  /** 可选外部命令句柄（例如详情页标题栏常驻「全屏」按钮触发全屏编辑） */
  actionsRef?: React.MutableRefObject<RichTextEditorActions | null>;
}

import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/** 模块级计数器：粘贴/拖放进行中时阻止 sync 清掉未完成的图片插入 */
let pendingImageInserts = 0;
/** 模块级 ref：让 ProseMirror 粘贴插件能访问 TipTap editor */
let editorForPaste: Editor | null = null;

/** 点击链接用系统浏览器打开（编辑器内 Link 已配置 openOnClick: false，点击由此插件接管） */
const LinkClickHandler = Extension.create({
  name: 'linkClickHandler',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('linkClickHandler'),
        props: {
          handleDOMEvents: {
            click: (_view, event) => {
              const target = event.target as HTMLElement | null;
              const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
              if (!anchor) return false;
              event.preventDefault();
              const href = anchor.getAttribute('href') || '';
              // openUrl 只接受带协议的 URI，裸域名补 https://
              const url = /^(https?|mailto|tel|ftp):/i.test(href) ? href : `https://${href}`;
              openUrl(url).catch((e: unknown) => toast.error(`无法打开链接: ${String(e)}`));
              return true;
            },
          },
        },
      }),
    ];
  },
});

/**
 * Link 扩展剥掉 target="_blank"：
 * WebView2 对 target=_blank 锚点即使 DOM preventDefault 也会在浏览器进程层
 * 额外触发一次系统浏览器激活（实测一次点击开两个标签），去掉 target 后
 * 打开行为完全由 LinkClickHandler 独家负责。
 */
const LinkNoTarget = Link.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      target: { default: null, parseHTML: () => null, renderHTML: () => ({ target: null }) },
    };
  },
});

/**
 * 图片粘贴/拖放处理 — 独立扩展，不干扰 Image 节点的解析和渲染。
 */
const ImagePasteHandler = Extension.create({
  name: 'imagePasteHandler',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('imagePasteHandler'),
        props: {
          handleDOMEvents: {
            dragover(_view, event) {
              if (event.dataTransfer?.types?.includes('Files')) {
                event.preventDefault();
                return true;
              }
              return false;
            },
          },
          handlePaste(_view, event) {
            const items = event.clipboardData?.items;
            if (!items) return false;
            // 收集所有图片文件
            const imageFiles: File[] = [];
            for (const item of Array.from(items)) {
              if (item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) imageFiles.push(file);
              }
            }
            if (imageFiles.length === 0) return false;
            event.preventDefault();
            pendingImageInserts += imageFiles.length;
            for (const file of imageFiles) {
              if (file.size > 2 * 1024 * 1024) {
                toast.warning('图片超过 2MB，可能影响性能');
              }
              const reader = new FileReader();
              reader.onload = () => {
                // 用 insertContentAt（与拖放一致），避免 view.dispatch 的事务冲突
                const ed = editorForPaste;
                if (ed) {
                  ed.chain().focus().insertContentAt(ed.state.selection.from, {
                    type: 'image',
                    attrs: { src: reader.result as string },
                  }).run();
                }
                pendingImageInserts--;
              };
              reader.onerror = () => { pendingImageInserts--; };
              reader.readAsDataURL(file);
            }
            return true;
          },
        },
      }),
    ];
  },
});

/**
 * 选区高亮扩展：当文本选区覆盖图片时，给图片加视觉标记。
 * ProseMirror 只在 NodeSelection 时加 ProseMirror-selectednode，
 * 多图片被文本选区框选时没有反馈，此扩展弥补这一不足。
 */
const ImageSelectionHighlight = Extension.create({
  name: 'imageSelectionHighlight',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('imageSelectionHighlight'),
        state: {
          init(_, state) {
            return computeImageDecos(state);
          },
          apply(tr, oldDecos, _oldState, newState) {
            if (!tr.docChanged && !tr.selectionSet) return oldDecos;
            return computeImageDecos(newState);
          },
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
        },
      }),
    ];
  },
});

function computeImageDecos(state: EditorState): DecorationSet {
  const { from, to } = state.selection;
  // 只在有实际选区范围时处理（非光标、非 NodeSelection）
  if (from === to) return DecorationSet.empty;
  if (state.selection.constructor.name === 'NodeSelection') return DecorationSet.empty;
  const decos: Decoration[] = [];
  state.doc.nodesBetween(from, to, (node: PMNode, pos: number) => {
    if (node.type.name === 'image') {
      decos.push(Decoration.node(pos, pos + node.nodeSize, {
        class: 'img-in-selection',
      }));
    }
    return true;
  });
  return DecorationSet.create(state.doc, decos);
}

function ToolbarButton({
  onClick, active, title, children,
}: {
  onClick: () => void;
  active?: boolean;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      title={title}
      className={cn(
        'w-6.5 h-6.5 flex items-center justify-center rounded-md transition-colors cursor-pointer',
        active
          ? 'text-[var(--ink-primary)] bg-[var(--surface-active)]'
          : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
      )}
    >
      {children}
    </button>
  );
}

function ToolbarDivider() {
  return <div className="w-px h-3.5 bg-[var(--line-hairline)] mx-1" />;
}

/**
 * 安全地将 HTML 内容载入编辑器。
 * ProseMirror 内置的 DOMParser 会丢弃 data: URL 的 <img> 标签，
 * 这里用浏览器 DOMParser 分解 HTML → 文本用 insertContentAt → 图片用 setImage 绕过解析。
 * 纯文本(MCP/CLI 的 agent 任务详情)与行内元素合并为段落插入,不再被丢弃。
 */
function safeSetHTMLContent(editor: ReturnType<typeof useEditor>, html: string) {
  if (!editor) return;
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const body = doc.body;

  // 收集顶层节点
  type ParsedNode = { type: 'p'; html: string } | { type: 'img'; src: string; alt?: string };
  const nodes: ParsedNode[] = [];
  const escapeHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const blockTags = new Set(['p', 'h1', 'h2', 'h3', 'blockquote', 'ul', 'ol', 'pre', 'table']);
  // 行内缓冲:MCP/CLI 写入的详情常为纯文本(文本节点)或行内元素,合并为一个段落,不再被静默丢弃
  let inline = '';
  const flushInline = () => {
    if (inline.trim()) nodes.push({ type: 'p', html: `<p>${inline}</p>` });
    inline = '';
  };
  const appendInlineFragment = (container: Node) => {
    for (const part of Array.from(container.childNodes)) {
      if (part.nodeType === 3) {
        const text = (part.textContent || '').replace(/\r\n?/g, '\n');
        if (text.trim()) inline += escapeHtml(text).replace(/\n/g, '<br>');
      } else if (part.nodeType === 1) {
        const partEl = part as HTMLElement;
        const partTag = partEl.tagName.toLowerCase();
        if (partTag === 'img') {
          const src = partEl.getAttribute('src') || '';
          if (src) {
            flushInline();
            nodes.push({ type: 'img', src, alt: partEl.getAttribute('alt') || undefined });
          }
        } else if (partEl.querySelector('img')) {
          appendInlineFragment(partEl);
        } else {
          inline += partEl.outerHTML;
        }
      }
    }
  };
  for (const child of Array.from(body.childNodes)) {
    if (child.nodeType === 3) {
      const text = (child.textContent || '').replace(/\r\n?/g, '\n');
      if (text.trim()) inline += escapeHtml(text).replace(/\n/g, '<br>');
    } else if (child.nodeType === 1) {
      const el = child as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (tag === 'img') {
        const src = el.getAttribute('src') || '';
        if (src) {
          flushInline();
          nodes.push({ type: 'img', src, alt: el.getAttribute('alt') || undefined });
        }
      } else if (tag === 'p' && el.querySelector('img')) {
        flushInline();
        appendInlineFragment(el);
        flushInline();
      } else if (blockTags.has(tag)) {
        flushInline();
        nodes.push({ type: 'p', html: el.outerHTML });
      } else if (el.querySelector('img')) {
        appendInlineFragment(el);
      } else {
        inline += el.outerHTML;
      }
    }
  }
  flushInline();

  // 逐节点插入（图片绕过 DOMParser）
  editor.commands.clearContent();
  for (const n of nodes) {
    if (n.type === 'p') {
      editor.commands.insertContentAt(editor.state.doc.content.size, n.html, { updateSelection: false });
    } else if (n.type === 'img') {
      const node = editor.schema.nodes.image.create({ src: n.src, alt: n.alt || null });
      editor.view.dispatch(editor.state.tr.insert(editor.state.doc.content.size, node));
    }
  }
  // 清除残留空开头段落
  const first = editor.state.doc.firstChild;
  if (first && first.type.name === 'paragraph' && first.content.size === 0 && editor.state.doc.childCount > 1) {
    editor.view.dispatch(editor.state.tr.delete(0, first.nodeSize));
  }
  // 确保不选中任何节点，光标放文档末尾
  const endSel = TextSelection.create(editor.state.doc, editor.state.doc.content.size);
  editor.view.dispatch(editor.state.tr.setSelection(endSel));
  // 延迟失焦
  requestAnimationFrame(() => {
    editor.view.dom.blur();
  });
}

// ═══════════════════════════════════════════
// 共享的 TipTap 扩展列表
// ═══════════════════════════════════════════
const SHARED_EXTENSIONS = (placeholder: string) => [
  StarterKit.configure({ heading: { levels: [1, 2, 3] }, codeBlock: false }),
  Underline,
  TextStyle,
  Highlight.configure({ multicolor: true }),
  LinkNoTarget.configure({ openOnClick: false, autolink: true, HTMLAttributes: { rel: 'noopener noreferrer nofollow' } }),
  LinkClickHandler,
  Image.configure({ allowBase64: true }),
  ImagePasteHandler,
  ImageSelectionHighlight,
  Table.configure({ resizable: true }),
  TableRow,
  TableCell,
  TableHeader,
  TaskList,
  TaskItem.configure({ nested: false }),
  Placeholder.configure({ placeholder }),
];

const EDITOR_ATTRIBUTES = (extra: string) => cn('max-w-none outline-none', extra);

/** 阅读态长文本柔和折叠阈值（超过此高度且未编辑时柔和渐隐，告别嵌套双滚动条） */
const COLLAPSE_HEIGHT_PX = 220;

// ═══════════════════════════════════════════
// 主编辑器组件
// ═══════════════════════════════════════════
export function RichTextEditor({
  value,
  onChange,
  onBlur,
  placeholder = '添加描述...',
  variant = 'default',
  actionsRef,
}: RichTextEditorProps) {
  // ★ 用 useMemo 稳定扩展列表引用，防止每帧重建编辑器
  const extensions = useMemo(() => SHARED_EXTENSIONS(placeholder), [placeholder]);

  // ★ content 传入 useEditor + useLayoutEffect 双重保障
  const editor = useEditor({
    extensions,
    content: value || '',
    editorProps: {
      attributes: {
        class: EDITOR_ATTRIBUTES(variant === 'sticky' ? 'px-1 py-1.5 min-h-[112px]' : 'px-3.5 py-3 min-h-[76px]'),
      },
    },
    onUpdate: ({ editor: ed }) => {
      const html = ed.getHTML();
      if (html === '<p></p>') {
        onChange('');
      } else {
        onChange(html);
      }
    },
    onBlur: ({ editor: ed }) => {
      // 失焦时清除图片选中（NodeSelection → TextSelection）
      const sel = ed.state.selection;
      if (sel instanceof NodeSelection) {
        const end = sel.from + sel.node.nodeSize;
        ed.view.dispatch(ed.state.tr.setSelection(
          TextSelection.create(ed.state.doc, Math.min(end, ed.state.doc.content.size))
        ));
      }
      onBlur?.();
    },
  });

  // 同步外部 value 变化（任务切换等场景）
  const syncingRef = useRef(false);
  useLayoutEffect(() => {
    if (!editor || syncingRef.current || pendingImageInserts > 0) return;
    const current = editor.getHTML();
    const incoming = value || '';
    if (incoming !== current && incoming !== '<p></p>') {
      syncingRef.current = true;
      safeSetHTMLContent(editor, incoming);
      syncingRef.current = false;
    }
  }, [editor, value]);

  // ── 聚焦编辑态 & 长文本阅读折叠态（绝不用 hover 改变高度，彻底消除闪烁跳动）──
  const [isFocused, setIsFocused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const contentWrapRef = useRef<HTMLDivElement>(null);

  // ── 链接弹窗状态 ──
  const [showLinkDialog, setShowLinkDialog] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkText, setLinkText] = useState('');
  const [linkNeedsText, setLinkNeedsText] = useState(false);

  const openLinkDialog = useCallback(() => {
    if (!editor) return;
    const prevUrl = editor.getAttributes('link').href || '';
    setLinkUrl(prevUrl);
    setLinkNeedsText(editor.state.selection.empty);
    setLinkText('');
    setShowLinkDialog(true);
  }, [editor]);

  const confirmLink = useCallback(() => {
    if (!editor || !linkUrl.trim()) return;
    const url = linkUrl.trim();
    if (linkNeedsText && linkText.trim()) {
      editor.chain().focus().insertContent({ type: 'text', text: linkText.trim() }).run();
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
    setShowLinkDialog(false);
  }, [editor, linkUrl, linkText, linkNeedsText]);

  const removeLink = useCallback(() => {
    editor?.chain().focus().extendMarkRange('link').unsetLink().run();
    setShowLinkDialog(false);
  }, [editor]);

  // ── 表格弹窗状态 ──
  const [showTableDialog, setShowTableDialog] = useState(false);
  const [tableRows, setTableRows] = useState('3');
  const [tableCols, setTableCols] = useState('3');

  const confirmTable = useCallback(() => {
    if (!editor) return;
    const rows = parseInt(tableRows, 10);
    const cols = parseInt(tableCols, 10);
    if (isNaN(rows) || rows < 1 || rows > 20) { toast.error('行数请输入 1~20'); return; }
    if (isNaN(cols) || cols < 1 || cols > 10) { toast.error('列数请输入 1~10'); return; }
    editor.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
    setShowTableDialog(false);
  }, [editor, tableRows, tableCols]);

  // ── 全屏编辑状态 ──
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [fullscreenInitial, setFullscreenInitial] = useState('');

  const openFullscreen = useCallback(() => {
    if (!editor) return;
    setFullscreenInitial(editor.getHTML());
    setIsFullscreen(true);
  }, [editor]);

  useEffect(() => {
    if (!actionsRef) return;
    actionsRef.current = { openFullscreen };
    return () => { actionsRef.current = null; };
  }, [actionsRef, openFullscreen]);

  const toggleHeading = useCallback(() => {
    if (!editor) return;
    if (editor.isActive('heading', { level: 1 })) editor.chain().focus().toggleHeading({ level: 2 }).run();
    else if (editor.isActive('heading', { level: 2 })) editor.chain().focus().toggleHeading({ level: 3 }).run();
    else if (editor.isActive('heading', { level: 3 })) editor.chain().focus().setParagraph().run();
    else editor.chain().focus().toggleHeading({ level: 1 }).run();
  }, [editor]);

  const headingLevel = editor?.isActive('heading', { level: 1 }) ? 1
    : editor?.isActive('heading', { level: 2 }) ? 2
    : editor?.isActive('heading', { level: 3 }) ? 3 : 0;

  const isSticky = variant === 'sticky';
  const containerRef = useRef<HTMLDivElement>(null);

  // 监测内容自然高度，决定阅读态是否需要柔和折叠（仅在 ResizeObserver / rAF 回调内更新）
  useEffect(() => {
    if (isSticky) return;
    const el = contentWrapRef.current;
    if (!el) return;
    const check = () => {
      setIsOverflowing(el.scrollHeight > COLLAPSE_HEIGHT_PX + 12);
    };
    const raf = requestAnimationFrame(check);
    if (typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(raf);
    }
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [isSticky, value, editor]);

  // 同步 editor 到模块级变量，供 ProseMirror 粘贴插件使用
  useEffect(() => { editorForPaste = editor; }, [editor]);

  // 用 ref 保持 editor 引用稳定，避免监听器重复注册
  const editorRef = useRef(editor);
  useEffect(() => { editorRef.current = editor; }, [editor]);

  // ── Tauri 窗口级文件拖放监听（只注册一次）──
  useEffect(() => {
    const promise = getRepositories().platform.onFileDrop(({ paths, position: pos }) => {
      if (!containerRef.current) return;
      // 检查是否在编辑器容器内
      const el = document.elementFromPoint(pos.x, pos.y);
      if (!el || !containerRef.current.contains(el)) return;
      const ed = editorRef.current;
      if (!ed) return;
      for (const p of paths) {
        const ext = p.split('.').pop()?.toLowerCase();
        if (!ext || !['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'].includes(ext)) continue;
        pendingImageInserts++;
        getRepositories().platform.readFileBytes(p).then((bytes) => {
          const mime = ext === 'svg' ? 'image/svg+xml' : `image/${ext === 'jpg' ? 'jpeg' : ext}`;
          let binary = '';
          const chunkSize = 8192;
          for (let i = 0; i < bytes.length; i += chunkSize) {
            binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.length)));
          }
          const base64 = btoa(binary);
          const dataUrl = `data:${mime};base64,${base64}`;
          const coords = { left: pos.x, top: pos.y };
          const pmPos = ed.view.posAtCoords(coords);
          const insertPos = pmPos ? pmPos.pos : ed.state.selection.from;
          ed.chain().focus().insertContentAt(insertPos, {
            type: 'image',
            attrs: { src: dataUrl },
          }).run();
          pendingImageInserts--;
        }).catch((err) => {
          pendingImageInserts--;
          console.error(`[DRAG] readFile error for "${p}":`, err);
          toast.error(`读取文件失败: ${(err as Error)?.message || err}`);
        });
      }
    });
    return () => { promise.then((fn) => fn()); };
  }, []); // 只在挂载/卸载时注册/注销

  if (!editor) return null;

  const showBottomToolbar = isFocused || showLinkDialog || showTableDialog;
  const shouldCollapse = !isSticky && isOverflowing && !expanded && !showBottomToolbar;

  return (
    <div
      ref={containerRef}
      onFocus={() => setIsFocused(true)}
      onBlur={(e) => {
        if (!containerRef.current?.contains(e.relatedTarget as Node | null)) {
          setIsFocused(false);
        }
      }}
      className={cn(
        'flex flex-col border rounded-xl overflow-hidden transition-colors',
        isSticky
          ? (showBottomToolbar
            ? '-mx-2.5 px-1.5 py-1 border-[var(--line-subtle)] bg-black/[0.025] dark:bg-white/[0.045]'
            : '-mx-2.5 px-1.5 py-1 border-transparent bg-transparent hover:bg-black/[0.018] dark:hover:bg-white/[0.025]')
          : (showBottomToolbar
            ? 'border-[var(--line-strong)] bg-[var(--surface-elevated)]'
            : 'border-[var(--line-hairline)] bg-[var(--surface-recessed)]/30 hover:border-[var(--line-subtle)]'),
      )}
    >
      {/* ── 编辑区（自然高度无嵌套内滚；阅读态超长时柔和渐隐折叠） ── */}
      <div
        ref={contentWrapRef}
        className={cn(shouldCollapse && 'max-h-[220px] overflow-hidden')}
        style={
          shouldCollapse
            ? {
                maskImage: 'linear-gradient(to bottom, #000 62%, transparent 100%)',
                WebkitMaskImage: 'linear-gradient(to bottom, #000 62%, transparent 100%)',
              }
            : undefined
        }
      >
        <EditorContent editor={editor} />
      </div>

      {/* ── 长描述阅读态展开 / 收起控件（放在 mask 容器外以保持清晰） ── */}
      {shouldCollapse && (
        <div className="-mt-8 mb-2 relative z-10 flex justify-center pointer-events-none">
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="pointer-events-auto inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[var(--surface-recessed)]/95 backdrop-blur-md border border-[var(--line-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:border-[var(--line-strong)] transition-colors cursor-pointer"
          >
            <span>展开全部</span>
            <ChevronDown size={11.5} />
          </button>
        </div>
      )}
      {!isSticky && isOverflowing && expanded && !showBottomToolbar && (
        <div className="px-3 pb-2 flex justify-end">
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="inline-flex items-center gap-0.5 text-[11px] px-2 py-0.5 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
          >
            <span>收起</span>
            <ChevronUp size={11.5} />
          </button>
        </div>
      )}

      {/* ── 底部轻工具栏（仅点击聚焦编辑时平滑展开，上方正文 0px 位移，鼠标划过 0 闪烁） ── */}
      <div
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-150 ease-out',
          showBottomToolbar ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}
      >
        <div className="overflow-hidden">
          {/* 表格专用行（仅光标在表格内时显示） */}
          {editor.isActive('table') && (
            <div className="flex items-center gap-0.5 px-2 py-1 border-t border-[var(--line-hairline)] bg-[var(--surface-recessed)]/75 flex-wrap">
              <span className="text-[10px] font-semibold text-[var(--ink-secondary)] mr-1 shrink-0">表格</span>
              <ToolbarDivider />
              <ToolbarButton onClick={() => editor.chain().focus().addRowBefore().run()} title="上方插入行"><ArrowUp size={13} /></ToolbarButton>
              <ToolbarButton onClick={() => editor.chain().focus().addRowAfter().run()} title="下方插入行"><ArrowDown size={13} /></ToolbarButton>
              <ToolbarButton onClick={() => editor.chain().focus().addColumnBefore().run()} title="左侧插入列"><ArrowLeft size={13} /></ToolbarButton>
              <ToolbarButton onClick={() => editor.chain().focus().addColumnAfter().run()} title="右侧插入列"><ArrowRight size={13} /></ToolbarButton>
              <ToolbarDivider />
              <ToolbarButton onClick={() => editor.chain().focus().deleteRow().run()} title="删除当前行"><SquareSlash size={13} /><span className="text-[10px] ml-0.5">行</span></ToolbarButton>
              <ToolbarButton onClick={() => editor.chain().focus().deleteColumn().run()} title="删除当前列"><SquareSlash size={13} /><span className="text-[10px] ml-0.5">列</span></ToolbarButton>
              <ToolbarDivider />
              <ToolbarButton onClick={() => editor.chain().focus().deleteTable().run()} title="删除整个表格"><Trash2 size={13} className="text-[var(--signal-danger)]" /></ToolbarButton>
            </div>
          )}

          {/* 精简主格式栏 */}
          <div className="flex items-center gap-0.5 px-2 py-1 border-t border-[var(--line-hairline)] bg-[var(--surface-recessed)]/50 flex-wrap">
            <ToolbarButton onClick={() => editor.chain().focus().toggleBold().run()} active={editor.isActive('bold')} title="粗体 (Ctrl+B)">
              <Bold size={13.5} />
            </ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleItalic().run()} active={editor.isActive('italic')} title="斜体 (Ctrl+I)">
              <Italic size={13.5} />
            </ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleUnderline().run()} active={editor.isActive('underline')} title="下划线 (Ctrl+U)">
              <UnderlineIcon size={13.5} />
            </ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleStrike().run()} active={editor.isActive('strike')} title="删除线">
              <Strikethrough size={13.5} />
            </ToolbarButton>

            <ToolbarDivider />

            <ToolbarButton onClick={toggleHeading} active={headingLevel > 0} title={`标题 ${headingLevel || ''}（点击切换 H1→H2→H3→正文）`}>
              {headingLevel === 1 ? <Heading1 size={13.5} /> : headingLevel === 2 ? <Heading2 size={13.5} /> : headingLevel === 3 ? <Heading3 size={13.5} /> : <Pilcrow size={13.5} />}
            </ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleBlockquote().run()} active={editor.isActive('blockquote')} title="引用">
              <Quote size={13.5} />
            </ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleCode().run()} active={editor.isActive('code')} title="行内代码">
              <Code size={13.5} />
            </ToolbarButton>

            <ToolbarDivider />

            <ToolbarButton onClick={() => editor.chain().focus().toggleBulletList().run()} active={editor.isActive('bulletList')} title="无序列表">
              <List size={13.5} />
            </ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleOrderedList().run()} active={editor.isActive('orderedList')} title="有序列表">
              <ListOrdered size={13.5} />
            </ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().toggleTaskList().run()} active={editor.isActive('taskList')} title="任务列表">
              <CheckSquare size={13.5} />
            </ToolbarButton>

            <ToolbarDivider />

            <ToolbarButton onClick={openLinkDialog} active={editor.isActive('link')} title="链接">
              <LinkIcon size={13.5} />
            </ToolbarButton>
            <ToolbarButton onClick={() => setShowTableDialog(true)} title="插入表格（自定义行列）">
              <TableIcon size={13.5} />
            </ToolbarButton>

            <div className="flex-1" />

            <ToolbarButton onClick={openFullscreen} title="全屏编辑">
              <Maximize2 size={13} />
            </ToolbarButton>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                editor.commands.blur();
                setIsFocused(false);
              }}
              className="ml-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[var(--surface-recessed)] hover:bg-[var(--surface-hover)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
            >
              完成
            </button>
          </div>
        </div>
      </div>

      {/* ── Bubble 菜单（选中文字时浮现）── */}
      <BubbleMenu editor={editor}
        shouldShow={({ editor: ed }) => !('node' in ed.state.selection)}
        tippyOptions={{ duration: 150, placement: 'top' }}
        className="flex items-center gap-0.5 popover-surface border border-[var(--line-subtle)] rounded-lg shadow-[var(--popover-shadow)] px-1 py-1">
        <ToolbarButton onClick={() => editor.chain().focus().toggleBold().run()} active={editor.isActive('bold')} title="粗体"><Bold size={13} /></ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleItalic().run()} active={editor.isActive('italic')} title="斜体"><Italic size={13} /></ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleUnderline().run()} active={editor.isActive('underline')} title="下划线"><UnderlineIcon size={13} /></ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleStrike().run()} active={editor.isActive('strike')} title="删除线"><Strikethrough size={13} /></ToolbarButton>
        <ToolbarDivider />
        <ToolbarButton onClick={openLinkDialog} active={editor.isActive('link')} title="链接"><LinkIcon size={13} /></ToolbarButton>
        <ToolbarButton onClick={() => editor.chain().focus().toggleHighlight().run()} active={editor.isActive('highlight')} title="高亮">
          <span className="text-[11px] font-bold">A</span>
        </ToolbarButton>
      </BubbleMenu>

      {/* ── 链接弹窗 ── */}
      {showLinkDialog && (
        <Portal>
          <div className="fixed inset-0 z-[300] bg-[var(--scrim)] flex items-center justify-center" onClick={() => setShowLinkDialog(false)}>
            <div className="popover-surface border border-[var(--line-subtle)] rounded-2xl shadow-[var(--popover-shadow)] p-5 mx-4 max-w-[380px] w-full" onClick={(e) => e.stopPropagation()}>
              <p className="text-[14px] text-[var(--ink-primary)] mb-4 font-semibold tracking-[-0.01em]">插入链接</p>
              <div className="space-y-3">
                <div>
                  <label className="text-[11px] font-medium text-[var(--ink-secondary)] mb-1 block">链接地址</label>
                  <input autoFocus value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') confirmLink(); if (e.key === 'Escape') setShowLinkDialog(false); }}
                    placeholder="https://..."
                    className="w-full text-[13px] px-3 py-2 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-recessed)] text-[var(--ink-primary)] outline-none focus:border-[var(--line-strong)] placeholder:text-[var(--ink-muted)] transition-colors" />
                </div>
                {linkNeedsText && (
                  <div>
                    <label className="text-[11px] font-medium text-[var(--ink-secondary)] mb-1 block">显示文本</label>
                    <input value={linkText} onChange={(e) => setLinkText(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') confirmLink(); if (e.key === 'Escape') setShowLinkDialog(false); }}
                      placeholder="链接显示的文字"
                      className="w-full text-[13px] px-3 py-2 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-recessed)] text-[var(--ink-primary)] outline-none focus:border-[var(--line-strong)] placeholder:text-[var(--ink-muted)] transition-colors" />
                  </div>
                )}
              </div>
              <div className="flex justify-between items-center mt-5">
                <div>
                  {editor.isActive('link') && (
                    <button onClick={removeLink} className="px-3 py-1.5 rounded-lg text-[12px] text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors">移除链接</button>
                  )}
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setShowLinkDialog(false)} className="px-3.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] transition-colors">取消</button>
                  <button onClick={confirmLink} disabled={!linkUrl.trim()} className="px-3.5 py-1.5 rounded-lg text-[13px] bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors font-medium pressable">确认</button>
                </div>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ── 表格弹窗 ── */}
      {showTableDialog && (
        <Portal>
          <div className="fixed inset-0 z-[300] bg-[var(--scrim)] flex items-center justify-center" onClick={() => setShowTableDialog(false)}>
            <div className="popover-surface border border-[var(--line-subtle)] rounded-2xl shadow-[var(--popover-shadow)] p-5 mx-4 max-w-[300px] w-full" onClick={(e) => e.stopPropagation()}>
              <p className="text-[14px] text-[var(--ink-primary)] mb-4 font-semibold tracking-[-0.01em]">插入表格</p>
              <div className="flex gap-3 mb-5">
                <div className="flex-1">
                  <label className="text-[11px] font-medium text-[var(--ink-secondary)] mb-1 block">行数</label>
                  <input type="number" min={1} max={20} autoFocus value={tableRows} onChange={(e) => setTableRows(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') confirmTable(); if (e.key === 'Escape') setShowTableDialog(false); }}
                    className="w-full text-[13px] px-3 py-2 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-recessed)] text-[var(--ink-primary)] outline-none focus:border-[var(--line-strong)] tabular-nums transition-colors" />
                </div>
                <div className="flex-1">
                  <label className="text-[11px] font-medium text-[var(--ink-secondary)] mb-1 block">列数</label>
                  <input type="number" min={1} max={10} value={tableCols} onChange={(e) => setTableCols(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') confirmTable(); if (e.key === 'Escape') setShowTableDialog(false); }}
                    className="w-full text-[13px] px-3 py-2 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-recessed)] text-[var(--ink-primary)] outline-none focus:border-[var(--line-strong)] tabular-nums transition-colors" />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button onClick={() => setShowTableDialog(false)} className="px-3.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] transition-colors">取消</button>
                <button onClick={confirmTable} className="px-3.5 py-1.5 rounded-lg text-[13px] bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] transition-colors font-medium pressable">插入</button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ── 全屏编辑 Overlay ── */}
      {isFullscreen && (
        <FullscreenEditor
          initialContent={fullscreenInitial}
          placeholder={placeholder}
          onClose={(html) => {
            if (editor && html !== editor.getHTML()) {
              safeSetHTMLContent(editor, html);
              onChange(html || '');
            }
            setIsFullscreen(false);
          }}
        />
      )}
    </div>
  );
}

// ═══════════════════════════════════════════
// 全屏编辑器子组件
// ═══════════════════════════════════════════
function FullscreenEditor({
  initialContent,
  placeholder,
  onClose,
}: {
  initialContent: string;
  placeholder: string;
  onClose: (html: string) => void;
}) {
  const extensions = useMemo(() => SHARED_EXTENSIONS(placeholder), [placeholder]);

  const editor = useEditor({
    extensions,
    editorProps: {
      attributes: {
        class: EDITOR_ATTRIBUTES('editor-fullscreen px-6 py-5 min-h-[60vh]'),
      },
    },
  });

  // 安全载入初始内容
  useLayoutEffect(() => {
    if (editor && initialContent) {
      safeSetHTMLContent(editor, initialContent);
    }
  }, [editor, initialContent]);

  const [showLinkDialog, setShowLinkDialog] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkText, setLinkText] = useState('');
  const [linkNeedsText, setLinkNeedsText] = useState(false);

  const [showTableDialog, setShowTableDialog] = useState(false);
  const [tableRows, setTableRows] = useState('3');
  const [tableCols, setTableCols] = useState('3');

  const openLinkDialog = useCallback(() => {
    if (!editor) return;
    const prevUrl = editor.getAttributes('link').href || '';
    setLinkUrl(prevUrl);
    setLinkNeedsText(editor.state.selection.empty);
    setLinkText('');
    setShowLinkDialog(true);
  }, [editor]);

  const confirmLink = useCallback(() => {
    if (!editor || !linkUrl.trim()) return;
    const url = linkUrl.trim();
    if (linkNeedsText && linkText.trim()) {
      editor.chain().focus().insertContent({ type: 'text', text: linkText.trim() }).run();
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
    setShowLinkDialog(false);
  }, [editor, linkUrl, linkText, linkNeedsText]);

  const confirmTable = useCallback(() => {
    if (!editor) return;
    const rows = parseInt(tableRows, 10);
    const cols = parseInt(tableCols, 10);
    if (isNaN(rows) || rows < 1 || rows > 20) { toast.error('行数请输入 1~20'); return; }
    if (isNaN(cols) || cols < 1 || cols > 10) { toast.error('列数请输入 1~10'); return; }
    editor.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
    setShowTableDialog(false);
  }, [editor, tableRows, tableCols]);

  const toggleHeading = useCallback(() => {
    if (!editor) return;
    if (editor.isActive('heading', { level: 1 })) editor.chain().focus().toggleHeading({ level: 2 }).run();
    else if (editor.isActive('heading', { level: 2 })) editor.chain().focus().toggleHeading({ level: 3 }).run();
    else if (editor.isActive('heading', { level: 3 })) editor.chain().focus().setParagraph().run();
    else editor.chain().focus().toggleHeading({ level: 1 }).run();
  }, [editor]);

  const headingLevel = editor?.isActive('heading', { level: 1 }) ? 1
    : editor?.isActive('heading', { level: 2 }) ? 2
    : editor?.isActive('heading', { level: 3 }) ? 3 : 0;

  const handleClose = useCallback(() => {
    onClose(editor?.getHTML() || '');
  }, [editor, onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') handleClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [handleClose]);

  if (!editor) return null;

  return (
    <Portal>
      <div className="fixed inset-0 z-[250] flex flex-col" style={{ background: 'var(--surface-window)' }}>
        {/* 顶栏 */}
        <div className="flex items-center justify-between px-6 py-2.5 border-b border-[var(--line-hairline)] shrink-0">
          <span className="text-[13px] font-medium text-[var(--ink-primary)] tracking-[-0.01em]">全屏编辑 · 描述</span>
          <button onClick={handleClose}
            className="flex items-center gap-1.5 text-[12px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] px-2.5 py-1.5 rounded-lg hover:bg-[var(--surface-hover)] transition-colors">
            <Minimize2 size={13} />退出全屏
          </button>
        </div>

        {/* 工具栏 */}
        <div className="flex items-center gap-0.5 px-5 py-1.5 border-b border-[var(--line-hairline)] bg-[var(--surface-recessed)]/50 shrink-0">
          <ToolbarButton onClick={() => editor.chain().focus().toggleBold().run()} active={editor.isActive('bold')} title="粗体"><Bold size={14} /></ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().toggleItalic().run()} active={editor.isActive('italic')} title="斜体"><Italic size={14} /></ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().toggleUnderline().run()} active={editor.isActive('underline')} title="下划线"><UnderlineIcon size={14} /></ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().toggleStrike().run()} active={editor.isActive('strike')} title="删除线"><Strikethrough size={14} /></ToolbarButton>
          <ToolbarDivider />
          <ToolbarButton onClick={toggleHeading} active={headingLevel > 0} title="标题">
            {headingLevel === 1 ? <Heading1 size={14} /> : headingLevel === 2 ? <Heading2 size={14} /> : headingLevel === 3 ? <Heading3 size={14} /> : <Pilcrow size={14} />}
          </ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().toggleBlockquote().run()} active={editor.isActive('blockquote')} title="引用"><Quote size={14} /></ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().toggleCode().run()} active={editor.isActive('code')} title="行内代码"><Code size={14} /></ToolbarButton>
          <ToolbarDivider />
          <ToolbarButton onClick={() => editor.chain().focus().toggleBulletList().run()} active={editor.isActive('bulletList')} title="无序列表"><List size={14} /></ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().toggleOrderedList().run()} active={editor.isActive('orderedList')} title="有序列表"><ListOrdered size={14} /></ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().toggleTaskList().run()} active={editor.isActive('taskList')} title="任务列表"><CheckSquare size={14} /></ToolbarButton>
          <ToolbarDivider />
          <ToolbarButton onClick={openLinkDialog} active={editor.isActive('link')} title="链接"><LinkIcon size={14} /></ToolbarButton>
          <ToolbarButton onClick={() => toast.info('直接粘贴图片即可插入，或拖放图片到编辑区')} title="图片"><ImageIcon size={14} /></ToolbarButton>
          <ToolbarButton onClick={() => setShowTableDialog(true)} title="插入表格"><TableIcon size={14} /></ToolbarButton>
        </div>

        {/* 表格工具栏 */}
        {editor.isActive('table') && (
          <div className="flex items-center gap-0.5 px-5 py-1 border-b border-[var(--line-hairline)] bg-[var(--surface-recessed)] shrink-0">
            <span className="text-[10px] font-semibold text-[var(--ink-secondary)] mr-1">表格</span>
            <ToolbarDivider />
            <ToolbarButton onClick={() => editor.chain().focus().addRowBefore().run()} title="上方插入行"><ArrowUp size={13} /></ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().addRowAfter().run()} title="下方插入行"><ArrowDown size={13} /></ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().addColumnBefore().run()} title="左侧插入列"><ArrowLeft size={13} /></ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().addColumnAfter().run()} title="右侧插入列"><ArrowRight size={13} /></ToolbarButton>
            <ToolbarDivider />
            <ToolbarButton onClick={() => editor.chain().focus().deleteRow().run()} title="删除当前行"><SquareSlash size={13} /><span className="text-[10px] ml-0.5">行</span></ToolbarButton>
            <ToolbarButton onClick={() => editor.chain().focus().deleteColumn().run()} title="删除当前列"><SquareSlash size={13} /><span className="text-[10px] ml-0.5">列</span></ToolbarButton>
            <ToolbarDivider />
            <ToolbarButton onClick={() => editor.chain().focus().deleteTable().run()} title="删除整个表格"><Trash2 size={13} className="text-[var(--signal-danger)]" /></ToolbarButton>
          </div>
        )}

        {/* 编辑区 */}
        <div className="flex-1 min-h-0 overflow-y-auto scroll-page">
          <div className="max-w-[760px] mx-auto w-full py-4">
            <EditorContent editor={editor} />
          </div>
        </div>

        {/* BubbleMenu */}
        <BubbleMenu editor={editor}
          shouldShow={({ editor: ed }) => !('node' in ed.state.selection)}
          tippyOptions={{ duration: 150, placement: 'top' }}
          className="flex items-center gap-0.5 popover-surface border border-[var(--line-subtle)] rounded-lg shadow-[var(--popover-shadow)] px-1 py-1">
          <ToolbarButton onClick={() => editor.chain().focus().toggleBold().run()} active={editor.isActive('bold')} title="粗体"><Bold size={13} /></ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().toggleItalic().run()} active={editor.isActive('italic')} title="斜体"><Italic size={13} /></ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().toggleUnderline().run()} active={editor.isActive('underline')} title="下划线"><UnderlineIcon size={13} /></ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().toggleStrike().run()} active={editor.isActive('strike')} title="删除线"><Strikethrough size={13} /></ToolbarButton>
          <ToolbarDivider />
          <ToolbarButton onClick={openLinkDialog} active={editor.isActive('link')} title="链接"><LinkIcon size={13} /></ToolbarButton>
          <ToolbarButton onClick={() => editor.chain().focus().toggleHighlight().run()} active={editor.isActive('highlight')} title="高亮">
            <span className="text-[11px] font-bold">A</span>
          </ToolbarButton>
        </BubbleMenu>
      </div>

      {/* 链接弹窗 */}
      {showLinkDialog && (
        <Portal>
          <div className="fixed inset-0 z-[350] bg-[var(--scrim)] flex items-center justify-center" onClick={() => setShowLinkDialog(false)}>
            <div className="popover-surface border border-[var(--line-subtle)] rounded-2xl shadow-[var(--popover-shadow)] p-5 mx-4 max-w-[380px] w-full" onClick={(e) => e.stopPropagation()}>
              <p className="text-[14px] text-[var(--ink-primary)] mb-4 font-semibold tracking-[-0.01em]">插入链接</p>
              <div className="space-y-3">
                <div>
                  <label className="text-[11px] font-medium text-[var(--ink-secondary)] mb-1 block">链接地址</label>
                  <input autoFocus value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') confirmLink(); if (e.key === 'Escape') setShowLinkDialog(false); }}
                    placeholder="https://..."
                    className="w-full text-[13px] px-3 py-2 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-recessed)] text-[var(--ink-primary)] outline-none focus:border-[var(--line-strong)] placeholder:text-[var(--ink-muted)] transition-colors" />
                </div>
                {linkNeedsText && (
                  <div>
                    <label className="text-[11px] font-medium text-[var(--ink-secondary)] mb-1 block">显示文本</label>
                    <input value={linkText} onChange={(e) => setLinkText(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') confirmLink(); if (e.key === 'Escape') setShowLinkDialog(false); }}
                      placeholder="链接显示的文字"
                      className="w-full text-[13px] px-3 py-2 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-recessed)] text-[var(--ink-primary)] outline-none focus:border-[var(--line-strong)] placeholder:text-[var(--ink-muted)] transition-colors" />
                  </div>
                )}
              </div>
              <div className="flex justify-end items-center mt-5 gap-2">
                <button onClick={() => { editor?.chain().focus().extendMarkRange('link').unsetLink().run(); setShowLinkDialog(false); }}
                  className="px-3 py-1.5 rounded-lg text-[12px] text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors">移除链接</button>
                <div className="flex-1" />
                <button onClick={() => setShowLinkDialog(false)} className="px-3.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] transition-colors">取消</button>
                <button onClick={confirmLink} disabled={!linkUrl.trim()} className="px-3.5 py-1.5 rounded-lg text-[13px] bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors font-medium pressable">确认</button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* 表格弹窗 */}
      {showTableDialog && (
        <Portal>
          <div className="fixed inset-0 z-[350] bg-[var(--scrim)] flex items-center justify-center" onClick={() => setShowTableDialog(false)}>
            <div className="popover-surface border border-[var(--line-subtle)] rounded-2xl shadow-[var(--popover-shadow)] p-5 mx-4 max-w-[300px] w-full" onClick={(e) => e.stopPropagation()}>
              <p className="text-[14px] text-[var(--ink-primary)] mb-4 font-semibold tracking-[-0.01em]">插入表格</p>
              <div className="flex gap-3 mb-5">
                <div className="flex-1">
                  <label className="text-[11px] font-medium text-[var(--ink-secondary)] mb-1 block">行数</label>
                  <input type="number" min={1} max={20} autoFocus value={tableRows} onChange={(e) => setTableRows(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') confirmTable(); if (e.key === 'Escape') setShowTableDialog(false); }}
                    className="w-full text-[13px] px-3 py-2 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-recessed)] text-[var(--ink-primary)] outline-none focus:border-[var(--line-strong)] tabular-nums transition-colors" />
                </div>
                <div className="flex-1">
                  <label className="text-[11px] font-medium text-[var(--ink-secondary)] mb-1 block">列数</label>
                  <input type="number" min={1} max={10} value={tableCols} onChange={(e) => setTableCols(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') confirmTable(); if (e.key === 'Escape') setShowTableDialog(false); }}
                    className="w-full text-[13px] px-3 py-2 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-recessed)] text-[var(--ink-primary)] outline-none focus:border-[var(--line-strong)] tabular-nums transition-colors" />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button onClick={() => setShowTableDialog(false)} className="px-3.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] transition-colors">取消</button>
                <button onClick={confirmTable} className="px-3.5 py-1.5 rounded-lg text-[13px] bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] transition-colors font-medium pressable">插入</button>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </Portal>
  );
}
