import { describe, expect, it } from 'vitest';
import {
  resolveAssetSrc,
  resolveMarkdownHref,
  slugifyHeading,
} from '../../src/web/features/viewer/link-resolver';
import {
  extractFrontmatter,
  preprocessWikilinks,
  renderSafeMarkdown,
} from '../../src/web/features/viewer/markdown-pipeline';

describe('VIEWER-R2 / VIEWER-R3: Wiki-link parsing & resolution', () => {
  it('test_VIEWER_R2_preprocessWikilinks_converts_links_aliases_headings_and_image_embeds_outside_code', () => {
    const md = [
      '* [[kien-truc-he-thong]]',
      '* [[kien-truc-he-thong|Xem chi tiết]]',
      '* [[kien-truc-he-thong#Sơ đồ luồng dữ liệu]]',
      '* [[#3. Nhúng hình ảnh (Image Attachments)]]',
      '![[ui-mockup.jpg|600]]',
      'Inline `[[not-a-link]]` stays literal.',
      '```md',
      '[[code-block-link]]',
      '```',
    ].join('\n');

    const out = preprocessWikilinks(md);
    expect(out).toContain('[kien-truc-he-thong](kien-truc-he-thong)');
    expect(out).toContain('[Xem chi tiết](kien-truc-he-thong)');
    expect(out).toContain(
      '[kien-truc-he-thong#Sơ đồ luồng dữ liệu](kien-truc-he-thong#S%C6%A1%20%C4%91%E1%BB%93%20lu%E1%BB%93ng%20d%E1%BB%AF%20li%E1%BB%87u)',
    );
    expect(out).toContain(
      '[3. Nhúng hình ảnh (Image Attachments)](#3.%20Nh%C3%BAng%20h%C3%ACnh%20%E1%BA%A3nh%20(Image%20Attachments))',
    );
    expect(out).toContain('![ui-mockup.jpg|w=600](ui-mockup.jpg)');
    expect(out).toContain('`[[not-a-link]]`');
    expect(out).toContain('[[code-block-link]]');
  });

  it('test_VIEWER_R2_renderSafeMarkdown_applies_width_and_resolves_asset_by_filename', async () => {
    const assets = new Set(['assets/ui-mockup.jpg']);
    const res = await renderSafeMarkdown(
      '![[ui-mockup.jpg|600]]',
      'index.md',
      'proj-1',
      assets,
    );
    expect(res.html).toContain(
      'src="/api/v1/projects/proj-1/asset?path=assets%2Fui-mockup.jpg"',
    );
    expect(res.html).toContain('width="600"');
  });

  it('test_VIEWER_R3_resolveMarkdownHref_supports_wikilinks_shortest_path_and_heading_slugs', () => {
    const mdPaths = new Set([
      'index.md',
      'guides/kien-truc-he-thong.md',
      'tai-nguyen-ngoai.md',
    ]);

    expect(resolveMarkdownHref('kien-truc-he-thong', 'index.md', mdPaths)).toEqual({
      kind: 'internal',
      path: 'guides/kien-truc-he-thong.md',
      fragment: null,
    });

    expect(
      resolveMarkdownHref(
        '#3.%20Nh%C3%BAng%20h%C3%ACnh%20%E1%BA%A3nh%20(Image%20Attachments)',
        'index.md',
        mdPaths,
      ),
    ).toEqual({
      kind: 'anchor',
      fragment: '3. Nhúng hình ảnh (Image Attachments)',
    });

    expect(slugifyHeading('3. Nhúng hình ảnh (Image Attachments)')).toBe(
      '3-nhúng-hình-ảnh-image-attachments',
    );

    expect(
      resolveAssetSrc('ui-mockup.jpg', 'guides/sub.md', 'proj-1', new Set(['assets/ui-mockup.jpg'])),
    ).toBe('/api/v1/projects/proj-1/asset?path=assets%2Fui-mockup.jpg');
  });

  it('test_VIEWER_R2_extractFrontmatter_parses_yaml_metadata_and_strips_from_body', async () => {
    const md = [
      '---',
      'title: Tài liệu Trung tâm Dự án',
      'tags: [moc, index, markdown-test]',
      'updated: 2026-11-30',
      '---',
      '',
      '# Tổng quan',
    ].join('\n');

    const { frontmatter, body } = extractFrontmatter(md);
    expect(frontmatter).toEqual([
      { key: 'title', value: 'Tài liệu Trung tâm Dự án' },
      { key: 'tags', value: ['moc', 'index', 'markdown-test'] },
      { key: 'updated', value: '2026-11-30' },
    ]);
    expect(body.trim()).toBe('# Tổng quan');

    const rendered = await renderSafeMarkdown(md, 'index.md', 'proj-1');
    expect(rendered.frontmatter).toEqual(frontmatter);
    expect(rendered.html).not.toContain('title: Tài liệu Trung tâm Dự án');
    expect(rendered.html).toContain('<h1 id="tổng-quan">Tổng quan</h1>');
  });
});
