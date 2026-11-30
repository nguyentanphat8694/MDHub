import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { viewerApi, type SearchHit } from './viewer.api';

interface Props {
  projectId: string;
  onSelectHit: (hit: SearchHit) => void;
  onClose: () => void;
}

function renderHighlightedSnippet(
  snippet: string,
  ranges: Array<[number, number]>,
) {
  if (!ranges || ranges.length === 0) return snippet;
  const [start, end] = ranges[0];
  return (
    <>
      {snippet.slice(0, start)}
      <mark className="search-hl">{snippet.slice(start, end)}</mark>
      {snippet.slice(end)}
    </>
  );
}

export function SearchModal({ projectId, onSelectHit, onClose }: Props) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setHits([]);
      setSearched(false);
      return;
    }

    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await viewerApi.search(projectId, trimmed);
        setHits(res.data);
        setSearched(true);
      } catch {
        setHits([]);
        setSearched(true);
      } finally {
        setSearching(false);
      }
    }, 200);

    return () => window.clearTimeout(timer);
  }, [projectId, query]);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="modal-card modal-wide"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <input
            ref={inputRef}
            className="input"
            type="search"
            placeholder={t('search.placeholder')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose();
            }}
          />
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            style={{ marginLeft: 8 }}
          >
            Esc
          </button>
        </div>

        <div className="search-results">
          {searching ? (
            <p className="muted">{t('search.searching')}</p>
          ) : searched && hits.length === 0 ? (
            <p className="muted">
              {t('search.noResults')}
            </p>
          ) : (
            hits.map((hit, idx) => (
              <button
                key={`${hit.path}:${hit.line_number}:${idx}`}
                type="button"
                className="search-hit-item"
                onClick={() => onSelectHit(hit)}
              >
                <div className="search-hit-meta">
                  <strong>{hit.path}</strong>
                  {hit.heading_title && (
                    <span className="muted">
                      {' '}
                      &rsaquo; {hit.heading_title}
                    </span>
                  )}
                  <span className="muted" style={{ marginLeft: 'auto' }}>
                    {t('search.line', { line: hit.line_number })}
                  </span>
                </div>
                <div className="search-hit-snippet">
                  {renderHighlightedSnippet(hit.snippet, hit.highlight_ranges)}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
