import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { BrandMarkIcon, MoonIcon, SunIcon } from '../../components/Icons';
import { LanguageToggle, useI18n } from '../i18n/I18nContext';
import { useTheme } from '../theme/ThemeContext';
import { ApiClientError, authApi, sanitizeNextPath } from './auth.api';
import { useAuth } from './AuthContext';

type AuthMode = 'login' | 'register';

export function AuthPage({ mode }: { mode: AuthMode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { user, loading: authLoading, setUser } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { t } = useI18n();

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [emailExistsHint, setEmailExistsHint] = useState(false);
  const [lockSeconds, setLockSeconds] = useState(0);
  const [canRetryNetwork, setCanRetryNetwork] = useState(false);

  const nextPath = sanitizeNextPath(searchParams.get('next'));
  const sessionExpiredNotice = searchParams.get('reason') === 'session_expired';

  // AUTH-UI1: Redirect immediately if already authenticated
  useEffect(() => {
    if (!authLoading && user) {
      navigate(nextPath, { replace: true });
    }
  }, [authLoading, user, navigate, nextPath]);

  // Lockout countdown timer (AUTH-UI1 locked state)
  useEffect(() => {
    if (lockSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setLockSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockSeconds]);

  const switchTab = (target: AuthMode) => {
    if (submitting || target === mode) return;
    setErrorBanner(null);
    setEmailExistsHint(false);
    setCanRetryNetwork(false);
    const qs = location.search;
    navigate(target === 'login' ? `/login${qs}` : `/register${qs}`);
  };

  const canSubmit =
    !submitting &&
    lockSeconds === 0 &&
    email.trim().length > 0 &&
    (mode === 'login'
      ? password.length > 0
      : displayName.trim().length > 0 && [...password].length >= 8);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setErrorBanner(null);
    setEmailExistsHint(false);
    setCanRetryNetwork(false);

    try {
      const res =
        mode === 'login'
          ? await authApi.login({ email, password })
          : await authApi.register({
              email,
              display_name: displayName,
              password,
            });
      setUser(res.user);
      navigate(nextPath, { replace: true });
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === 'invalid_credentials') {
          setErrorBanner(t('auth.invalidCredentials'));
          setPassword('');
        } else if (err.code === 'email_already_exists') {
          setEmailExistsHint(true);
        } else if (err.code === 'account_locked') {
          const secs = Number(err.details?.retry_after_seconds ?? 60);
          setLockSeconds(secs > 0 ? secs : 60);
        } else if (err.code === 'account_disabled') {
          setErrorBanner(t('auth.accountDisabled'));
        } else if (err.status >= 500 || err.code === 'network_error') {
          setErrorBanner(t('common.networkError'));
          setCanRetryNetwork(true);
        } else {
          setErrorBanner(err.message);
        }
      } else {
        setErrorBanner(t('common.networkError'));
        setCanRetryNetwork(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-shell">
      <header className="topbar">
        <div className="brand">
          <BrandMarkIcon />
          <span>MDHub</span>
          <span className="brand-sub">{t('auth.brandSub')}</span>
        </div>
        <div className="inline-row">
          <LanguageToggle />
          <button
            type="button"
            className="btn-icon"
            onClick={toggleTheme}
            title={theme === 'light' ? t('common.switchToDark') : t('common.switchToLight')}
            aria-label={theme === 'light' ? t('common.switchToDark') : t('common.switchToLight')}
          >
            {theme === 'light' ? <MoonIcon /> : <SunIcon />}
          </button>
        </div>
      </header>

      <main className="auth-main">
        <div className="auth-card">
          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={`auth-tab ${mode === 'login' ? 'active' : ''}`}
              onClick={() => switchTab('login')}
              disabled={submitting}
            >
              {t('auth.loginTab')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={`auth-tab ${mode === 'register' ? 'active' : ''}`}
              onClick={() => switchTab('register')}
              disabled={submitting}
            >
              {t('auth.registerTab')}
            </button>
          </div>

          <form className="auth-form" onSubmit={handleSubmit}>
            {sessionExpiredNotice && !errorBanner && (
              <div className="banner banner-warning" role="status">
                {t('auth.sessionExpired')}
              </div>
            )}

            {mode === 'register' && (
              <div className="field">
                <label htmlFor="display_name">{t('auth.displayName')}</label>
                <input
                  id="display_name"
                  className="input"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Alice Nguyen"
                  maxLength={100}
                  required
                />
              </div>
            )}

            <div className="field">
              <label htmlFor="email">{t('auth.email')}</label>
              <input
                id="email"
                className="input"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setEmailExistsHint(false);
                }}
                placeholder="alice@example.com"
                required
              />
              {emailExistsHint && (
                <div className="field-hint">
                  {t('auth.emailExists')}{' '}
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => switchTab('login')}
                  >
                    {t('auth.switchToLogin')}
                  </button>
                </div>
              )}
            </div>

            <div className="field">
              <label htmlFor="password">
                {t('auth.password')} {mode === 'register' && t('auth.passwordMinHint')}
              </label>
              <div className="input-wrap">
                <input
                  id="password"
                  className="input"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={
                    mode === 'login' ? 'current-password' : 'new-password'
                  }
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••••••"
                  required
                />
                <button
                  type="button"
                  className="toggle-pw"
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? t('auth.hide') : t('auth.show')}
                </button>
              </div>
            </div>

            {lockSeconds > 0 && (
              <div className="banner banner-warning" role="alert">
                {t('auth.accountLockedPrefix')} <strong>{lockSeconds}s</strong>.
              </div>
            )}

            {errorBanner && (
              <div className="banner banner-danger" role="alert">
                {errorBanner}{' '}
                {canRetryNetwork && (
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => void handleSubmit()}
                  >
                    {t('common.retry')}
                  </button>
                )}
              </div>
            )}

            <button
              type="submit"
              className="btn-primary"
              disabled={!canSubmit || authLoading}
            >
              {submitting ? t('auth.submitting') : t('auth.continue')}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
