/**
 * AI 任务收集与整理(AI Intake)的前端文件预处理:
 * - Markdown/文本解码、去 BOM、清洗内嵌 base64 图片占位符;
 * - 图片格式校验、Canvas 等比压缩缩放与安全 data URL 编码。
 */

export const INTAKE_MAX_TEXT_CHARS = 16_000;
export const INTAKE_MAX_DOCS = 5;
export const INTAKE_MAX_IMAGES = 4;
export const INTAKE_MAX_RAW_DOC_BYTES = 200 * 1024;
export const INTAKE_MAX_RAW_IMAGE_BYTES = 20 * 1024 * 1024;
export const INTAKE_MAX_IMAGE_DATA_URL_BYTES = 2 * 1024 * 1024;
export const INTAKE_MAX_TOTAL_IMAGES_BYTES = 6 * 1024 * 1024;
const KEEP_ORIGINAL_MAX_BYTES = 800 * 1024;
const MAX_IMAGE_EDGE_PX = 1600;

export const INTAKE_DOC_EXTENSIONS = ['md', 'markdown', 'txt'] as const;
export const INTAKE_IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] as const;

export interface PreparedIntakeDoc {
  id: string;
  name: string;
  content: string;
  charCount: number;
  strippedInlineImages: number;
}

export interface PreparedIntakeImage {
  id: string;
  name: string;
  dataUrl: string;
  sizeBytes: number;
  width?: number;
  height?: number;
}

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function getFileExtension(pathOrName: string): string {
  const clean = pathOrName.split(/[\\/]/).pop() ?? pathOrName;
  const idx = clean.lastIndexOf('.');
  if (idx < 0) return '';
  return clean.slice(idx + 1).toLowerCase();
}

export function getFileBaseName(pathOrName: string): string {
  const clean = pathOrName.split(/[\\/]/).pop() ?? pathOrName;
  return clean || '未命名文件';
}

export function classifyIntakeFile(pathOrName: string): 'doc' | 'image' | null {
  const ext = getFileExtension(pathOrName);
  if ((INTAKE_DOC_EXTENSIONS as readonly string[]).includes(ext)) return 'doc';
  if ((INTAKE_IMAGE_EXTENSIONS as readonly string[]).includes(ext)) return 'image';
  return null;
}

/**
 * 清理 UTF-8 BOM 以及 Markdown/HTML 中内嵌的 base64 图片 data URL,防止巨量字符串撑爆模型上下文。
 */
export function sanitizeMarkdownText(raw: string): { text: string; strippedInlineImages: number } {
  const noBom = raw.replace(/^\uFEFF/, '');
  let strippedInlineImages = 0;
  const text = noBom.replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+?(?=[)"'>\s]|$)/g, () => {
    strippedInlineImages += 1;
    return '[内嵌图片已省略]';
  });
  return { text, strippedInlineImages };
}

export function decodeMarkdownBytes(bytes: Uint8Array, pathOrName: string): PreparedIntakeDoc {
  const name = getFileBaseName(pathOrName);
  if (bytes.byteLength > INTAKE_MAX_RAW_DOC_BYTES) {
    throw new Error(`文档「${name}」超过 200KB 上限，请精简后再导入`);
  }
  const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const { text, strippedInlineImages } = sanitizeMarkdownText(decoded);
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error(`文档「${name}」内容为空`);
  }
  return {
    id: makeId('doc'),
    name,
    content: trimmed,
    charCount: Array.from(trimmed).length,
    strippedInlineImages,
  };
}

export function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + chunkSize, bytes.length)));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

function mimeFromExtension(ext: string): string | null {
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg';
    case 'webp':
      return 'image/webp';
    case 'bmp':
      return 'image/bmp';
    case 'gif':
      return 'image/gif';
    default:
      return null;
  }
}

function isDirectAllowedMime(mime: string): boolean {
  return mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp';
}

function blobToBytes(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer().then((buf) => new Uint8Array(buf));
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsArrayBuffer(blob);
  });
}

function loadImageElement(src: string, timeoutMs = 3000): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const timer = setTimeout(() => {
      img.onload = null;
      img.onerror = null;
      reject(new Error('图片解码超时'));
    }, timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      reject(new Error('无法解码图片内容'));
    };
    img.src = src;
  });
}

function hasUsableCanvas2D(): boolean {
  if (typeof document === 'undefined' || typeof HTMLCanvasElement === 'undefined' || typeof Image === 'undefined') {
    return false;
  }
  try {
    const probe = document.createElement('canvas');
    return typeof probe.getContext === 'function' && probe.getContext('2d') !== null;
  } catch {
    return false;
  }
}

