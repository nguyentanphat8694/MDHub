import { describe, expect, it } from 'vitest';
import { resolveMarkdownHref } from '../../src/web/features/viewer/link-resolver.js';

describe('VIEWER-R3: Relative Markdown link resolution', () => {
  it('test_VIEWER_AC2_relative_md_links_anchors_and_broken_link_toast', () => {
    const markdownPaths = new Set([
      'README.md',
      'guides/overview.md',
      'auth/login.md',
    ]);

    // Relative ../auth/login.md#lockout from guides/overview.md -> auth/login.md + #lockout
    expect(
      resolveMarkdownHref(
        '../auth/login.md#lockout',
        'guides/overview.md',
        markdownPaths,
      ),
    ).toEqual({
      kind: 'internal',
      path: 'auth/login.md',
      fragment: 'lockout',
    });

    // Missing ./missing.md from guides/overview.md -> missing guides/missing.md
    expect(
      resolveMarkdownHref('./missing.md', 'guides/overview.md', markdownPaths),
    ).toEqual({
      kind: 'missing',
      resolvedPath: 'guides/missing.md',
    });

    // External link -> external
    expect(
      resolveMarkdownHref(
        'https://example.com',
        'guides/overview.md',
        markdownPaths,
      ),
    ).toEqual({
      kind: 'external',
      href: 'https://example.com',
    });

    // Same-file anchor
    expect(
      resolveMarkdownHref('#details', 'guides/overview.md', markdownPaths),
    ).toEqual({
      kind: 'anchor',
      fragment: 'details',
    });
  });
});
