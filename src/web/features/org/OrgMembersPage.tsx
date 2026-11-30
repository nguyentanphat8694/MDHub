import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AccountMenu } from '../auth/AccountMenu';
import { ApiClientError } from '../auth/auth.api';
import { useI18n } from '../i18n/I18nContext';
import { orgApi, type OrgMemberItem, type OrgRole } from './org.api';

export function OrgMembersPage() {
  const { orgSlug } = useParams<{ orgSlug: string }>();
  const { t } = useI18n();

  const [orgId, setOrgId] = useState<string | null>(null);
  const [orgName, setOrgName] = useState('');
  const [myRole, setMyRole] = useState<OrgRole>('member');
  const [members, setMembers] = useState<OrgMemberItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [emailsInput, setEmailsInput] = useState('');
  const [inviteRole, setInviteRole] = useState<OrgRole>('member');
  const [submitting, setSubmitting] = useState(false);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadData = async () => {
    if (!orgSlug) return;
    setLoading(true);
    setNotFound(false);
    try {
      const details = await orgApi.getOrgDetails(orgSlug);
      setOrgId(details.organization.id);
      setOrgName(details.organization.name);
      setMyRole(details.organization.my_role);
      const mRes = await orgApi.listMembers(details.organization.id);
      setMembers(mRes.data);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 404) {
        setNotFound(true);
      } else if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [orgSlug]);

  const canManage = myRole === 'owner' || myRole === 'admin';
  const activeOwnerCount = members.filter(
    (m) => m.status === 'active' && m.role === 'owner',
  ).length;

  const handleAddMembers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orgId) return;
    const emails = emailsInput
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (emails.length === 0) return;

    setSubmitting(true);
    setErrorMsg(null);
    try {
      await orgApi.addMembers(orgId, { emails, role: inviteRole });
      setEmailsInput('');
      const mRes = await orgApi.listMembers(orgId);
      setMembers(mRes.data);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(t('common.networkErrorShort'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRoleChange = async (memberId: string, role: OrgRole) => {
    if (!orgId) return;
    setBusyMemberId(memberId);
    setErrorMsg(null);
    try {
      await orgApi.updateMemberRole(orgId, memberId, role);
      const mRes = await orgApi.listMembers(orgId);
      setMembers(mRes.data);
    } catch (err) {
      if (err instanceof ApiClientError) setErrorMsg(err.message);
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleRemove = async (memberId: string) => {
    if (!orgId) return;
    setBusyMemberId(memberId);
    setErrorMsg(null);
    try {
      await orgApi.removeMember(orgId, memberId);
      setMembers((prev) => prev.filter((m) => m.id !== memberId));
    } catch (err) {
      if (err instanceof ApiClientError) setErrorMsg(err.message);
    } finally {
      setBusyMemberId(null);
    }
  };

  if (notFound) {
    return (
      <div className="auth-shell">
        <AccountMenu />
        <main className="page-container">
          <div className="card">
            <h1>{t('ws.notFoundTitle')}</h1>
            <Link to="/workspaces" className="btn-secondary">
              {t('common.backToWorkspaces')}
            </Link>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="auth-shell">
      <AccountMenu />
      <main className="page-container" style={{ maxWidth: '900px' }}>
        <div className="card">
          <div className="page-header-row">
            <div>
              <Link to={`/orgs/${orgSlug}`} className="back-link">
                {t('members.backToOrg', { org: orgName || orgSlug || '' })}
              </Link>
              <h1 style={{ marginTop: 6 }}>
                {t('members.title')}
              </h1>
            </div>
          </div>

          {canManage && (
            <form onSubmit={handleAddMembers} className="invite-bar">
              <input
                className="input"
                type="text"
                placeholder="bob@acme.com, newbie@acme.com"
                value={emailsInput}
                onChange={(e) => setEmailsInput(e.target.value)}
              />
              <select
                className="input"
                style={{ width: 130 }}
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as OrgRole)}
              >
                <option value="member">member</option>
                <option value="admin">admin</option>
                {myRole === 'owner' && <option value="owner">owner</option>}
              </select>
              <button
                type="submit"
                className="btn-primary"
                style={{ width: 'auto', whiteSpace: 'nowrap' }}
                disabled={submitting || emailsInput.trim().length === 0}
              >
                {submitting ? t('members.adding') : t('members.addBtn')}
              </button>
            </form>
          )}

          {errorMsg && (
            <div className="banner banner-danger" role="alert" style={{ marginTop: 12 }}>
              {errorMsg}
            </div>
          )}

          {loading ? (
            <p className="muted" style={{ marginTop: 16 }}>
              {t('members.loading')}
            </p>
          ) : (
            <div className="table-scroll" style={{ marginTop: 16 }}>
              <table className="data-table">
              <thead>
                <tr>
                  <th>{t('members.colMember')}</th>
                  <th>{t('members.colRole')}</th>
                  <th>{t('members.colStatus')}</th>
                  <th>{t('members.colActions')}</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => {
                  const isLastOwner =
                    m.status === 'active' &&
                    m.role === 'owner' &&
                    activeOwnerCount <= 1;
                  const canDelete =
                    !isLastOwner &&
                    (myRole === 'owner' ||
                      (myRole === 'admin' && m.role === 'member'));

                  return (
                    <tr key={m.id}>
                      <td>
                        <div>{m.display_name || m.email}</div>
                        {m.display_name && (
                          <div className="muted" style={{ fontSize: '0.8rem' }}>
                            {m.email}
                          </div>
                        )}
                      </td>
                      <td>
                        {myRole === 'owner' ? (
                          <select
                            className="input"
                            style={{ width: 110, padding: '4px 8px' }}
                            value={m.role}
                            disabled={isLastOwner || busyMemberId === m.id}
                            onChange={(e) =>
                              void handleRoleChange(
                                m.id,
                                e.target.value as OrgRole,
                              )
                            }
                          >
                            <option value="owner">owner</option>
                            <option value="admin">admin</option>
                            <option value="member">member</option>
                          </select>
                        ) : (
                          <span>{m.role}</span>
                        )}
                      </td>
                      <td>
                        {m.status === 'active' ? 'Active' : 'Pending (7d)'}
                      </td>
                      <td>
                        {isLastOwner ? (
                          <span className="muted">{t('members.lastOwner')}</span>
                        ) : canDelete ? (
                          <button
                            type="button"
                            className="btn-danger-sm"
                            disabled={busyMemberId === m.id}
                            onClick={() => void handleRemove(m.id)}
                          >
                            {m.status === 'pending'
                              ? t('members.cancelInvite')
                              : t('members.removeMember')}
                          </button>
                        ) : (
                          <span className="muted">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
