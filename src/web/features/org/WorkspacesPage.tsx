import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CloseIcon } from '../../components/Icons';
import { AccountMenu } from '../auth/AccountMenu';
import { ApiClientError } from '../auth/auth.api';
import { useI18n } from '../i18n/I18nContext';
import {
  orgApi,
  type OrgDetailsResponse,
  type WorkspacesResponse,
} from './org.api';
import { ShareProjectsModal } from './ShareProjectsModal';
import { CreateProjectModal } from '../proj/CreateProjectModal';

export function WorkspacesPage() {
  const { orgSlug } = useParams<{ orgSlug?: string }>();
  const navigate = useNavigate();
  const { t } = useI18n();

  const [workspaces, setWorkspaces] = useState<WorkspacesResponse | null>(null);
  const [selectedOrg, setSelectedOrg] = useState<OrgDetailsResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Create Org modal state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');
  const [newOrgSlug, setNewOrgSlug] = useState('');
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [slugError, setSlugError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  // Share modal state (ORG-UI3)
  const [showShareModal, setShowShareModal] = useState(false);
  // Create Project modal state (PROJ-UI1)
  const [showCreateProjectModal, setShowCreateProjectModal] = useState(false);

  const loadWorkspaces = async () => {
    setLoading(true);
    setNotFound(false);
    try {
      const ws = await orgApi.getWorkspaces();
      setWorkspaces(ws);

      const targetSlug = orgSlug ?? ws.organizations[0]?.slug;
      if (targetSlug) {
        try {
          const details = await orgApi.getOrgDetails(targetSlug);
          setSelectedOrg(details);
        } catch (err) {
          if (err instanceof ApiClientError && err.status === 404) {
            setNotFound(true);
            setSelectedOrg(null);
          }
        }
      } else {
        setSelectedOrg(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadWorkspaces();
  }, [orgSlug]);

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingOrg(true);
    setSlugError(null);
    setCreateError(null);

    try {
      const res = await orgApi.createOrg({
        name: newOrgName,
        ...(newOrgSlug.trim() ? { slug: newOrgSlug.trim() } : {}),
      });
      setShowCreateModal(false);
      setNewOrgName('');
      setNewOrgSlug('');
      navigate(`/orgs/${res.organization.slug}`);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === 'org_slug_taken') {
          setSlugError(t('ws.orgSlugTaken'));
        } else {
          setCreateError(err.message);
        }
      } else {
        setCreateError(t('common.networkErrorShort'));
      }
    } finally {
      setCreatingOrg(false);
    }
  };

  if (notFound) {
    return (
      <div className="auth-shell">
        <AccountMenu />
        <main className="page-container">
          <div className="card">
            <h1>{t('ws.notFoundTitle')}</h1>
            <p className="muted">
              {t('ws.notFoundDesc')}
            </p>
            <Link to="/workspaces" className="btn-secondary">
              {t('common.backToWorkspaces')}
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const orgs = workspaces?.organizations ?? [];
  const sharedProjects = workspaces?.shared_projects ?? [];
  const filteredProjects = (selectedOrg?.projects ?? []).filter((p) =>
    p.name.toLowerCase().includes(searchQuery.trim().toLowerCase()),
  );

  return (
    <div className="auth-shell">
      <AccountMenu />

      <div className="workspace-layout">
        <aside className="workspace-sidebar">
          <div className="sidebar-section">
            <div className="sidebar-title">{t('ws.myOrgs')}</div>
            {orgs.map((o) => (
              <Link
                key={o.id}
                to={`/orgs/${o.slug}`}
                className={`sidebar-item ${
                  selectedOrg?.organization.id === o.id ? 'active' : ''
                }`}
              >
                <span>{o.name}</span>
                <span className="badge">{o.project_count}</span>
              </Link>
            ))}
            <button
              type="button"
              className="btn-secondary"
              style={{ width: '100%', marginTop: 8 }}
              onClick={() => setShowCreateModal(true)}
            >
              {t('ws.createOrgBtn')}
            </button>
          </div>

          <div className="sidebar-section">
            <div className="sidebar-title">{t('ws.sharedWithMe')}</div>
            {sharedProjects.length === 0 ? (
              <p className="muted" style={{ fontSize: '0.825rem' }}>
                {t('ws.noSharedProjects')}
              </p>
            ) : (
              sharedProjects.map((sp) => (
                <Link
                  key={sp.id}
                  to={`/projects/${sp.id}`}
                  className="sidebar-item"
                >
                  <div>
                    <div>{sp.name}</div>
                    <div className="muted" style={{ fontSize: '0.75rem' }}>
                      {t('ws.fromOrg', { org: sp.org_name })}
                    </div>
                  </div>
                </Link>
              ))
            )}
          </div>
        </aside>

        <main className="workspace-main">
          {loading ? (
            <div className="card">
              <p className="muted">{t('ws.loading')}</p>
            </div>
          ) : !selectedOrg && orgs.length === 0 && sharedProjects.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', padding: 40 }}>
              <h1>{t('ws.welcomeTitle')}</h1>
              <p className="muted">
                {t('ws.welcomeDesc')}
              </p>
              <button
                type="button"
                className="btn-primary"
                style={{ width: 'auto', marginTop: 12 }}
                onClick={() => setShowCreateModal(true)}
              >
                {t('ws.createFirstOrg')}
              </button>
            </div>
          ) : selectedOrg ? (
            <div className="card">
              <div className="page-header-row">
                <div>
                  <h1>
                    {selectedOrg.organization.name}{' '}
                    <span className="badge">
                      {selectedOrg.organization.my_role}
                    </span>
                  </h1>
                </div>
                <div className="inline-row">
                  <Link
                    to={`/orgs/${selectedOrg.organization.slug}/members`}
                    className="btn-secondary"
                  >
                    {t('ws.members')}
                  </Link>
                  {selectedOrg.organization.my_role !== 'member' && (
                    <>
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ width: 'auto' }}
                        onClick={() => setShowCreateProjectModal(true)}
                      >
                        {t('ws.createProject')}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => setShowShareModal(true)}
                      >
                        {t('ws.shareExternal')}
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div style={{ margin: '16px 0' }}>
                <input
                  className="input"
                  type="search"
                  placeholder={t('ws.searchProjects')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              {filteredProjects.length === 0 ? (
                <p className="muted">
                  {t('ws.noProjectsInOrg')}
                </p>
              ) : (
                <div className="project-list">
                  {filteredProjects.map((p) => (
                    <div key={p.id} className="project-row">
                      <div>
                        <div className="project-row-title">
                          <strong>{p.name}</strong>
                          <span className="project-slug-pill">{p.slug}</span>
                        </div>
                        {p.description && (
                          <div className="muted" style={{ fontSize: '0.85rem', marginTop: 2 }}>
                            {p.description}
                          </div>
                        )}
                      </div>
                      <div className="inline-row">
                        {selectedOrg.organization.my_role !== 'member' && (
                          <Link
                            to={`/projects/${p.id}/manage`}
                            className="btn-secondary"
                          >
                            {t('ws.manageAndUpload')}
                          </Link>
                        )}
                        <Link to={`/projects/${p.id}`} className="btn-secondary">
                          {t('ws.openReader')}
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="card">
              <p className="muted">
                {t('ws.emptyPrompt')}
              </p>
            </div>
          )}
        </main>
      </div>

      {showCreateModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <div className="modal-header">
              <h2>{t('ws.createOrgModalTitle')}</h2>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setShowCreateModal(false)}
                aria-label={t('common.close')}
              >
                <CloseIcon />
              </button>
            </div>
            <form onSubmit={handleCreateOrg} className="auth-form" style={{ padding: 0, marginTop: 12 }}>
              <div className="field">
                <label htmlFor="org_name">{t('ws.orgName')}</label>
                <input
                  id="org_name"
                  className="input"
                  type="text"
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  placeholder="Acme Docs"
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="org_slug">{t('ws.orgSlugOptional')}</label>
                <input
                  id="org_slug"
                  className="input"
                  type="text"
                  value={newOrgSlug}
                  onChange={(e) => {
                    setNewOrgSlug(e.target.value);
                    setSlugError(null);
                  }}
                  placeholder="acme-docs"
                />
                {slugError && <div className="field-hint">{slugError}</div>}
              </div>
              {createError && (
                <div className="banner banner-danger">{createError}</div>
              )}
              <button
                type="submit"
                className="btn-primary"
                disabled={creatingOrg || newOrgName.trim().length < 2}
              >
                {creatingOrg ? t('ws.creatingOrg') : t('ws.createOrgSubmit')}
              </button>
            </form>
          </div>
        </div>
      )}

      {showShareModal && selectedOrg && (
        <ShareProjectsModal
          orgId={selectedOrg.organization.id}
          orgName={selectedOrg.organization.name}
          projects={selectedOrg.projects}
          onClose={() => setShowShareModal(false)}
        />
      )}

      {showCreateProjectModal && selectedOrg && (
        <CreateProjectModal
          orgId={selectedOrg.organization.id}
          orgName={selectedOrg.organization.name}
          orgSlug={selectedOrg.organization.slug}
          onClose={() => setShowCreateProjectModal(false)}
        />
      )}
    </div>
  );
}
