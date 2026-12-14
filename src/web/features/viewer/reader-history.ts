import type { FigcraftDocument } from './FigcraftViewer';
import type { FrontmatterEntry } from './markdown-pipeline';

export interface ReaderHistoryEntry {
  path: string;
  scrollTop: number;
  anchorId: string | null;
  anchorOffsetPx: number;
}

export interface CachedMarkdownDoc {
  uploadId: string;
  path: string;
  content: string;
  isBinary?: boolean;
  contentBase64?: string;
  figcraftDocument?: FigcraftDocument;
  sizeBytes?: number;
  sha256?: string;
  html: string;
  toc: Array<{ level: number; text: string; id: string }>;
  frontmatter?: FrontmatterEntry[];
}

export class ReaderHistoryManager {
  private stack: ReaderHistoryEntry[] = [];
  private cache = new Map<string, CachedMarkdownDoc>();

  get length(): number {
    return this.stack.length;
  }

  peek(): ReaderHistoryEntry | undefined {
    return this.stack[this.stack.length - 1];
  }

  push(entry: ReaderHistoryEntry): void {
    this.stack.push(entry);
  }

  pop(): ReaderHistoryEntry | undefined {
    return this.stack.pop();
  }

  clear(): void {
    this.stack = [];
  }

  getCached(uploadId: string, path: string): CachedMarkdownDoc | undefined {
    return this.cache.get(`${uploadId}:${path}`);
  }

  setCached(doc: CachedMarkdownDoc): void {
    this.cache.set(`${doc.uploadId}:${doc.path}`, doc);
  }
}

/**
 * VIEWER-R4: Capture current scrollTop and nearest visible block anchor before navigating away.
 */
export function captureScrollState(
  container: HTMLElement | null,
  currentPath: string,
): ReaderHistoryEntry {
  if (!container) {
    return {
      path: currentPath,
      scrollTop: 0,
      anchorId: null,
      anchorOffsetPx: 0,
    };
  }

  const containerTop = container.getBoundingClientRect().top;
  const blocks = container.querySelectorAll<HTMLElement>(
    'h1[id], h2[id], h3[id], h4[id], p, pre, table, blockquote, li',
  );

  let anchorId: string | null = null;
  let anchorOffsetPx = 0;

  for (const el of blocks) {
    const rect = el.getBoundingClientRect();
    if (rect.bottom >= containerTop && el.id) {
      anchorId = el.id;
      anchorOffsetPx = rect.top - containerTop;
      break;
    }
  }

  return {
    path: currentPath,
    scrollTop: container.scrollTop,
    anchorId,
    anchorOffsetPx,
  };
}

/**
 * VIEWER-R4: Restore scroll position after Mermaid diagrams finish layout (within <= 300ms).
 */
export function restoreScrollState(
  container: HTMLElement | null,
  entry: ReaderHistoryEntry,
): void {
  if (!container) return;

  if (entry.anchorId) {
    const target = container.querySelector<HTMLElement>(
      `#${CSS.escape(entry.anchorId)}`,
    );
    if (target) {
      const containerTop = container.getBoundingClientRect().top;
      const targetTop = target.getBoundingClientRect().top;
      const delta = targetTop - containerTop - entry.anchorOffsetPx;
      container.scrollTop += delta;
      target.classList.add('back-highlight');
      window.setTimeout(() => target.classList.remove('back-highlight'), 1200);
      return;
    }
  }

  container.scrollTop = entry.scrollTop;
}
