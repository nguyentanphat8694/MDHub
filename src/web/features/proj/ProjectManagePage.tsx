import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { UploadFolderIcon } from '../../components/Icons';
import { AccountMenu } from '../auth/AccountMenu';
import { ApiClientError } from '../auth/auth.api';
import { useI18n } from '../i18n/I18nContext';
import { orgApi } from '../org/org.api';
import { projApi, type CurrentUploadResponse } from './proj.api';

interface PreviewEntry {
  file: File;
  rawPath: string;
}

const IGNORED_NAMES = new Set(['.DS_Store', 'Thumbs.db']);
const IGNORED_DIRS = new Set(['.git', 'node_modules']);

async function traverseEntry(
  entry: FileSystemEntry,
  prefix: string,
): Promise<PreviewEntry[]> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry;
    const file = await new Promise<File>((resolve, reject) =>
      fileEntry.file(resolve, reject),
    );
    return [{ file, rawPath: prefix ? `${prefix}/${file.name}` : file.name }];
  }
  if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry;
    const reader = dirEntry.createReader();
    const entries: FileSystemEntry[] = [];
    // readEntries may return batches of 100
    while (true) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
        reader.readEntries(resolve, reject),
      );
      if (batch.length === 0) break;
      entries.push(...batch);
    }
    const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
    const nested = await Promise.all(
      entries.map((child) => traverseEntry(child, nextPrefix)),
    );
    return nested.flat();
  }
  return [];
}

