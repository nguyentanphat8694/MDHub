import React, { useEffect, useState } from 'react';
import { CloseIcon } from '../../components/Icons';
import { ApiClientError } from '../auth/auth.api';
import { useI18n } from '../i18n/I18nContext';
import { orgApi, type OrgProjectSummary, type ProjectShareItem } from './org.api';

interface Props {
  orgId: string;
  orgName: string;
  projects: OrgProjectSummary[];
  initialSelectedProjectId?: string;
  onClose: () => void;
}

export function ShareProjectsModal({
  orgId,
  orgName,
  projects,
  initialSelectedProjectId,
  onClose,
}: Props) {
  const { t } = useI18n();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() =>
    initialSelectedProjectId ? new Set([initialSelectedProjectId]) : new Set(),
  );
  const [emailsText, setEmailsText] = useState('');
  const [shares, setShares] = useState<ProjectShareItem[]>([]);
  const [loadingShares, setLoadingShares] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadShares = async () => {
    setLoadingShares(true);
    try {
      const res = await orgApi.listProjectShares(orgId);
      setShares(res.data);
    } catch (err) {
      if (err instanceof ApiClientError) setErrorMsg(err.message);
    } finally {
      setLoadingShares(false);
    }
  };

  useEffect(() => {
    void loadShares();
  }, [orgId]);

  const toggleProject = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleShare = async (e: React.FormEvent) => {
    e.preventDefault();
    const emails = emailsText
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (selectedIds.size === 0 || emails.length === 0) return;

    setSubmitting(true);
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const res = await orgApi.shareProjects(orgId, {
        project_ids: [...selectedIds],
        emails,
      });
      setEmailsText('');
      setSuccessMsg(t('share.success', { count: res.shares.length }));
      await loadShares();
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === 'user_already_in_org') {
          setErrorMsg(t('share.alreadyInOrg'));
        } else {
          setErrorMsg(err.message);
        }
      } else {
        setErrorMsg(t('common.networkErrorShort'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (shareId: string) => {
    setErrorMsg(null);
    try {
      await orgApi.revokeShare(orgId, shareId);
      setShares((prev) => prev.filter((s) => s.id !== shareId));
    } catch (err) {
      if (err instanceof ApiClientError) setErrorMsg(err.message);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card modal-wide">
        <div className="modal-header">
          <div>
            <h2>{t('share.title', { org: orgName })}</h2>
            <p className="muted">
              {t('share.subtitle')}
            </p>
          </div>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label={t('common.close')}
          >
            <CloseIcon />
          </button>
        </div>

        <form onSubmit={handleShare} className="share-form">
          <div className="field">
            <label>{t('share.step1')}</label>
            {projects.length === 0 ? (
              <p className="muted">{t('share.noProjects')}</p>
            ) : (
              <div className="checkbox-grid">
                {projects.map((p) => (
                  <label key={p.id} className="checkbox-item">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(p.id)}
                      onChange={() => toggleProject(p.id)}
                    />
                    <span>{p.name}</span>
                  </label>
                ))}
              </div>
            )}
          </div>

          <div className="field">
            <label htmlFor="share_emails">
              {t('share.step2')}
            </label>
            <div className="inline-row">
              <input
                id="share_emails"
                className="input"
                type="text"
                placeholder="partner@ext.io, reviewer@client.com"
                value={emailsText}
                onChange={(e) => setEmailsText(e.target.value)}
              />
              <button
                type="submit"
                className="btn-primary"
                style={{ width: 'auto', whiteSpace: 'nowrap' }}
                disabled={
                  submitting ||
                  selectedIds.size === 0 ||
                  emailsText.trim().length === 0
                }
              >
                {submitting
                  ? t('share.sharing')
                  : t('share.shareCount', { count: selectedIds.size })}
              </button>
            </div>
          </div>

          {errorMsg && (
            <div className="banner banner-danger" role="alert">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="banner banner-success" role="status">
              {successMsg}
            </div>
          )}
        </form>

        <div className="shares-list">
          <h3>{t('share.listTitle')}</h3>
          {loadingShares ? (
            <p className="muted">{t('share.loadingList')}</p>
          ) : shares.length === 0 ? (
            <p className="muted">
              {t('share.emptyList')}
            </p>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t('share.colEmail')}</th>
                    <th>{t('share.colProject')}</th>
                    <th>{t('share.colStatus')}</th>
                    <th>{t('share.colActions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {shares.map((s) => (
                    <tr key={s.id}>
                      <td>{s.shared_email}</td>
                      <td>{s.project_name}</td>
                      <td>
                        {s.status === 'active' ? 'Active' : 'Pending (7d)'}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn-danger-sm"
                          onClick={() => void handleRevoke(s.id)}
                        >
                          {t('share.revoke')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
