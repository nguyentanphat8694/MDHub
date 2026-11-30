import { describe, expect, it } from 'vitest';
import { ReaderHistoryManager } from '../../src/web/features/viewer/reader-history.js';

describe('VIEWER-R4: Reader history stack & scroll restoration', () => {
  it('test_VIEWER_AC3_back_button_restores_exact_scroll_after_mermaid', () => {
    const history = new ReaderHistoryManager();

    // Cache README.md under upload u1
    history.setCached({
      uploadId: 'u1',
      path: 'README.md',
      content: '# README',
      html: '<h1 id="readme">README</h1>',
      toc: [],
    });

    // Push README.md scrollTop=1240 before navigating to guides/setup.md
    history.push({
      path: 'README.md',
      scrollTop: 1240,
      anchorId: 'install',
      anchorOffsetPx: 12,
    });

    // Push guides/setup.md before navigating to guides/faq.md
    history.push({
      path: 'guides/setup.md',
      scrollTop: 320,
      anchorId: 'step-2',
      anchorOffsetPx: 4,
    });

    expect(history.length).toBe(2);

    // 1st Back -> guides/setup.md at 320
    const back1 = history.pop();
    expect(back1).toEqual({
      path: 'guides/setup.md',
      scrollTop: 320,
      anchorId: 'step-2',
      anchorOffsetPx: 4,
    });

    // 2nd Back -> README.md at 1240 with cached doc available
    const back2 = history.pop();
    expect(back2).toEqual({
      path: 'README.md',
      scrollTop: 1240,
      anchorId: 'install',
      anchorOffsetPx: 12,
    });
    expect(history.getCached('u1', 'README.md')?.html).toContain('README');
    expect(history.length).toBe(0);
  });
});
