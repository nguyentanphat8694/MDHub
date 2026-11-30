export type ResolvedHref =
  | { kind: 'external'; href: string }
  | { kind: 'anchor'; fragment: string }
  | { kind: 'internal'; path: string; fragment: string | null }
  | { kind: 'missing'; resolvedPath: string };

function normalizePosixSegments(segments: string[]): string[] {
  const out: string[] = [];
  for (const seg of segments) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      out.pop();
    } else {
      out.push(seg);
    }
  }
  return out;
}

function resolveRelativePosix(baseFilePath: string, targetRaw: string): string {
  const clean = targetRaw.replace(/\\/g, '/');
  if (clean.startsWith('/')) {
    return normalizePosixSegments(clean.slice(1).split('/')).join('/');
  }
  const dirSegments = baseFilePath.split('/').slice(0, -1);
  return normalizePosixSegments([...dirSegments, ...clean.split('/')]).join(
    '/',
  );
}

export function slugifyHeading(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s+/g, '-');
}

/**
 * VIEWER-R3: Resolve relative Markdown link or Wiki-link against the current file and project markdown tree.
 */
export function resolveMarkdownHref(
  rawHref: string,
  currentPath: string,
  markdownPaths: Set<string>,
): ResolvedHref {
  const trimmed = rawHref.trim();
  if (/^(https?:|mailto:|tel:)/i.test(trimmed)) {
    return { kind: 'external', href: trimmed };
  }

  if (trimmed.startsWith('#')) {
    let frag = trimmed.slice(1);
    try {
      frag = decodeURIComponent(frag);
    } catch {
      // keep raw fragment
    }
    return {
      kind: 'anchor',
      fragment: frag,
    };
  }

  const hashIdx = trimmed.indexOf('#');
  const rawPathPart = hashIdx >= 0 ? trimmed.slice(0, hashIdx) : trimmed;
  let fragment: string | null = null;
  if (hashIdx >= 0) {
    const rawFrag = trimmed.slice(hashIdx + 1);
    try {
      fragment = decodeURIComponent(rawFrag);
    } catch {
      fragment = rawFrag;
    }
  }

  let decodedPath = rawPathPart;
  try {
    decodedPath = decodeURIComponent(rawPathPart);
  } catch {
    decodedPath = rawPathPart;
  }

  const candidate = resolveRelativePosix(currentPath, decodedPath);

  if (markdownPaths.has(candidate)) {
    return { kind: 'internal', path: candidate, fragment };
  }
  if (!candidate.endsWith('.md') && markdownPaths.has(`${candidate}.md`)) {
    return { kind: 'internal', path: `${candidate}.md`, fragment };
  }

  // Check <candidate>/README.md (case-insensitive)
  const readmePrefix = candidate ? `${candidate}/readme.md` : 'readme.md';
  for (const p of markdownPaths) {
    if (p.toLowerCase() === readmePrefix.toLowerCase()) {
      return { kind: 'internal', path: p, fragment };
    }
  }

  // Wiki-link shortest-path / suffix fallback when path is not explicitly relative or root-anchored
  if (
    decodedPath &&
    !decodedPath.startsWith('./') &&
    !decodedPath.startsWith('../') &&
    !decodedPath.startsWith('/')
  ) {
    const cleanTarget = decodedPath.replace(/\\/g, '/').toLowerCase();
    const withMd = cleanTarget.endsWith('.md') ? cleanTarget : `${cleanTarget}.md`;
    for (const p of markdownPaths) {
      const lower = p.toLowerCase();
      if (lower === withMd || lower.endsWith(`/${withMd}`) || lower === cleanTarget || lower.endsWith(`/${cleanTarget}`)) {
        return { kind: 'internal', path: p, fragment };
      }
    }
  }

  return { kind: 'missing', resolvedPath: candidate };
}

/**
 * VIEWER-R2: Resolve relative image src (or Wiki-link asset name) to VIEWER-API3 asset URL.
 */
export function resolveAssetSrc(
  rawSrc: string,
  currentPath: string,
  projectId: string,
  assetPaths?: Set<string>,
): string {
  const trimmed = rawSrc.trim();
  if (/^(https?:\/\/|data:image\/)/i.test(trimmed)) {
    return trimmed;
  }
  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    decoded = trimmed;
  }
  let resolved = resolveRelativePosix(currentPath, decoded);

  if (
    assetPaths &&
    !assetPaths.has(resolved) &&
    !decoded.startsWith('./') &&
    !decoded.startsWith('../') &&
    !decoded.startsWith('/')
  ) {
    const cleanTarget = decoded.replace(/\\/g, '/').toLowerCase();
    for (const p of assetPaths) {
      const lower = p.toLowerCase();
      if (lower === cleanTarget || lower.endsWith(`/${cleanTarget}`)) {
        resolved = p;
        break;
      }
    }
  }

  return `/api/v1/projects/${projectId}/asset?path=${encodeURIComponent(resolved)}`;
}
