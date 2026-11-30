import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CloseIcon } from '../../components/Icons';
import { useI18n } from '../i18n/I18nContext';
import type { FrontmatterEntry } from './markdown-pipeline';
import { MermaidDiagram } from './MermaidDiagram';

interface Props {
  html: string;
  frontmatter?: FrontmatterEntry[];
  onLinkClick: (href: string) => void;
  onMermaidSettled?: () => void;
}

type Segment =
  | { type: 'html'; html: string }
  | { type: 'mermaid'; code: string };

interface LightboxImage {
  src: string;
  alt: string;
}

const MERMAID_PRE_REGEX =
  /<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/g;

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function splitHtmlAndMermaid(html: string): Segment[] {
  const segments: Segment[] = [];
  let lastIndex = 0;

  for (const match of html.matchAll(MERMAID_PRE_REGEX)) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      segments.push({ type: 'html', html: html.slice(lastIndex, idx) });
    }
    segments.push({
      type: 'mermaid',
      code: decodeHtmlEntities(match[1]),
    });
    lastIndex = idx + match[0].length;
  }

  if (lastIndex < html.length) {
    segments.push({ type: 'html', html: html.slice(lastIndex) });
  }
  return segments;
}

function clampZoom(z: number): number {
  return Math.min(4, Math.max(0.3, +z.toFixed(3)));
}

function ImageLightboxModal({
  image,
  onClose,
}: {
  image: LightboxImage;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ zoom, pan });
  stateRef.current = { zoom, pan };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { zoom: curZoom, pan: curPan } = stateRef.current;
      const rect = el.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      const nextZoom = clampZoom(curZoom * (e.deltaY < 0 ? 1.12 : 0.89));
      if (nextZoom === curZoom) return;

      const ratio = nextZoom / curZoom;
      setZoom(nextZoom);
      setPan({
        x: mouseX - (mouseX - curPan.x) * ratio,
        y: mouseY - (mouseY - curPan.y) * ratio,
      });
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const startX = e.clientX - pan.x;
    const startY = e.clientY - pan.y;
    setDragging(true);

    const onMove = (ev: MouseEvent) => {
      setPan({ x: ev.clientX - startX, y: ev.clientY - startY });
    };
    const onUp = () => {
      setDragging(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    const startX = touch.clientX - pan.x;
    const startY = touch.clientY - pan.y;
    setDragging(true);

    const onTouchMove = (ev: TouchEvent) => {
      if (ev.touches.length !== 1) return;
      const t = ev.touches[0];
      setPan({ x: t.clientX - startX, y: t.clientY - startY });
    };
    const onTouchEnd = () => {
      setDragging(false);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
    };

    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd);
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={image.alt || t('image.lightboxDefault')}
      onClick={onClose}
    >
      <div
        className="modal-card modal-wide"
        style={{ maxWidth: '92vw', maxHeight: '90vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 className="lightbox-title" title={image.alt || t('image.lightboxDefault')}>
            {image.alt || t('image.lightboxDefault')}
          </h2>
          <div className="inline-row">
            <button
              type="button"
              className="btn-xs"
              onClick={() => setZoom((z) => clampZoom(z - 0.2))}
              aria-label={t('mermaid.zoomOut')}
            >
              -
            </button>
            <button
              type="button"
              className="btn-xs"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
              title={t('mermaid.resetZoom')}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className="btn-xs"
              onClick={() => setZoom((z) => clampZoom(z + 0.2))}
              aria-label={t('mermaid.zoomIn')}
            >
              +
            </button>
            <button
              type="button"
              className="btn-icon"
              onClick={onClose}
              aria-label={t('common.close')}
            >
              <CloseIcon />
            </button>
          </div>
        </div>

        <div
          ref={canvasRef}
          className={`image-lightbox-canvas ${dragging ? 'grabbing' : ''}`}
          onMouseDown={handleMouseDown}
          onTouchStart={handleTouchStart}
        >
          <img
            src={image.src}
            alt={image.alt}
            draggable={false}
            className="image-lightbox-img"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: 'center center',
            }}
          />
        </div>
      </div>
    </div>
  );
}

export function MarkdownRenderer({
  html,
  frontmatter,
  onLinkClick,
  onMermaidSettled,
}: Props) {
  const { t } = useI18n();
  const segments = useMemo(() => splitHtmlAndMermaid(html), [html]);
  const [lightboxImage, setLightboxImage] = useState<LightboxImage | null>(null);

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const anchor = target.closest('a');
    if (anchor) {
      const href = anchor.getAttribute('href');
      if (!href) return;

      if (/^(https?:|mailto:|tel:)/i.test(href)) {
        anchor.setAttribute('target', '_blank');
        anchor.setAttribute('rel', 'noopener noreferrer');
        return;
      }

      e.preventDefault();
      onLinkClick(href);
      return;
    }

    if (target.tagName === 'IMG') {
      const img = target as HTMLImageElement;
      if (img.src) {
        setLightboxImage({
          src: img.src,
          alt: img.alt || '',
        });
      }
    }
  };

  return (
    <>
      <article className="markdown-body" onClick={handleClick}>
        {frontmatter && frontmatter.length > 0 && (
          <section className="frontmatter-card" aria-label={t('frontmatter.ariaLabel')}>
            {frontmatter.map((item) => (
              <div key={item.key} className="frontmatter-row">
                <span className="frontmatter-key">{item.key}</span>
                <span className="frontmatter-val">
                  {Array.isArray(item.value) ? (
                    <span className="frontmatter-tags">
                      {item.value.map((tag, idx) => (
                        <span key={`${item.key}-${idx}`} className="frontmatter-tag">
                          {tag}
                        </span>
                      ))}
                    </span>
                  ) : (
                    item.value
                  )}
                </span>
              </div>
            ))}
          </section>
        )}
        {segments.map((seg, i) =>
          seg.type === 'mermaid' ? (
            <MermaidDiagram
              key={`mmd-${i}`}
              code={seg.code}
              onSettled={onMermaidSettled}
            />
          ) : (
            <div
              key={`html-${i}`}
              dangerouslySetInnerHTML={{ __html: seg.html }}
            />
          ),
        )}
      </article>

      {lightboxImage && (
        <ImageLightboxModal
          image={lightboxImage}
          onClose={() => setLightboxImage(null)}
        />
      )}
    </>
  );
}