export function ProjectManagePage() {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();
  const { t } = useI18n();
  const folderInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [projectSlug, setProjectSlug] = useState('');
  const [currentUpload, setCurrentUpload] =
    useState<CurrentUploadResponse | null>(null);
  const [entryFileInput, setEntryFileInput] = useState('');

  // Preview state
  const [selectedEntries, setSelectedEntries] = useState<PreviewEntry[]>([]);
  const [ignoredCount, setIgnoredCount] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [savingMeta, setSavingMeta] = useState(false);

  // Delete confirmation
  const [confirmSlug, setConfirmSlug] = useState('');
  const [deleting, setDeleting] = useState(false);

  const loadPage = async () => {
    if (!projectId) return;
    setLoading(true);
    setNotFound(false);
    try {
      const accessRes = (await orgApi.getProjectAccess(projectId)) as {
        project: { id: string; name: string; slug: string };
        access: { can_edit: boolean };
      };
      if (!accessRes.access.can_edit) {
        navigate(`/projects/${projectId}`, { replace: true });
        return;
      }
      setProjectName(accessRes.project.name);
      setProjectSlug(accessRes.project.slug);

      const cur = await projApi.getCurrentUpload(projectId);
      setCurrentUpload(cur);
      setEntryFileInput(cur.entry_file_path ?? '');
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 404) {
        setNotFound(true);
      } else if (err instanceof ApiClientError) {
        setErrorBanner(err.message);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPage();
  }, [projectId]);

  const applySelectedEntries = (entries: PreviewEntry[]) => {
    let ignored = 0;
    const kept: PreviewEntry[] = [];
    for (const e of entries) {
      const segs = e.rawPath.replace(/\\/g, '/').split('/');
      const name = segs[segs.length - 1];
      if (IGNORED_NAMES.has(name) || segs.some((s) => IGNORED_DIRS.has(s))) {
        ignored++;
      } else {
        kept.push(e);
      }
    }
    setSelectedEntries(kept);
    setIgnoredCount(ignored);
    setErrorBanner(null);
    setUploadSuccess(null);
  };

  const handleFolderSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList) return;
    const entries: PreviewEntry[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      entries.push({ file: f, rawPath: rel });
    }
    applySelectedEntries(entries);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (uploading) return;
    const items = e.dataTransfer.items;
    if (!items) return;
    const promises: Promise<PreviewEntry[]>[] = [];
    for (let i = 0; i < items.length; i++) {
      const entry = items[i].webkitGetAsEntry?.();
      if (entry) {
        promises.push(traverseEntry(entry, ''));
      }
    }
    const results = (await Promise.all(promises)).flat();
    applySelectedEntries(results);
  };

  const handleUpload = async () => {
    if (!projectId || selectedEntries.length === 0 || uploading) return;
    setUploading(true);
    setProgress(0);
    setErrorBanner(null);
    setUploadSuccess(null);

    try {
      const res = await projApi.uploadFolder(
        projectId,
        selectedEntries.map((e) => e.file),
        selectedEntries.map((e) => e.rawPath),
        setProgress,
      );
      setUploadSuccess(
        t('projManage.uploadSuccess', {
          mdCount: res.upload.markdown_count,
          assetCount: res.upload.asset_count,
        }),
      );
      setSelectedEntries([]);
      setIgnoredCount(0);
      await loadPage();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorBanner(err.message);
      } else {
        setErrorBanner(t('projManage.uploadNetworkErr'));
      }
    } finally {
      setUploading(false);
    }
  };

  const handleSaveEntryFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId || !entryFileInput.trim()) return;
    setSavingMeta(true);
    setErrorBanner(null);
    try {
      await projApi.updateProject(projectId, {
        entry_file_path: entryFileInput.trim(),
      });
      setUploadSuccess(t('projManage.savedEntry'));
      await loadPage();
    } catch (err) {
      if (err instanceof ApiClientError) setErrorBanner(err.message);
    } finally {
      setSavingMeta(false);
    }
  };

  const handleDeleteProject = async () => {
    if (!projectId || confirmSlug !== projectSlug || deleting) return;
    setDeleting(true);
    try {
      await projApi.deleteProject(projectId);
      navigate('/workspaces', { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) setErrorBanner(err.message);
      setDeleting(false);
    }
  };

  if (notFound) {
    return (
      <div className="auth-shell">
        <AccountMenu />
        <main className="page-container">
          <div className="card">
            <h1>{t('projManage.notFound')}</h1>
            <Link to="/workspaces" className="btn-secondary">
              {t('common.backToWorkspaces')}
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const totalPreviewBytes = selectedEntries.reduce((s, e) => s + e.file.size, 0);

  return (
    <div className="auth-shell">
      <AccountMenu />
      <main className="page-container" style={{ maxWidth: '880px' }}>
        <div className="card">
          <div className="page-header-row">
            <div>
              <Link to={`/projects/${projectId}`} className="back-link">
                {t('projManage.openReader', { name: projectName })}
              </Link>
              <h1 style={{ marginTop: 6 }}>{t('projManage.title')}</h1>
            </div>
          </div>

          {loading ? (
            <p className="muted">{t('projManage.loading')}</p>
          ) : (
            <>
              {currentUpload?.active_upload ? (
                <form
                  onSubmit={handleSaveEntryFile}
                  className="banner banner-success"
                  style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}
                >
                  <div>
                    <strong>{t('projManage.activeSnapshot')}</strong>{' '}
                    {t('projManage.snapshotStats', {
                      mdCount: currentUpload.active_upload.markdown_count,
                      assetCount: currentUpload.active_upload.asset_count,
                    })}
                  </div>
                  <div className="inline-row">
                    <label htmlFor="entry_path">{t('projManage.defaultEntry')}</label>
                    <input
                      id="entry_path"
                      className="input"
                      style={{ width: 220, padding: '4px 8px' }}
                      value={entryFileInput}
                      onChange={(e) => setEntryFileInput(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="btn-secondary"
                      disabled={savingMeta}
                    >
                      {t('projManage.saveSettings')}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="banner banner-warning" style={{ marginTop: 16 }}>
                  {t('projManage.noUploadYet')}
                </div>
              )}

              {errorBanner && (
                <div className="banner banner-danger" role="alert" style={{ marginTop: 12 }}>
                  {errorBanner}
                </div>
              )}

              {uploadSuccess && (
                <div className="banner banner-success" role="status" style={{ marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span>{uploadSuccess}</span>
                  <Link to={`/projects/${projectId}`} className="btn-secondary">
                    {t('projManage.openNow')}
                  </Link>
                </div>
              )}

              <div
                className="dropzone"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => void handleDrop(e)}
                style={{ marginTop: 20 }}
              >
                <UploadFolderIcon />
                <p style={{ margin: '0 0 8px' }}>
                  <strong>{t('projManage.dropTitle')}</strong> {t('projManage.or')}{' '}
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={uploading}
                    onClick={() => folderInputRef.current?.click()}
                  >
                    {t('projManage.chooseFolder')}
                  </button>
                </p>
                <p className="muted" style={{ fontSize: '0.825rem' }}>
                  {t('projManage.supportedFormats')}
                </p>
                <input
                  ref={folderInputRef}
                  type="file"
                  style={{ display: 'none' }}
                  multiple
                  {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                  onChange={handleFolderSelect}
                />
              </div>

              {selectedEntries.length > 0 && (
                <div style={{ marginTop: 16 }}>
                  <div className="page-header-row">
                    <div>
                      <strong>{t('projManage.previewTitle')}</strong>{' '}
                      {t('projManage.previewStats', {
                        count: selectedEntries.length,
                        kb: (totalPreviewBytes / 1024).toFixed(1),
                        ignored: ignoredCount,
                      })}
                    </div>
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ width: 'auto' }}
                      disabled={uploading}
                      onClick={() => void handleUpload()}
                    >
                      {uploading
                        ? t('projManage.uploading', { progress })
                        : t('projManage.startUpload')}
                    </button>
                  </div>
                  <ul className="preview-file-list">
                    {selectedEntries.slice(0, 30).map((e) => (
                      <li key={e.rawPath}>{e.rawPath}</li>
                    ))}
                    {selectedEntries.length > 30 && (
                      <li className="muted">
                        {t('projManage.moreFiles', {
                          count: selectedEntries.length - 30,
                        })}
                      </li>
                    )}
                  </ul>
                </div>
              )}

              <div
                style={{
                  marginTop: 28,
                  paddingTop: 16,
                  borderTop: '1px solid var(--border)',
                }}
              >
                <h3 style={{ color: 'var(--danger)', margin: '0 0 8px' }}>
                  {t('projManage.dangerZone')}
                </h3>
                <div className="inline-row">
                  <input
                    className="input"
                    style={{ maxWidth: 260 }}
                    placeholder={t('projManage.deletePlaceholder', { slug: projectSlug })}
                    value={confirmSlug}
                    onChange={(e) => setConfirmSlug(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-danger-sm"
                    style={{ padding: '8px 14px' }}
                    disabled={confirmSlug !== projectSlug || deleting || uploading}
                    onClick={() => void handleDeleteProject()}
                  >
                    {deleting ? t('projManage.deleting') : t('projManage.deleteBtn')}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
