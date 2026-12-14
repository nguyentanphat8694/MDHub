import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';

interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a?: number;
}

interface PaintFill {
  type?: string;
  color?: RgbaColor;
  opacity?: number;
  visible?: boolean;
}

interface TextStyle {
  font_family?: string;
  font_style?: string;
  font_size?: number;
  line_height?: { unit?: string; value?: number };
  letter_spacing?: { unit?: string; value?: number };
  decoration?: string;
  case?: string;
  align_h?: string;
  align_v?: string;
}

export interface FigcraftNode {
  id: number;
  type: string;
  name?: string;
  parent?: number;
  children?: number[];
  width?: number;
  height?: number;
  transform?: number[];
  clip?: boolean;
  visible?: boolean;
  opacity?: number;
  corners?: { radii?: number[]; smoothing?: number };
  fills?: PaintFill[] | null;
  strokes?: PaintFill[] | null;
  stroke_weight?: number;
  background?: RgbaColor;
  characters?: string;
  style?: TextStyle | null;
}

export interface FigcraftDocument {
  format?: string;
  version?: number;
  name?: string;
  pages?: number[];
  current_page?: number;
  nodes: Record<string, FigcraftNode>;
}

interface Props {
  path: string;
  document: FigcraftDocument;
  contentBase64?: string;
}

function toRgba(c?: RgbaColor, extraOpacity = 1): string | undefined {
  if (!c) return undefined;
  const r = Math.round((c.r ?? 0) * 255);
  const g = Math.round((c.g ?? 0) * 255);
  const b = Math.round((c.b ?? 0) * 255);
  const a = (c.a ?? 1) * extraOpacity;
  return `rgba(${r}, ${g}, ${b}, ${+a.toFixed(3)})`;
}

function getSolidPaint(paints?: PaintFill[] | null): string | undefined {
  if (!paints || paints.length === 0) return undefined;
  for (let i = paints.length - 1; i >= 0; i--) {
    const p = paints[i];
    if (p && p.visible !== false && p.type === 'solid' && p.color) {
      return toRgba(p.color, p.opacity ?? 1);
    }
  }
  return undefined;
}

function mapFontWeight(fontStyle?: string): number {
  const s = (fontStyle ?? '').toLowerCase();
  if (s.includes('black') || s.includes('heavy')) return 900;
  if (s.includes('extra bold') || s.includes('extrabold')) return 800;
  if (s.includes('bold') && !s.includes('semi') && !s.includes('demi')) return 700;
  if (s.includes('semi') || s.includes('demi')) return 600;
  if (s.includes('medium')) return 500;
  if (s.includes('light')) return 300;
  return 400;
}

function clampZoom(z: number): number {
  return Math.min(4, Math.max(0.08, +z.toFixed(3)));
}

function getNodeBounds(node?: FigcraftNode): { x: number; y: number; w: number; h: number } {
  if (!node) return { x: 0, y: 0, w: 0, h: 0 };
  const t = node.transform;
  const x = Array.isArray(t) && t.length >= 6 ? t[4] : 0;
  const y = Array.isArray(t) && t.length >= 6 ? t[5] : 0;
  return { x, y, w: node.width ?? 0, h: node.height ?? 0 };
}

