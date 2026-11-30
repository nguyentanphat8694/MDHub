import React from 'react';
import { AccountMenu } from '../auth/AccountMenu';
import { useAuth } from '../auth/AuthContext';

export function WorkspacesPlaceholderPage() {
  const { user } = useAuth();

  return (
    <div className="auth-shell">
      <AccountMenu />
      <main className="page-container">
        <div className="card">
          <h1>Workspaces</h1>
          <p className="muted">
            Xin chào <strong>{user?.display_name}</strong> ({user?.email}). Bạn
            đã đăng nhập thành công vào MDHub.
          </p>
        </div>
      </main>
    </div>
  );
}
