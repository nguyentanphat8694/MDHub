import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractZipEntry } from '../../src/lib/zip-extract';
import { selectEntryFilePath } from '../../src/modules/proj/proj.service';
import { validateAndNormalizeUpload } from '../../src/modules/proj/upload-validator';

describe('PROJ: Upload validation & entry selection for .py and .figcraft', () => {
  it('accepts .py and .figcraft files alongside .md and stores searchable UTF-8 text as kind=code', () => {
    const pyBuf = Buffer.from('def hello():\n    return "world"\n', 'utf8');
    const figBuf = Buffer.from('{"name":"card","version":1}', 'utf8');
    const mdBuf = Buffer.from('# Docs\n', 'utf8');

    const batch = validateAndNormalizeUpload(
      [{ buffer: pyBuf }, { buffer: figBuf }, { buffer: mdBuf }],
      ['proj/app.py', 'proj/design.figcraft', 'proj/README.md'],
    );

    expect(batch.markdownCount).toBe(1);
    expect(batch.codeCount).toBe(2);

    const pyFile = batch.files.find((f) => f.relativePath === 'app.py');
    expect(pyFile).toMatchObject({
      kind: 'code',
      mimeType: 'text/x-python',
      searchableText: 'def hello():\n    return "world"\n',
    });

    const figFile = batch.files.find((f) => f.relativePath === 'design.figcraft');
    expect(figFile).toMatchObject({
      kind: 'code',
      mimeType: 'application/json',
      searchableText: '{"name":"card","version":1}',
    });
  });

  it('allows uploading a folder with only .py / .figcraft files and selects entry file', () => {
    const pyBuf = Buffer.from('print("hi")\n', 'utf8');
    const figBuf = Buffer.from('{"nodes":[]}', 'utf8');

    const batch = validateAndNormalizeUpload(
      [{ buffer: pyBuf }, { buffer: figBuf }],
      ['src/main.py', 'src/screen.figcraft'],
    );

    expect(batch.markdownCount).toBe(0);
    expect(batch.codeCount).toBe(2);
    expect(
      selectEntryFilePath(null, batch.files.map((f) => f.relativePath)),
    ).toBe('main.py');
  });

  it('accepts binary .figcraft files without failing UTF-8 check', () => {
    const binaryFigBuf = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00, 0xff, 0xfe]);
    const batch = validateAndNormalizeUpload(
      [{ buffer: binaryFigBuf }],
      ['ui.figcraft'],
    );
    expect(batch.codeCount).toBe(1);
    expect(batch.files[0]).toMatchObject({
      relativePath: 'ui.figcraft',
      kind: 'code',
      mimeType: 'application/octet-stream',
      searchableText: null,
    });
  });

  it('extracts document.json from real ui.figcraft ZIP archive', () => {
    const zipBuf = fs.readFileSync('ui.figcraft');
    const docBuf = extractZipEntry(zipBuf, 'document.json');
    expect(docBuf).not.toBeNull();
    const doc = JSON.parse(docBuf!.toString('utf8'));
    expect(doc.format).toBe('figcraft');
    expect(Array.isArray(doc.pages)).toBe(true);
    expect(doc.pages.length).toBeGreaterThan(0);
    expect(doc.nodes).toBeTypeOf('object');
  });

  it('rejects invalid UTF-8 in .py files', () => {
    const invalidUtf8 = Buffer.from([0xff, 0xfe, 0xfd]);
    expect(() =>
      validateAndNormalizeUpload(
        [{ buffer: invalidUtf8 }],
        ['broken.py'],
      ),
    ).toThrow(/UTF-8/);
  });
});
