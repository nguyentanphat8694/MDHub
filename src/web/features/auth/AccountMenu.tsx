import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BrandMarkIcon, ChevronDownIcon, MoonIcon, SunIcon } from '../../components/Icons';
import { LanguageToggle, useI18n } from '../i18n/I18nContext';
import { useTheme } from '../theme/ThemeContext';
import { useAuth } from './AuthContext';

export function AccountMenu() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { t } = useI18n();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  if (!user) return null;

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setLoggingOut(false);
      setOpen(false);
    }
  };

  return (
    <header className="topbar">
      <Link to="/workspaces" className="brand">
        <BrandMarkIcon />
        <span>MDHub</span>
      </Link>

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

        <div className="user-menu">
        <button
          type="button"
          className="user-menu-btn"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          <span className="user-avatar" aria-hidden="true">
            {(user.display_name || user.email || '?').charAt(0)}
          </span>
          <span>{user.display_name}</span>
          <ChevronDownIcon />
        </button>

        {open && (
          <div className="user-dropdown" role="menu">
            <div className="dropdown-email" title={user.email}>
              {user.email}
            </div>
            <Link
              to="/settings/security"
              className="dropdown-item"
              role="menuitem"
              onClick={() => setOpen(false)}
            >
              {t('auth.securityMenu')}
            </Link>
            <button
              type="button"
              className="dropdown-item"
              role="menuitem"
              disabled={loggingOut}
              onClick={() => void handleLogout()}
            >
              {loggingOut ? t('auth.loggingOut') : t('auth.logout')}
            </button>
          </div>
        )}
        </div>
      </div>
    </header>
  );
}