async function encodeImageBytes(
  bytes: Uint8Array,
  mime: string,
  name: string,
): Promise<PreparedIntakeImage> {
  if (bytes.byteLength === 0) {
    throw new Error(`图片「${name}」内容为空`);
  }
  if (bytes.byteLength > INTAKE_MAX_RAW_IMAGE_BYTES) {
    throw new Error(`图片「${name}」超过 20MB 上限`);
  }

  const rawDataUrl = bytesToDataUrl(bytes, mime);

  // 无真实 Canvas 2D 环境(如 jsdom 单元测试)时跳过重绘,直接校验后返回
  const canUseCanvas = hasUsableCanvas2D();

  if (canUseCanvas) {
    try {
      const img = await loadImageElement(rawDataUrl);
      const naturalW = img.naturalWidth || img.width;
      const naturalH = img.naturalHeight || img.height;
      const maxSide = Math.max(naturalW, naturalH);

      // 小尺寸且已是 PNG/JPEG/WebP:保留原图,保证文字截图锐度
      if (
        isDirectAllowedMime(mime) &&
        maxSide <= MAX_IMAGE_EDGE_PX &&
        bytes.byteLength <= KEEP_ORIGINAL_MAX_BYTES &&
        rawDataUrl.length <= INTAKE_MAX_IMAGE_DATA_URL_BYTES
      ) {
        return {
          id: makeId('img'),
          name,
          dataUrl: rawDataUrl,
          sizeBytes: bytes.byteLength,
          width: naturalW,
          height: naturalH,
        };
      }

      // 等比缩放并转码为 JPEG
      const attempts: Array<{ edge: number; quality: number }> = [
        { edge: MAX_IMAGE_EDGE_PX, quality: 0.9 },
        { edge: MAX_IMAGE_EDGE_PX, quality: 0.78 },
        { edge: 1280, quality: 0.72 },
        { edge: 1024, quality: 0.62 },
      ];
      for (const { edge, quality } of attempts) {
        const scale = maxSide > edge ? edge / maxSide : 1;
        const w = Math.max(1, Math.round(naturalW * scale));
        const h = Math.max(1, Math.round(naturalH * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) break;
        // 透明 PNG 转 JPEG 前垫白底,防止深色文字在黑底上不可见
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL('image/jpeg', quality);
        if (compressed.startsWith('data:image/jpeg;base64,') && compressed.length <= INTAKE_MAX_IMAGE_DATA_URL_BYTES) {
          return {
            id: makeId('img'),
            name,
            dataUrl: compressed,
            sizeBytes: Math.round((compressed.length * 3) / 4),
            width: w,
            height: h,
          };
        }
      }
    } catch {
      // Canvas 解码不可用时继续尝试直通校验
    }
  }

  if (!isDirectAllowedMime(mime)) {
    throw new Error(`图片「${name}」格式不受支持，请转换为 PNG / JPEG / WebP`);
  }
  if (rawDataUrl.length > INTAKE_MAX_IMAGE_DATA_URL_BYTES) {
    throw new Error(`图片「${name}」压缩后仍超过 2MB 上限`);
  }
  return {
    id: makeId('img'),
    name,
    dataUrl: rawDataUrl,
    sizeBytes: bytes.byteLength,
  };
}

export async function prepareImageFromBytes(
  bytes: Uint8Array,
  pathOrName: string,
): Promise<PreparedIntakeImage> {
  const name = getFileBaseName(pathOrName);
  const ext = getFileExtension(name);
  const mime = mimeFromExtension(ext);
  if (!mime) {
    throw new Error(`不支持的图片格式：${name}`);
  }
  return encodeImageBytes(bytes, mime, name);
}

export async function prepareImageFromBlob(
  blob: Blob,
  fallbackName = '剪贴板截图.png',
): Promise<PreparedIntakeImage> {
  const fileName = 'name' in blob && typeof (blob as File).name === 'string' && (blob as File).name
    ? (blob as File).name
    : fallbackName;
  const mime =
    blob.type && blob.type.startsWith('image/')
      ? blob.type === 'image/jpg'
        ? 'image/jpeg'
        : blob.type
      : mimeFromExtension(getFileExtension(fileName)) ?? 'image/png';
  const bytes = await blobToBytes(blob);
  return encodeImageBytes(bytes, mime, fileName);
}

export function formatBytesShort(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
