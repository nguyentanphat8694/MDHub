import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  CloseIcon,
  FileCodeIcon,
  FileDocIcon,
  FolderIcon,
  ListTreeIcon,
  MoonIcon,
  PanelLeftIcon,
  SearchIcon,
  SunIcon,
} from '../../components/Icons';
import { ApiClientError } from '../auth/auth.api';
import { LanguageToggle, useI18n } from '../i18n/I18nContext';
import { useTheme } from '../theme/ThemeContext';
import { CodeFileViewer } from './CodeFileViewer';
import { FigcraftViewer, type FigcraftDocument } from './FigcraftViewer';
import { resolveMarkdownHref, slugifyHeading } from './link-resolver';
import {
  renderSafeMarkdown,
  type FrontmatterEntry,
  type TocItem,
} from './markdown-pipeline';
import { MarkdownRenderer } from './markdown-renderer';
import {
  captureScrollState,
  ReaderHistoryManager,
  restoreScrollState,
  type ReaderHistoryEntry,
} from './reader-history';
import { SearchModal } from './SearchModal';
import {
  viewerApi,
  type ProjectTreeResponse,
  type SearchHit,
} from './viewer.api';

function isCodeFilePath(filePath: string): boolean {
  return /\.(py|figcraft)$/i.test(filePath);
}

interface TreeNode {
  name: string;
  fullPath: string;
  isDir: boolean;
  children: TreeNode[];
}

function buildFileTree(paths: string[]): TreeNode[] {
  const root: TreeNode[] = [];

  for (const fullPath of paths) {
    const parts = fullPath.split('/');
    let currentLevel = root;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const isDir = i < parts.length - 1;
      const partialPath = parts.slice(0, i + 1).join('/');
      let existing = currentLevel.find(
        (n) => n.name === part && n.isDir === isDir,
      );
      if (!existing) {
        existing = {
          name: part,
          fullPath: partialPath,
          isDir,
          children: [],
        };
        currentLevel.push(existing);
      }
      currentLevel = existing.children;
    }
  }

  const sortNodes = (nodes: TreeNode[]): TreeNode[] =>
    nodes
      .sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.name.localeCompare(b.name);
      })
      .map((n) => ({ ...n, children: sortNodes(n.children) }));

  return sortNodes(root);
}

