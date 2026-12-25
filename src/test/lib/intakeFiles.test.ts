import { describe, expect, it } from 'vitest';
import {
  classifyIntakeFile,
  decodeMarkdownBytes,
  INTAKE_MAX_RAW_DOC_BYTES,
  prepareImageFromBytes,
  sanitizeMarkdownText,
} from '../../lib/intakeFiles';

describe('intakeFiles', () => {
  it('classifies markdown/text docs and images accurately', () => {
    expect(classifyIntakeFile('C:\\notes\\meeting.MD')).toBe('doc');
    expect(classifyIntakeFile('/tmp/spec.markdown')).toBe('doc');
    expect(classifyIntakeFile('todo.txt')).toBe('doc');
    expect(classifyIntakeFile('shot.PNG')).toBe('image');
    expect(classifyIntakeFile('whiteboard.jpeg')).toBe('image');
    expect(classifyIntakeFile('diagram.webp')).toBe('image');
    expect(classifyIntakeFile('archive.zip')).toBeNull();
    expect(classifyIntakeFile('noext')).toBeNull();
  });

  it('strips UTF-8 BOM and embedded base64 data URI images from markdown', () => {
    const raw = '\uFEFF# 周会\n![白板](data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==)\n- [ ] 周五上线';
    const { text, strippedInlineImages } = sanitizeMarkdownText(raw);
    expect(strippedInlineImages).toBe(1);
    expect(text.startsWith('\uFEFF')).toBe(false);
    expect(text).not.toContain('iVBORw0KGgo');
    expect(text).toContain('[内嵌图片已省略]');
    expect(text).toContain('周五上线');
  });

  it('decodes markdown bytes and rejects empty or oversized docs', () => {
    const bytes = new TextEncoder().encode('# 计划\n- [ ] 完成测试');
    const doc = decodeMarkdownBytes(bytes, 'D:\\docs\\plan.md');
    expect(doc.name).toBe('plan.md');
    expect(doc.content).toBe('# 计划\n- [ ] 完成测试');
    expect(doc.charCount).toBe(Array.from('# 计划\n- [ ] 完成测试').length);

    expect(() => decodeMarkdownBytes(new TextEncoder().encode('   \n '), 'empty.md')).toThrow('内容为空');
    const huge = new Uint8Array(INTAKE_MAX_RAW_DOC_BYTES + 10).fill(65);
    expect(() => decodeMarkdownBytes(huge, 'huge.md')).toThrow('超过 200KB 上限');
  });

  it('encodes supported image bytes and rejects unsupported formats', async () => {
    const tinyPng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0]);
    const img = await prepareImageFromBytes(tinyPng, 'C:\\shots\\board.png');
    expect(img.name).toBe('board.png');
    expect(img.dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(img.sizeBytes).toBe(tinyPng.byteLength);

    await expect(prepareImageFromBytes(tinyPng, 'doc.pdf')).rejects.toThrow('不支持的图片格式');
  });
});
