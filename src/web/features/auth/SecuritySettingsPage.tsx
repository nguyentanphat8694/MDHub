import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '../i18n/I18nContext';
import { AccountMenu } from './AccountMenu';
import { ApiClientError, authApi } from './auth.api';
import { useAuth } from './AuthContext';

export function SecuritySettingsPage() {
  const navigate = useNavigate();
  const { setUser } = useAuth();
  const { t } = useI18n();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [wrongCurrentError, setWrongCurrentError] = useState<string | null>(
    null,
  );
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  const canSubmit =
    !submitting &&
    currentPassword.length > 0 &&
    [...newPassword].length >= 8 &&
    newPassword === confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setWrongCurrentError(null);
    setErrorBanner(null);
    setSuccessBanner(null);

    try {
      const res = await authApi.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccessBanner(
        t('security.success', { count: res.revoked_other_sessions }),
      );
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === 'unauthenticated') {
          setUser(null);
          navigate('/login?next=%2Fsettings%2Fsecurity&reason=session_expired', {
            replace: true,
          });
          return;
        }
        if (err.code === 'invalid_current_password') {
          setWrongCurrentError(t('security.wrongCurrentPassword'));
          return;
        }
        setErrorBanner(err.message);
      } else {
        setErrorBanner(t('common.networkErrorShort'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-shell">
      <AccountMenu />
      <main className="page-container">
        <div className="card">
          <h1>{t('security.title')}</h1>
          <p className="muted">
            {t('security.subtitle')}
          </p>

          <form
            className="auth-form"
            style={{ padding: '16px 0 0' }}
            onSubmit={handleSubmit}
          >
            {successBanner && (
              <div className="banner banner-success" role="status">
                {successBanner}
              </div>
            )}

            {errorBanner && (
              <div className="banner banner-danger" role="alert">
                {errorBanner}
              </div>
            )}

            <div className="field">
              <label htmlFor="current_password">{t('security.currentPassword')}</label>
              <input
                id="current_password"
                className="input"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  setWrongCurrentError(null);
                }}
                required
              />
              {wrongCurrentError && (
                <div className="field-hint">{wrongCurrentError}</div>
              )}
            </div>

            <div className="field">
              <label htmlFor="new_password">
                {t('security.newPassword')}
              </label>
              <input
                id="new_password"
                className="input"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="confirm_password">{t('security.confirmPassword')}</label>
              <input
                id="confirm_password"
                className="input"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
              {confirmPassword.length > 0 && newPassword !== confirmPassword && (
                <div className="field-hint">{t('security.passwordMismatch')}</div>
              )}
            </div>

            <button type="submit" className="btn-primary" disabled={!canSubmit}>
              {submitting
                ? t('security.updating')
                : t('security.submit')}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
