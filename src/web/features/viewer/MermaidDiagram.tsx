import mermaid from 'mermaid';
import React, { useEffect, useId, useRef, useState } from 'react';
import { CloseIcon } from '../../components/Icons';
import { useI18n } from '../i18n/I18nContext';

let mermaidInitialized = false;
function ensureMermaidInit() {
  if (!mermaidInitialized) {
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'default',
    });
    mermaidInitialized = true;
  }
}

interface PanState {
  x: number;
  y: number;
}

function clampZoom(z: number): number {
  return Math.min(4, Math.max(0.3, +z.toFixed(3)));
}

interface PanZoomCanvasProps {
  svg: string;
  zoom: number;
  pan: PanState;
  height?: number;
  onZoomChange: (nextZoom: number, nextPan: PanState) => void;
  onPanChange: (nextPan: PanState) => void;
  className?: string;
}

function MermaidPanZoomCanvas({
  svg,
  zoom,
  pan,
  height,
  onZoomChange,
  onPanChange,
  className = '',
}: PanZoomCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const stateRef = useRef({ zoom, pan, onZoomChange });
  stateRef.current = { zoom, pan, onZoomChange };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { zoom: curZoom, pan: curPan, onZoomChange: update } = stateRef.current;
      const rect = el.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const nextZoom = clampZoom(curZoom * factor);
      if (nextZoom === curZoom) return;

      const ratio = nextZoom / curZoom;
      const nextPan = {
        x: mouseX - (mouseX - curPan.x) * ratio,
        y: mouseY - (mouseY - curPan.y) * ratio,
      };
      update(nextZoom, nextPan);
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
      onPanChange({
        x: ev.clientX - startX,
        y: ev.clientY - startY,
      });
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
      onPanChange({
        x: t.clientX - startX,
        y: t.clientY - startY,
      });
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
      ref={containerRef}
      className={`mermaid-canvas ${dragging ? 'grabbing' : ''} ${className}`.trim()}
      style={height !== undefined ? { height: `${height}px` } : undefined}
      onMouseDown={handleMouseDown}
      onTouchStart={handleTouchStart}
    >
      <div
        className="mermaid-svg-wrap"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          transformOrigin: '0 0',
        }}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </div>
  );
}

interface Props {
  code: string;
  onSettled?: () => void;
}

export function MermaidDiagram({ code, onSettled }: Props) {
  const { t } = useI18n();
  const rawId = useId();
  const diagramId = `mmd-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const [svg, setSvg] = useState<string | null>(null);
  const [syntaxError, setSyntaxError] = useState<string | null>(null);
  const [showCode, setShowCode] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<PanState>({ x: 0, y: 0 });
  const [canvasHeight, setCanvasHeight] = useState(440);
  const [resizingHeight, setResizingHeight] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fsZoom, setFsZoom] = useState(1);
  const [fsPan, setFsPan] = useState<PanState>({ x: 0, y: 0 });

  const startHeightResize = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = canvasHeight;
    setResizingHeight(true);

    const onMove = (ev: MouseEvent) => {
      const next = Math.min(1200, Math.max(200, startH + (ev.clientY - startY)));
      setCanvasHeight(next);
    };

    const onUp = () => {
      setResizingHeight(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  useEffect(() => {
    let cancelled = false;
    ensureMermaidInit();

    (async () => {
      try {
        const res = await mermaid.render(diagramId, code);
        if (!cancelled) {
          setSvg(res.svg);
          setSyntaxError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setSvg(null);
          setSyntaxError(
            err instanceof Error ? err.message : 'Cú pháp Mermaid không hợp lệ.',
          );
        }
      } finally {
        if (!cancelled && onSettled) {
          onSettled();
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [diagramId, code]);

  const resetInline = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const openFullscreen = () => {
    setFsZoom(1);
    setFsPan({ x: 0, y: 0 });
    setFullscreen(true);
  };

  if (syntaxError) {
    return (
      <div className="mermaid-error-box" role="alert">
        <div className="mermaid-error-title">
          {t('mermaid.syntaxError', { err: syntaxError })}
        </div>
        <pre className="mermaid-source">
          <code>{code}</code>
        </pre>
      </div>
    );
  }

  return (
    <>
      <div className="mermaid-box">
        <div className="mermaid-toolbar">
          <span className="muted" style={{ fontSize: '0.8rem' }}>
            {t('mermaid.toolbarHint')}
          </span>
          <div className="inline-row">
            {!showCode && (
              <>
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
                  onClick={resetInline}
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
                  className="btn-xs"
                  onClick={openFullscreen}
                >
                  {t('mermaid.fullscreen')}
                </button>
              </>
            )}
            <button
              type="button"
              className="btn-xs"
              onClick={() => setShowCode((s) => !s)}
            >
              {showCode ? t('mermaid.viewDiagram') : t('mermaid.viewSource')}
            </button>
          </div>
        </div>

        {showCode ? (
          <pre className="mermaid-source">
            <code>{code}</code>
          </pre>
        ) : svg ? (
          <>
            <MermaidPanZoomCanvas
              svg={svg}
              zoom={zoom}
              pan={pan}
              height={canvasHeight}
              onZoomChange={(nextZ, nextP) => {
                setZoom(nextZ);
                setPan(nextP);
              }}
              onPanChange={setPan}
            />
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label={t('mermaid.resizeHeight')}
              title={t('mermaid.resizeHeight')}
              className={`mermaid-resizer ${resizingHeight ? 'dragging' : ''}`}
              onMouseDown={startHeightResize}
              onDoubleClick={() => setCanvasHeight(440)}
            >
              <span className="mermaid-resizer-grip" aria-hidden="true" />
            </div>
          </>
        ) : (
          <div className="mermaid-canvas">
            <div className="muted">{t('mermaid.rendering')}</div>
          </div>
        )}
      </div>

      {fullscreen && svg && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setFullscreen(false)}
        >
          <div
            className="modal-card modal-wide"
            style={{ maxWidth: '92vw', maxHeight: '90vh' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2>{t('mermaid.modalTitle')}</h2>
              <div className="inline-row">
                <button
                  type="button"
                  className="btn-xs"
                  onClick={() => setFsZoom((z) => clampZoom(z - 0.2))}
                  aria-label={t('mermaid.zoomOut')}
                >
                  -
                </button>
                <button
                  type="button"
                  className="btn-xs"
                  onClick={() => {
                    setFsZoom(1);
                    setFsPan({ x: 0, y: 0 });
                  }}
                >
                  {Math.round(fsZoom * 100)}%
                </button>
                <button
                  type="button"
                  className="btn-xs"
                  onClick={() => setFsZoom((z) => clampZoom(z + 0.2))}
                  aria-label={t('mermaid.zoomIn')}
                >
                  +
                </button>
                <button
                  type="button"
                  className="btn-icon"
                  onClick={() => setFullscreen(false)}
                  aria-label={t('common.close')}
                >
                  <CloseIcon />
                </button>
              </div>
            </div>
            <MermaidPanZoomCanvas
              svg={svg}
              zoom={fsZoom}
              pan={fsPan}
              onZoomChange={(nextZ, nextP) => {
                setFsZoom(nextZ);
                setFsPan(nextP);
              }}
              onPanChange={setFsPan}
              className="mermaid-canvas-fullscreen"
            />
          </div>
        </div>
      )}
    </>
  );
}
