import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeSlug from 'rehype-slug';
import rehypeStringify from 'rehype-stringify';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { resolveAssetSrc } from './link-resolver';

export interface TocItem {
  level: number;
  text: string;
  id: string;
}

export interface FrontmatterEntry {
  key: string;
  value: string | string[];
}

export interface RenderedMarkdownResult {
  html: string;
  toc: TocItem[];
  frontmatter: FrontmatterEntry[];
}

interface HastNode {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
  value?: string;
}

function extractText(node: HastNode): string {
  if (node.type === 'text' && typeof node.value === 'string') {
    return node.value;
  }
  if (!node.children) return '';
  return node.children.map(extractText).join('');
}

function visitHast(node: HastNode, fn: (n: HastNode) => void): void {
  fn(node);
  if (node.children) {
    for (const child of node.children) {
      visitHast(child, fn);
    }
  }
}

const SANITIZE_SCHEMA = {
  ...defaultSchema,
  clobberPrefix: '',
  attributes: {
    ...defaultSchema.attributes,
    code: [...(defaultSchema.attributes?.code ?? []), 'className'],
    h1: [...(defaultSchema.attributes?.h1 ?? []), 'id'],
    h2: [...(defaultSchema.attributes?.h2 ?? []), 'id'],
    h3: [...(defaultSchema.attributes?.h3 ?? []), 'id'],
    h4: [...(defaultSchema.attributes?.h4 ?? []), 'id'],
    h5: [...(defaultSchema.attributes?.h5 ?? []), 'id'],
    h6: [...(defaultSchema.attributes?.h6 ?? []), 'id'],
  },
};

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp|ico)$/i;

function encodeWikilinkHref(rawTarget: string): string {
  const hashIdx = rawTarget.indexOf('#');
  if (hashIdx === -1) {
    return encodeURI(rawTarget);
  }
  const pathPart = rawTarget.slice(0, hashIdx);
  const fragPart = rawTarget.slice(hashIdx + 1);
  return `${encodeURI(pathPart)}#${encodeURIComponent(fragPart)}`;
}

function replaceWikilinksInText(line: string): string {
  // Replace [[...]] and ![[...]] outside inline `code` spans
  const segments = line.split(/(`[^`]*`)/g);
  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg; // inside inline code
      return seg.replace(/(!?)\[\[([^\[\]\n]+)\]\]/g, (_m, bang: string, inner: string) => {
        const pipeIdx = inner.indexOf('|');
        const rawTarget = (pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner).trim();
        const rawAlias = pipeIdx >= 0 ? inner.slice(pipeIdx + 1).trim() : '';
        if (!rawTarget) return _m;

        const targetPathOnly = rawTarget.split('#')[0].trim();
        if (bang === '!' && IMAGE_EXT_RE.test(targetPathOnly)) {
          const widthSuffix = /^\d+$/.test(rawAlias) ? `|w=${rawAlias}` : '';
          const alt = widthSuffix
            ? `${targetPathOnly}${widthSuffix}`
            : rawAlias || targetPathOnly;
          return `![${alt}](${encodeURI(targetPathOnly)})`;
        }

        const label =
          rawAlias || (rawTarget.startsWith('#') ? rawTarget.slice(1) : rawTarget);
        return `[${label}](${encodeWikilinkHref(rawTarget)})`;
      });
    })
    .join('');
}

export function preprocessWikilinks(markdown: string): string {
  const lines = markdown.split('\n');
  let inFence = false;
  let fenceChar = '';
  return lines
    .map((line) => {
      const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (fenceMatch) {
        const marker = fenceMatch[1][0];
        if (!inFence) {
          inFence = true;
          fenceChar = marker;
        } else if (marker === fenceChar) {
          inFence = false;
          fenceChar = '';
        }
        return line;
      }
      if (inFence) return line;
      return replaceWikilinksInText(line);
    })
    .join('\n');
}

function stripQuotes(s: string): string {
  const trimmed = s.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

export function extractFrontmatter(markdown: string): {
  frontmatter: FrontmatterEntry[];
  body: string;
} {
  const clean = markdown.replace(/^\uFEFF/, '');
  const match = clean.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    return { frontmatter: [], body: markdown };
  }

  const rawYaml = match[1];
  const body = clean.slice(match[0].length);
  const frontmatter: FrontmatterEntry[] = [];
  const lines = rawYaml.split(/\r?\n/);

  let currentListKey: string | null = null;
  let currentListItems: string[] = [];

  const flushList = () => {
    if (currentListKey) {
      frontmatter.push({ key: currentListKey, value: currentListItems });
      currentListKey = null;
      currentListItems = [];
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (currentListKey && /^\s*-\s+/.test(line)) {
      currentListItems.push(stripQuotes(line.replace(/^\s*-\s+/, '')));
      continue;
    }

    const kvMatch = line.match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
    if (kvMatch) {
      flushList();
      const key = kvMatch[1].trim();
      const rawVal = kvMatch[2].trim();
      if (!rawVal) {
        currentListKey = key;
        currentListItems = [];
      } else if (rawVal.startsWith('[') && rawVal.endsWith(']')) {
        const inner = rawVal.slice(1, -1).trim();
        const items = inner
          ? inner.split(',').map((item) => stripQuotes(item)).filter(Boolean)
          : [];
        frontmatter.push({ key, value: items });
      } else {
        frontmatter.push({ key, value: stripQuotes(rawVal) });
      }
    }
  }
  flushList();

  return { frontmatter, body };
}

/**
 * VIEWER-R2: Parse GFM + Wiki-links, generate unique heading IDs, rewrite relative image URLs,
 * strictly sanitize against XSS, and extract h2..h4 TOC.
 */
export async function renderSafeMarkdown(
  markdownContent: string,
  currentPath: string,
  projectId: string,
  assetPaths?: Set<string>,
): Promise<RenderedMarkdownResult> {
  const toc: TocItem[] = [];
  const { frontmatter, body } = extractFrontmatter(markdownContent);
  const preprocessed = preprocessWikilinks(body);

  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkRehype, { allowDangerousHtml: false })
    .use(rehypeSlug)
    .use(rehypeSanitize, SANITIZE_SCHEMA)
    .use(() => (tree: HastNode) => {
      visitHast(tree, (node) => {
        if (node.type === 'element' && node.tagName === 'img') {
          const src = node.properties?.src;
          const nextProps: Record<string, unknown> = { ...node.properties };
          if (typeof src === 'string') {
            nextProps.src = resolveAssetSrc(src, currentPath, projectId, assetPaths);
          }
          const alt = nextProps.alt;
          if (typeof alt === 'string') {
            const widthMatch = alt.match(/^(.*)\|w=(\d+)$/);
            if (widthMatch) {
              nextProps.alt = widthMatch[1];
              nextProps.width = Number(widthMatch[2]);
            }
          }
          node.properties = nextProps;
        }
        if (
          node.type === 'element' &&
          (node.tagName === 'h2' ||
            node.tagName === 'h3' ||
            node.tagName === 'h4')
        ) {
          const id =
            typeof node.properties?.id === 'string' ? node.properties.id : '';
          const text = extractText(node).trim();
          if (id && text) {
            toc.push({
              level: Number(node.tagName.slice(1)),
              text,
              id,
            });
          }
        }
      });
    })
    .use(rehypeStringify);

  const file = await processor.process(preprocessed);
  return {
    html: String(file),
    toc,
    frontmatter,
  };
}