export function FigcraftViewer({ path, document: doc, contentBase64 }: Props) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLDivElement>(null);

  const pageIds = useMemo(() => {
    if (Array.isArray(doc.pages) && doc.pages.length > 0) return doc.pages;
    return Object.values(doc.nodes)
      .filter((n) => n.type === 'page')
      .map((n) => n.id);
  }, [doc]);

  const [activePageId, setActivePageId] = useState<number>(() => {
    if (doc.current_page && pageIds.includes(doc.current_page)) {
      return doc.current_page;
    }
    return pageIds[0] ?? 1;
  });

  useEffect(() => {
    if (doc.current_page && pageIds.includes(doc.current_page)) {
      setActivePageId(doc.current_page);
    } else if (pageIds.length > 0) {
      setActivePageId(pageIds[0]);
    }
  }, [doc, pageIds]);

  const activePage = doc.nodes[String(activePageId)];
  const topChildIds = useMemo(
    () => (activePage?.children ?? []).filter((id) => Boolean(doc.nodes[String(id)])),
    [activePage, doc.nodes],
  );

  const [zoom, setZoom] = useState(0.5);
  const [pan, setPan] = useState({ x: 40, y: 40 });
  const [dragging, setDragging] = useState(false);

  const stateRef = useRef({ zoom, pan });
  stateRef.current = { zoom, pan };

  const fitPageToView = useCallback(() => {
    const el = canvasRef.current;
    if (!el || topChildIds.length === 0) {
      setZoom(1);
      setPan({ x: 32, y: 32 });
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const id of topChildIds) {
      const b = getNodeBounds(doc.nodes[String(id)]);
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.w);
      maxY = Math.max(maxY, b.y + b.h);
    }

    const contentW = Math.max(1, maxX - minX);
    const contentH = Math.max(1, maxY - minY);
    const rect = el.getBoundingClientRect();
    const pad = 48;
    const availW = Math.max(120, rect.width - pad * 2);
    const availH = Math.max(120, rect.height - pad * 2);
    const nextZoom = clampZoom(Math.min(availW / contentW, availH / contentH, 1));

    const offsetX = (rect.width - contentW * nextZoom) / 2 - minX * nextZoom;
    const offsetY = Math.max(pad, (rect.height - contentH * nextZoom) / 2) - minY * nextZoom;

    setZoom(nextZoom);
    setPan({ x: offsetX, y: offsetY });
  }, [topChildIds, doc.nodes]);

  const focusNode = useCallback(
    (nodeId: number) => {
      const el = canvasRef.current;
      const node = doc.nodes[String(nodeId)];
      if (!el || !node) return;
      const b = getNodeBounds(node);
      const rect = el.getBoundingClientRect();
      const pad = 48;
      const nextZoom = clampZoom(
        Math.min((rect.width - pad * 2) / Math.max(1, b.w), (rect.height - pad * 2) / Math.max(1, b.h), 1),
      );
      setZoom(nextZoom);
      setPan({
        x: (rect.width - b.w * nextZoom) / 2 - b.x * nextZoom,
        y: (rect.height - b.h * nextZoom) / 2 - b.y * nextZoom,
      });
    },
    [doc.nodes],
  );

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => fitPageToView());
    return () => window.cancelAnimationFrame(raf);
  }, [activePageId, fitPageToView]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { zoom: curZoom, pan: curPan } = stateRef.current;
      const rect = el.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const nextZoom = clampZoom(curZoom * factor);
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

  const handleDownload = () => {
    if (!contentBase64) return;
    const binStr = window.atob(contentBase64);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = window.document.createElement('a');
    a.href = url;
    a.download = path.split('/').pop() || 'design.figcraft';
    window.document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const renderNode = (nodeId: number, isTopLevel = false): React.ReactNode => {
    const node = doc.nodes[String(nodeId)];
    if (!node || node.visible === false) return null;

    const tArr = node.transform;
    const tx = Array.isArray(tArr) && tArr.length >= 6 ? tArr[4] : 0;
    const ty = Array.isArray(tArr) && tArr.length >= 6 ? tArr[5] : 0;
    const isIdentityScale =
      !tArr || (tArr[0] === 1 && tArr[1] === 0 && tArr[2] === 0 && tArr[3] === 1);

    const transformCss = isIdentityScale
      ? `translate(${tx}px, ${ty}px)`
      : `matrix(${tArr.join(',')})`;

    const fill = getSolidPaint(node.fills);
    const stroke = getSolidPaint(node.strokes);
    const radii = node.corners?.radii;
    const borderRadius =
      node.type === 'ellipse'
        ? '50%'
        : Array.isArray(radii) && radii.length === 4
          ? `${radii[0]}px ${radii[1]}px ${radii[2]}px ${radii[3]}px`
          : undefined;

    if (node.type === 'text') {
      const st = node.style ?? {};
      const fontSize = st.font_size ?? 14;
      const fontWeight = mapFontWeight(st.font_style);
      const isItalic = (st.font_style ?? '').toLowerCase().includes('italic');
      const textTransform =
        st.case === 'upper'
          ? 'uppercase'
          : st.case === 'lower'
            ? 'lowercase'
            : st.case === 'title'
              ? 'capitalize'
              : undefined;
      const textAlign =
        st.align_h === 'center' || st.align_h === 'right' || st.align_h === 'justify'
          ? st.align_h
          : 'left';

      return (
        <div
          key={node.id}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            transform: transformCss,
            transformOrigin: '0 0',
            width: node.width ? `${node.width}px` : 'auto',
            height: node.height ? `${node.height}px` : 'auto',
            color: fill ?? '#ffffff',
            fontFamily: st.font_family
              ? `'${st.font_family}', var(--font-sans)`
              : 'var(--font-sans)',
            fontSize: `${fontSize}px`,
            fontWeight,
            fontStyle: isItalic ? 'italic' : 'normal',
            lineHeight:
              st.line_height?.unit === 'pixels' && st.line_height.value
                ? `${st.line_height.value}px`
                : 1.32,
            textTransform,
            textAlign,
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
            opacity: node.opacity ?? 1,
            pointerEvents: 'none',
          }}
        >
          {node.characters ?? ''}
        </div>
      );
    }

    return (
      <div
        key={node.id}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          transform: transformCss,
          transformOrigin: '0 0',
          width: `${node.width ?? 0}px`,
          height: `${node.height ?? 0}px`,
          backgroundColor: fill ?? 'transparent',
          border: stroke ? `${node.stroke_weight ?? 1}px solid ${stroke}` : undefined,
          borderRadius,
          overflow: node.clip ? 'hidden' : 'visible',
          opacity: node.opacity ?? 1,
          boxSizing: 'border-box',
        }}
      >
        {isTopLevel && node.name && (
          <div
            className="figcraft-frame-label"
            style={{
              transform: `scale(${1 / Math.max(0.25, zoom)})`,
              transformOrigin: 'bottom left',
            }}
          >
            {node.name}
          </div>
        )}
        {(node.children ?? []).map((childId) => renderNode(childId, false))}
      </div>
    );
  };

  const pageBg = toRgba(activePage?.background) ?? '#1e1e1e';

  return (
    <div className="figcraft-viewer-shell">
      <div className="figcraft-toolbar">
        <div className="figcraft-page-tabs" role="tablist" aria-label={t('figcraft.pages')}>
          {pageIds.map((pid) => {
            const pNode = doc.nodes[String(pid)];
            const label = pNode?.name || `Page ${pid}`;
            return (
              <button
                key={pid}
                type="button"
                role="tab"
                aria-selected={pid === activePageId}
                className={`figcraft-page-tab ${pid === activePageId ? 'active' : ''}`}
                onClick={() => setActivePageId(pid)}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="inline-row" style={{ flexShrink: 0 }}>
          {topChildIds.length > 0 && (
            <select
              className="figcraft-frame-select"
              aria-label={t('figcraft.jumpToFrame')}
              value=""
              onChange={(e) => {
                const id = Number(e.target.value);
                if (id) focusNode(id);
              }}
            >
              <option value="">{t('figcraft.framesCount', { count: topChildIds.length })}</option>
              {topChildIds.map((id) => (
                <option key={id} value={id}>
                  {doc.nodes[String(id)]?.name || `#${id}`}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="btn-xs"
            onClick={() => setZoom((z) => clampZoom(z - 0.15))}
            aria-label={t('mermaid.zoomOut')}
          >
            -
          </button>
          <button
            type="button"
            className="btn-xs"
            onClick={fitPageToView}
            title={t('figcraft.fitToScreen')}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="btn-xs"
            onClick={() => setZoom((z) => clampZoom(z + 0.15))}
            aria-label={t('mermaid.zoomIn')}
          >
            +
          </button>
          <button
            type="button"
            className="btn-xs"
            onClick={fitPageToView}
          >
            {t('figcraft.fit')}
          </button>
          {contentBase64 && (
            <button
              type="button"
              className="btn-xs"
              onClick={handleDownload}
            >
              {t('codeViewer.download')}
            </button>
          )}
        </div>
      </div>

      <div
        ref={canvasRef}
        className={`figcraft-canvas ${dragging ? 'grabbing' : ''}`}
        style={{ backgroundColor: pageBg }}
        onMouseDown={handleMouseDown}
        onTouchStart={handleTouchStart}
      >
        <div
          className="figcraft-world"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
          }}
        >
          {topChildIds.map((id) => renderNode(id, true))}
        </div>
      </div>
    </div>
  );
}
