import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CloseIcon } from '../../components/Icons';
import { ApiClientError } from '../auth/auth.api';
import { useI18n } from '../i18n/I18nContext';
import { projApi } from './proj.api';

interface Props {
  orgId: string;
  orgName: string;
  orgSlug: string;
  onClose: () => void;
}

function toSlug(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
}

export function CreateProjectModal({ orgId, orgName, orgSlug, onClose }: Props) {
  const navigate = useNavigate();
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [description, setDescription] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [slugError, setSlugError] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const handleNameChange = (val: string) => {
    setName(val);
    if (!slugEdited) {
      setSlug(toSlug(val));
      setSlugError(null);
    }
  };

  const canSubmit = !submitting && name.trim().length >= 1 && slug.trim().length >= 2;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setSlugError(null);
    setErrorBanner(null);

    try {
      const res = await projApi.createProject(orgId, {
        name: name.trim(),
        slug: slug.trim(),
        ...(description.trim() ? { description: description.trim() } : {}),
      });
      onClose();
      navigate(`/projects/${res.project.id}/manage`);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === 'project_slug_taken') {
          setSlugError(t('projCreate.slugTaken'));
        } else {
          setErrorBanner(err.message);
        }
      } else {
        setErrorBanner(t('common.networkErrorShort'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card">
        <div className="modal-header">
          <h2>{t('projCreate.title', { org: orgName })}</h2>
          <button
            type="button"
            className="btn-icon"
            onClick={onClose}
            disabled={submitting}
            aria-label={t('common.close')}
          >
            <CloseIcon />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="auth-form" style={{ padding: 0, marginTop: 14 }}>
          {errorBanner && (
            <div className="banner banner-danger" role="alert">
              {errorBanner}
            </div>
          )}

          <div className="field">
            <label htmlFor="proj_name">{t('projCreate.nameLabel')}</label>
            <input
              id="proj_name"
              className="input"
              type="text"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="System Architecture"
              maxLength={120}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="proj_slug">{t('projCreate.slugLabel')}</label>
            <div className="inline-row">
              <span className="muted" style={{ whiteSpace: 'nowrap' }}>{orgSlug} /</span>
              <input
                id="proj_slug"
                className="input"
                type="text"
                value={slug}
                onChange={(e) => {
                  setSlug(e.target.value);
                  setSlugEdited(true);
                  setSlugError(null);
                }}
                placeholder="system-architecture"
                maxLength={63}
                required
              />
            </div>
            {slugError && <div className="field-hint">{slugError}</div>}
          </div>

          <div className="field">
            <label htmlFor="proj_desc">{t('projCreate.descLabel')}</label>
            <input
              id="proj_desc"
              className="input"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('projCreate.descPlaceholder')}
              maxLength={500}
            />
          </div>

          <div className="inline-row" style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={onClose}
              disabled={submitting}
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              className="btn-primary"
              style={{ width: 'auto' }}
              disabled={!canSubmit}
            >
              {submitting ? t('projCreate.creating') : t('projCreate.submit')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
