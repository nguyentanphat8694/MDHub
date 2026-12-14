import React, { useMemo, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';

interface Props {
  path: string;
  content: string;
  isBinary?: boolean;
  contentBase64?: string;
  sizeBytes?: number;
  sha256?: string;
}

export function CodeFileViewer({
  path,
  content,
  isBinary,
  contentBase64,
  sizeBytes,
  sha256,
}: Props) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  const [prettyJson, setPrettyJson] = useState(true);

  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const isPython = ext === 'py';
  const isFigcraft = ext === 'figcraft';

  const parsedJson = useMemo(() => {
    if (!isFigcraft || isBinary) return null;
    try {
      return JSON.stringify(JSON.parse(content), null, 2);
    } catch {
      return null;
    }
  }, [isFigcraft, isBinary, content]);

  const displayedContent =
    isFigcraft && prettyJson && parsedJson !== null ? parsedJson : content;

  const lines = useMemo(
    () => (isBinary ? [] : displayedContent.replace(/\r\n/g, '\n').split('\n')),
    [isBinary, displayedContent],
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(displayedContent);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadBinary = () => {
    if (!contentBase64) return;
    const binStr = window.atob(contentBase64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = path.split('/').pop() || 'design.figcraft';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const formatLabel = isPython ? 'Python' : isFigcraft ? 'Figcraft' : ext.toUpperCase();

  if (isBinary) {
    const formattedSize =
      sizeBytes !== undefined
        ? sizeBytes >= 1024 * 1024
          ? `${(sizeBytes / (1024 * 1024)).toFixed(2)} MB`
          : `${(sizeBytes / 1024).toFixed(1)} KB`
        : '-';

    return (
      <div className="code-viewer-card">
        <div className="code-viewer-toolbar">
          <div className="inline-row">
            <span className="badge">{formatLabel}</span>
            <span className="muted" style={{ fontSize: '0.8rem' }}>
              {formattedSize}
            </span>
          </div>
          {contentBase64 && (
            <button
              type="button"
              className="btn-xs"
              onClick={handleDownloadBinary}
            >
              {t('codeViewer.download')}
            </button>
          )}
        </div>
        <div style={{ padding: 24 }}>
          <h3 style={{ margin: '0 0 6px', fontSize: '1.05rem' }}>
            {t('codeViewer.binaryTitle')}
          </h3>
          <p className="muted" style={{ margin: '0 0 16px' }}>
            {t('codeViewer.binaryDesc')}
          </p>
          <div className="frontmatter-card" style={{ marginBottom: 0 }}>
            <div className="frontmatter-row">
              <span className="frontmatter-key">{t('codeViewer.size')}</span>
              <span className="frontmatter-val">{formattedSize}</span>
            </div>
            {sha256 && (
              <div className="frontmatter-row">
                <span className="frontmatter-key">SHA-256</span>
                <span className="frontmatter-val" style={{ fontFamily: 'var(--font-mono)', fontSize: '0.85em' }}>
                  {sha256}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="code-viewer-card">
      <div className="code-viewer-toolbar">
        <div className="inline-row">
          <span className="badge">{formatLabel}</span>
          <span className="muted" style={{ fontSize: '0.8rem' }}>
            {t('codeViewer.lines', { count: lines.length })}
          </span>
        </div>
        <div className="inline-row">
          {parsedJson !== null && (
            <button
              type="button"
              className="btn-xs"
              onClick={() => setPrettyJson((prev) => !prev)}
            >
              {prettyJson ? t('codeViewer.raw') : t('codeViewer.pretty')}
            </button>
          )}
          <button
            type="button"
            className="btn-xs"
            onClick={() => void handleCopy()}
          >
            {copied ? t('codeViewer.copied') : t('codeViewer.copy')}
          </button>
        </div>
      </div>

      <div className="code-viewer-body">
        <table className="code-lines-table">
          <tbody>
            {lines.map((line, idx) => (
              <tr key={idx}>
                <td className="code-line-num" aria-hidden="true">
                  {idx + 1}
                </td>
                <td className="code-line-text">{line || ' '}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
