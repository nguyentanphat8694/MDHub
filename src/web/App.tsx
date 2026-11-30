import React from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom';
import { AuthProvider, useAuth } from './features/auth/AuthContext';
import { I18nProvider, useI18n } from './features/i18n/I18nContext';
import { ThemeProvider } from './features/theme/ThemeContext';
import { AuthPage } from './features/auth/AuthPage';
import { SecuritySettingsPage } from './features/auth/SecuritySettingsPage';
import { OrgMembersPage } from './features/org/OrgMembersPage';
import { WorkspacesPage } from './features/org/WorkspacesPage';
import { ProjectManagePage } from './features/proj/ProjectManagePage';
import { ProjectViewerPage } from './features/viewer/project-viewer-page';

function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const { t } = useI18n();
  const location = useLocation();

  if (loading) {
    return (
      <div className="auth-main">
        <p className="muted">{t('app.checkingSession')}</p>
      </div>
    );
  }

  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }

  return <>{children}</>;
}

export function App() {
  return (
    <I18nProvider>
      <ThemeProvider>
        <BrowserRouter>
          <AuthProvider>
            <Routes>
          <Route path="/login" element={<AuthPage mode="login" />} />
          <Route path="/register" element={<AuthPage mode="register" />} />
          <Route
            path="/settings/security"
            element={
              <RequireAuth>
                <SecuritySettingsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/workspaces"
            element={
              <RequireAuth>
                <WorkspacesPage />
              </RequireAuth>
            }
          />
          <Route
            path="/orgs/:orgSlug"
            element={
              <RequireAuth>
                <WorkspacesPage />
              </RequireAuth>
            }
          />
          <Route
            path="/orgs/:orgSlug/members"
            element={
              <RequireAuth>
                <OrgMembersPage />
              </RequireAuth>
            }
          />
          <Route
            path="/projects/:projectId/manage"
            element={
              <RequireAuth>
                <ProjectManagePage />
              </RequireAuth>
            }
          />
          <Route
            path="/projects/:projectId"
            element={
              <RequireAuth>
                <ProjectViewerPage />
              </RequireAuth>
            }
          />
            <Route path="*" element={<Navigate to="/workspaces" replace />} />
            </Routes>
          </AuthProvider>
        </BrowserRouter>
      </ThemeProvider>
    </I18nProvider>
  );
}