export function ProjectViewerPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();

  const [tree, setTree] = useState<ProjectTreeResponse | null>(null);
  const [loadingTree, setLoadingTree] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [currentPath, setCurrentPath] = useState<string | null>(null);
  const [docHtml, setDocHtml] = useState('');
  const [docRawContent, setDocRawContent] = useState('');
  const [docMeta, setDocMeta] = useState<{
    isBinary?: boolean;
    contentBase64?: string;
    figcraftDocument?: FigcraftDocument;
    sizeBytes?: number;
    sha256?: string;
  }>({});
  const [docToc, setDocToc] = useState<TocItem[]>([]);
  const [docFrontmatter, setDocFrontmatter] = useState<FrontmatterEntry[]>([]);
  const [loadingDoc, setLoadingDoc] = useState(false);

  const [fileFilter, setFileFilter] = useState('');
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Pure UI state for resizable left & right sidebars & markdown font size
  const { theme, toggleTheme } = useTheme();
  const { t } = useI18n();
  const [mdFontSize, setMdFontSize] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('mdhub:reader-font-size'));
      if (saved >= 12 && saved <= 22) return saved;
    } catch {
      // ignore storage errors
    }
    return 14;
  });
  const updateMdFontSize = (next: number) => {
    const clamped = Math.min(22, Math.max(12, next));
    setMdFontSize(clamped);
    try {
      window.localStorage.setItem('mdhub:reader-font-size', String(clamped));
    } catch {
      // ignore storage errors
    }
  };
  const [leftWidth, setLeftWidth] = useState(248);
  const [rightWidth, setRightWidth] = useState(216);
  const [draggingSide, setDraggingSide] = useState<'left' | 'right' | null>(null);
  const [mobileDrawer, setMobileDrawer] = useState<'files' | 'toc' | null>(null);
  const [scrollingPane, setScrollingPane] = useState<{
    left: boolean;
    center: boolean;
    right: boolean;
  }>({ left: false, center: false, right: false });
  const scrollTimersRef = useRef<Record<'left' | 'center' | 'right', number | null>>({
    left: null,
    center: null,
    right: null,
  });

  const handlePaneScroll = useCallback((pane: 'left' | 'center' | 'right') => {
    setScrollingPane((prev) => (prev[pane] ? prev : { ...prev, [pane]: true }));
    const existing = scrollTimersRef.current[pane];
    if (existing !== null) {
      window.clearTimeout(existing);
    }
    scrollTimersRef.current[pane] = window.setTimeout(() => {
      setScrollingPane((prev) => ({ ...prev, [pane]: false }));
      scrollTimersRef.current[pane] = null;
    }, 900);
  }, []);

  const startResize = useCallback(
    (side: 'left' | 'right') => (e: React.MouseEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startW = side === 'left' ? leftWidth : rightWidth;
      setDraggingSide(side);

      const onMove = (ev: MouseEvent) => {
        const delta = ev.clientX - startX;
        if (side === 'left') {
          setLeftWidth(Math.min(480, Math.max(180, startW + delta)));
        } else {
          setRightWidth(Math.min(400, Math.max(160, startW - delta)));
        }
      };

      const onUp = () => {
        setDraggingSide(null);
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [leftWidth, rightWidth],
  );

  const readerContainerRef = useRef<HTMLDivElement>(null);
  const historyRef = useRef(new ReaderHistoryManager());
  const [historyLen, setHistoryLen] = useState(0);
  const pendingRestoreRef = useRef<ReaderHistoryEntry | null>(null);
  const pendingFragmentRef = useRef<string | null>(null);

  // Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowSearchModal((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const markdownPaths = useMemo(
    () =>
      new Set(
        (tree?.files ?? [])
          .filter((f) => f.kind === 'markdown' || f.kind === 'code')
          .map((f) => f.path),
      ),
    [tree],
  );

  const assetPaths = useMemo(
    () =>
      new Set(
        (tree?.files ?? [])
          .filter((f) => f.kind === 'asset')
          .map((f) => f.path),
      ),
    [tree],
  );

  const filteredMarkdownPaths = useMemo(() => {
    const q = fileFilter.trim().toLowerCase();
    const all = [...markdownPaths];
    if (!q) return all;
    return all.filter((p) => p.toLowerCase().includes(q));
  }, [markdownPaths, fileFilter]);

  const fileTreeNodes = useMemo(
    () => buildFileTree(filteredMarkdownPaths),
    [filteredMarkdownPaths],
  );

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const scrollToFragment = useCallback((fragment: string | null) => {
    const container = readerContainerRef.current;
    if (!container) return;
    if (!fragment) {
      container.scrollTop = 0;
      return;
    }
    const target =
      container.querySelector<HTMLElement>(`#${CSS.escape(fragment)}`) ??
      container.querySelector<HTMLElement>(
        `#${CSS.escape(slugifyHeading(fragment))}`,
      );
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const openDocument = useCallback(
    async (
      targetPath: string,
      opts: {
        uploadId?: string | null;
        fragment?: string | null;
        restoreEntry?: ReaderHistoryEntry | null;
        updateUrl?: boolean;
      } = {},
    ) => {
      if (!projectId) return;
      const uploadId = opts.uploadId ?? tree?.active_upload_id;
      if (!uploadId) return;

      pendingRestoreRef.current = opts.restoreEntry ?? null;
      pendingFragmentRef.current = opts.fragment ?? null;

      if (opts.updateUrl !== false) {
        setSearchParams({ file: targetPath }, { replace: true });
      }

      const cached = historyRef.current.getCached(uploadId, targetPath);
      if (cached) {
        setCurrentPath(targetPath);
        setDocRawContent(cached.content);
        setDocMeta({
          isBinary: cached.isBinary,
          contentBase64: cached.contentBase64,
          figcraftDocument: cached.figcraftDocument,
          sizeBytes: cached.sizeBytes,
          sha256: cached.sha256,
        });
        setDocHtml(cached.html);
        setDocToc(cached.toc);
        setDocFrontmatter(cached.frontmatter ?? []);
        window.requestAnimationFrame(() => {
          if (pendingRestoreRef.current) {
            const entry = pendingRestoreRef.current;
            pendingRestoreRef.current = null;
            window.setTimeout(() => {
              restoreScrollState(readerContainerRef.current, entry);
            }, 80);
          } else {
            scrollToFragment(pendingFragmentRef.current);
          }
        });
        return;
      }

      setLoadingDoc(true);
      try {
        const blob = await viewerApi.getBlob(projectId, targetPath, uploadId);
        const isCode = isCodeFilePath(targetPath);
        const rendered = isCode
          ? { html: '', toc: [], frontmatter: [] }
          : await renderSafeMarkdown(
              blob.content,
              targetPath,
              projectId,
              assetPaths,
            );
        historyRef.current.setCached({
          uploadId: blob.upload_id,
          path: targetPath,
          content: blob.content,
          isBinary: blob.is_binary,
          contentBase64: blob.content_base64,
          figcraftDocument: blob.figcraft_document,
          sizeBytes: blob.size_bytes,
          sha256: blob.content_sha256,
          html: rendered.html,
          toc: rendered.toc,
          frontmatter: rendered.frontmatter,
        });
        setCurrentPath(targetPath);
        setDocRawContent(blob.content);
        setDocMeta({
          isBinary: blob.is_binary,
          contentBase64: blob.content_base64,
          figcraftDocument: blob.figcraft_document,
          sizeBytes: blob.size_bytes,
          sha256: blob.content_sha256,
        });
        setDocHtml(rendered.html);
        setDocToc(rendered.toc);
        setDocFrontmatter(rendered.frontmatter);

        window.requestAnimationFrame(() => {
          if (pendingRestoreRef.current) {
            const entry = pendingRestoreRef.current;
            pendingRestoreRef.current = null;
            window.setTimeout(() => {
              restoreScrollState(readerContainerRef.current, entry);
            }, 250);
          } else {
            scrollToFragment(pendingFragmentRef.current);
          }
        });
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 404) {
          if (err.code === 'not_found') {
            setNotFound(true);
          } else {
            showToast(t('viewer.fileNotFoundToast', { path: targetPath }));
          }
        }
      } finally {
        setLoadingDoc(false);
      }
    },
    [projectId, tree?.active_upload_id, assetPaths, setSearchParams, scrollToFragment],
  );

  // Initial load: fetch tree + entry file
  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    setLoadingTree(true);
    setNotFound(false);

    (async () => {
      try {
        const treeRes = await viewerApi.getTree(projectId);
        if (cancelled) return;
        setTree(treeRes);

        const initialFile =
          searchParams.get('file') ?? treeRes.entry_file_path;
        if (treeRes.active_upload_id && initialFile) {
          const blob = await viewerApi.getBlob(
            projectId,
            initialFile,
            treeRes.active_upload_id,
          );
          const initialAssetPaths = new Set(
            treeRes.files.filter((f) => f.kind === 'asset').map((f) => f.path),
          );
          const rendered = isCodeFilePath(initialFile)
            ? { html: '', toc: [], frontmatter: [] }
            : await renderSafeMarkdown(
                blob.content,
                initialFile,
                projectId,
                initialAssetPaths,
              );
          if (cancelled) return;
          historyRef.current.setCached({
            uploadId: blob.upload_id,
            path: initialFile,
            content: blob.content,
            isBinary: blob.is_binary,
            contentBase64: blob.content_base64,
            figcraftDocument: blob.figcraft_document,
            sizeBytes: blob.size_bytes,
            sha256: blob.content_sha256,
            html: rendered.html,
            toc: rendered.toc,
            frontmatter: rendered.frontmatter,
          });
          setCurrentPath(initialFile);
          setDocRawContent(blob.content);
          setDocMeta({
            isBinary: blob.is_binary,
            contentBase64: blob.content_base64,
            figcraftDocument: blob.figcraft_document,
            sizeBytes: blob.size_bytes,
            sha256: blob.content_sha256,
          });
          setDocHtml(rendered.html);
          setDocToc(rendered.toc);
          setDocFrontmatter(rendered.frontmatter);
        }
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 404) {
          setNotFound(true);
        }
      } finally {
        if (!cancelled) setLoadingTree(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const navigateWithHistory = (
    targetPath: string,
    fragment: string | null = null,
  ) => {
    if (currentPath) {
      const snapshot = captureScrollState(
        readerContainerRef.current,
        currentPath,
      );
      historyRef.current.push(snapshot);
      setHistoryLen(historyRef.current.length);
      window.history.pushState({ mdhubBack: true }, '');
    }

    if (targetPath === currentPath) {
      scrollToFragment(fragment);
    } else {
      void openDocument(targetPath, { fragment });
    }
  };

  const handleBack = useCallback(() => {
    const prev = historyRef.current.pop();
    setHistoryLen(historyRef.current.length);
    if (!prev) return;

    if (prev.path === currentPath) {
      restoreScrollState(readerContainerRef.current, prev);
    } else {
      void openDocument(prev.path, { restoreEntry: prev });
    }
  }, [currentPath, openDocument]);

  // Sync browser Back button (popstate)
  useEffect(() => {
    const onPopState = () => {
      if (historyRef.current.length > 0) {
        handleBack();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [handleBack]);

  const handleLinkClick = (rawHref: string) => {
    if (!currentPath) return;
    const resolved = resolveMarkdownHref(rawHref, currentPath, markdownPaths);
    if (resolved.kind === 'external') {
      window.open(resolved.href, '_blank', 'noopener,noreferrer');
      return;
    }
    if (resolved.kind === 'anchor') {
      navigateWithHistory(currentPath, resolved.fragment);
      return;
    }
    if (resolved.kind === 'internal') {
      navigateWithHistory(resolved.path, resolved.fragment);
      return;
    }
    showToast(
      t('viewer.linkedFileNotFoundToast', { path: resolved.resolvedPath }),
    );
  };

  const handleSearchHit = (hit: SearchHit) => {
    setShowSearchModal(false);
    navigateWithHistory(hit.path, hit.heading_slug || null);
  };

  const handleMermaidSettled = () => {
    if (pendingRestoreRef.current) {
      const entry = pendingRestoreRef.current;
      pendingRestoreRef.current = null;
      restoreScrollState(readerContainerRef.current, entry);
    }
  };

  const renderTreeNodes = (nodes: TreeNode[], depth = 0) =>
    nodes.map((n) => (
      <div key={`${n.isDir ? 'd' : 'f'}:${n.fullPath}`}>
        {n.isDir ? (
          <>
            <div
              className="tree-dir"
              title={n.fullPath}
              style={{ paddingLeft: `${8 + depth * 12}px` }}
            >
              <FolderIcon />
              <span>{n.name}</span>
            </div>
            {renderTreeNodes(n.children, depth + 1)}
          </>
        ) : (
          <button
            type="button"
            className={`tree-file ${currentPath === n.fullPath ? 'active' : ''}`}
            title={n.fullPath}
            style={{ paddingLeft: `${12 + depth * 12}px` }}
            onClick={() => {
              setMobileDrawer(null);
              navigateWithHistory(n.fullPath, null);
            }}
          >
            {isCodeFilePath(n.fullPath) ? <FileCodeIcon /> : <FileDocIcon />}
            <span>{n.name}</span>
            {isCodeFilePath(n.fullPath) && (
              <span className="tree-ext-badge">
                {n.name.split('.').pop()?.toLowerCase()}
              </span>
            )}
          </button>
        )}
      </div>
    ));

  if (notFound) {
    return (
      <div className="auth-shell">
        <header className="topbar">
          <Link to="/workspaces" className="brand">
            &larr; {t('common.workspaces')}
          </Link>
        </header>
        <main className="page-container">
          <div className="card">
            <h1>{t('viewer.notFoundTitle')}</h1>
            <Link to="/workspaces" className="btn-secondary">
              {t('common.backToWorkspaces')}
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const backTarget = historyRef.current.peek();
  const workspaceBackLink = tree?.project.org_slug
    ? `/orgs/${tree.project.org_slug}`
    : '/workspaces';

  return (
    <div className="viewer-shell">
      <header className="topbar viewer-topbar">
        <div className="inline-row viewer-topbar-left">
          <Link to={workspaceBackLink} className="btn-secondary">
            &larr; <span className="hide-xs">{t('common.workspaces')}</span>
          </Link>
          <strong className="viewer-project-title" title={tree?.project.name ?? ''}>
            {tree?.project.name ?? '...'}
          </strong>
        </div>

        <div className="inline-row viewer-topbar-actions">
          <div className="font-size-group" role="group" aria-label={t('viewer.fontSizeGroup')}>
            <button
              type="button"
              className="font-size-btn"
              onClick={() => updateMdFontSize(mdFontSize - 1)}
              disabled={mdFontSize <= 12}
              title={t('viewer.decreaseFont')}
              aria-label={t('viewer.decreaseFont')}
            >
              A-
            </button>
            <span className="font-size-label" title={t('viewer.currentFont')}>
              {mdFontSize}px
            </span>
            <button
              type="button"
              className="font-size-btn"
              onClick={() => updateMdFontSize(mdFontSize + 1)}
              disabled={mdFontSize >= 22}
              title={t('viewer.increaseFont')}
              aria-label={t('viewer.increaseFont')}
            >
              A+
            </button>
          </div>
          <LanguageToggle />
          <button
            type="button"
            className="btn-icon"
            style={{ width: 34, height: 34 }}
            onClick={toggleTheme}
            title={theme === 'light' ? t('common.switchToDark') : t('common.switchToLight')}
            aria-label={theme === 'light' ? t('common.switchToDark') : t('common.switchToLight')}
          >
            {theme === 'light' ? <MoonIcon /> : <SunIcon />}
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setShowSearchModal(true)}
          >
            <SearchIcon />
            <span>{t('viewer.searchFullText')}</span>
            <kbd className="kbd-hint hide-sm">⌘K</kbd>
          </button>
          {tree?.project.can_edit && (
            <Link to={`/projects/${projectId}/manage`} className="btn-secondary">
              {t('common.settings')}
            </Link>
          )}
        </div>
      </header>

      <div className="viewer-subbar">
        <button
          type="button"
          className="btn-secondary mobile-drawer-btn"
          onClick={() =>
            setMobileDrawer((prev) => (prev === 'files' ? null : 'files'))
          }
          aria-expanded={mobileDrawer === 'files'}
        >
          <PanelLeftIcon />
          <span>{t('viewer.files')}</span>
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={historyLen === 0}
          onClick={handleBack}
          title={backTarget ? t('viewer.backTo', { path: backTarget.path }) : undefined}
        >
          &larr; {t('viewer.back')}{backTarget ? `: ${backTarget.path}` : ''}
        </button>
        <span className="muted viewer-path-wrap">
          <span className="hide-xs">{t('viewer.pathLabel')}</span>
          <span className="viewer-path-pill" title={currentPath ?? '-'}>
            {currentPath ?? '-'}
          </span>
        </span>
        <button
          type="button"
          className="btn-secondary mobile-toc-btn"
          onClick={() =>
            setMobileDrawer((prev) => (prev === 'toc' ? null : 'toc'))
          }
          aria-expanded={mobileDrawer === 'toc'}
        >
          <ListTreeIcon />
          <span>{t('viewer.toc')}</span>
        </button>
      </div>

      {toastMsg && (
        <div className="viewer-toast" role="alert">
          {toastMsg}
        </div>
      )}

      {mobileDrawer && (
        <div
          className="mobile-drawer-backdrop"
          onClick={() => setMobileDrawer(null)}
          aria-hidden="true"
        />
      )}

      <div
        className="viewer-3col"
        style={{
          gridTemplateColumns: `${leftWidth}px 5px 1fr 5px ${rightWidth}px`,
        }}
      >
        <aside
          className={`viewer-sidebar-left auto-hide-scroll ${scrollingPane.left ? 'is-scrolling' : ''} ${mobileDrawer === 'files' ? 'drawer-open' : ''}`}
          onScroll={() => handlePaneScroll('left')}
        >
          <div className="mobile-drawer-header">
            <span className="sidebar-title" style={{ padding: 0 }}>{t('viewer.fileListTitle')}</span>
            <button
              type="button"
              className="btn-icon"
              onClick={() => setMobileDrawer(null)}
              aria-label={t('common.close')}
            >
              <CloseIcon />
            </button>
          </div>
          <input
            className="input"
            type="search"
            placeholder={t('viewer.filterFiles')}
            value={fileFilter}
            onChange={(e) => setFileFilter(e.target.value)}
            style={{ marginBottom: 12 }}
          />
          <div className="tree-list">{renderTreeNodes(fileTreeNodes)}</div>
        </aside>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize left sidebar"
          className={`viewer-resizer ${draggingSide === 'left' ? 'dragging' : ''}`}
          onMouseDown={startResize('left')}
          onDoubleClick={() => setLeftWidth(248)}
        />

        <main
          className={`viewer-content auto-hide-scroll ${scrollingPane.center ? 'is-scrolling' : ''}`}
          ref={readerContainerRef}
          style={{ fontSize: `${mdFontSize}px` }}
          onScroll={() => handlePaneScroll('center')}
        >
          {loadingTree || loadingDoc ? (
            <p className="muted">{t('viewer.loadingDoc')}</p>
          ) : !tree?.active_upload_id ? (
            <div className="card">
              <h2>{t('viewer.emptyProject')}</h2>
              {tree?.project.can_edit && (
                <Link
                  to={`/projects/${projectId}/manage`}
                  className="btn-primary"
                  style={{ width: 'auto', marginTop: 12 }}
                >
                  {t('viewer.uploadNow')}
                </Link>
              )}
            </div>
          ) : currentPath && docMeta.figcraftDocument ? (
            <FigcraftViewer
              path={currentPath}
              document={docMeta.figcraftDocument}
              contentBase64={docMeta.contentBase64}
            />
          ) : currentPath && isCodeFilePath(currentPath) ? (
            <CodeFileViewer
              path={currentPath}
              content={docRawContent}
              isBinary={docMeta.isBinary}
              contentBase64={docMeta.contentBase64}
              sizeBytes={docMeta.sizeBytes}
              sha256={docMeta.sha256}
            />
          ) : (
            <MarkdownRenderer
              html={docHtml}
              frontmatter={docFrontmatter}
              onLinkClick={handleLinkClick}
              onMermaidSettled={handleMermaidSettled}
            />
          )}
        </main>

        <div
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize right sidebar"
          className={`viewer-resizer viewer-resizer-right ${draggingSide === 'right' ? 'dragging' : ''}`}
          onMouseDown={startResize('right')}
          onDoubleClick={() => setRightWidth(216)}
        />

        <aside
          className={`viewer-sidebar-right auto-hide-scroll ${scrollingPane.right ? 'is-scrolling' : ''} ${mobileDrawer === 'toc' ? 'drawer-open' : ''}`}
          onScroll={() => handlePaneScroll('right')}
        >
          <div className="mobile-drawer-header">
            <span className="sidebar-title" style={{ padding: 0 }}>{t('viewer.tocTitle')}</span>
            <button
              type="button"
              className="btn-icon"
              onClick={() => setMobileDrawer(null)}
              aria-label={t('common.close')}
            >
              <CloseIcon />
            </button>
          </div>
          <div className="sidebar-title desktop-only">{t('viewer.tocTitle')}</div>
          {docToc.length === 0 ? (
            <p className="muted" style={{ fontSize: '0.8rem' }}>
              {t('viewer.noToc')}
            </p>
          ) : (
            <ul className="toc-list">
              {docToc.map((item) => (
                <li
                  key={item.id}
                  style={{ paddingLeft: `${(item.level - 2) * 12}px` }}
                >
                  <button
                    type="button"
                    className="toc-link"
                    title={item.text}
                    onClick={() => {
                      setMobileDrawer(null);
                      if (currentPath) navigateWithHistory(currentPath, item.id);
                    }}
                  >
                    {item.text}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>

      {showSearchModal && projectId && (
        <SearchModal
          projectId={projectId}
          onSelectHit={handleSearchHit}
          onClose={() => setShowSearchModal(false)}
        />
      )}
    </div>
  );
}
