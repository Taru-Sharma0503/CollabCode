import React, { useState, useEffect } from 'react';
import { Laptop, CheckCircle2 } from 'lucide-react';
import { authApi } from '../../services/authApi';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/layout/PageHeader';
import SettingsSection from '../../components/layout/SettingsSection';
import ThemeSwitcher from '../../components/common/ThemeSwitcher';
import Input from '../../components/common/Input';
import Button from '../../components/common/Button';
import { useToast } from '../../context/ToastContext';

export default function AccountSettingsPage() {
  const toast = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState(false);
  const [passwordError, setPasswordError] = useState(null);

  const [sessions, setSessions] = useState([]);
  const [loadingSessions, setLoadingSessions] = useState(true);

  const fetchSessions = async () => {
    try {
      const data = await authApi.getSessions();
      setSessions(data.sessions || []);
    } catch (err) {
      console.warn('Failed to load sessions:', err);
    } finally {
      setLoadingSessions(false);
    }
  };

  useEffect(() => {
    fetchSessions();
  }, []);

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(false);

    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }

    setSavingPassword(true);
    try {
      await authApi.updatePassword({ currentPassword, newPassword, confirmPassword });
      setPasswordSuccess(true);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPasswordError(err.message || 'Failed to update password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleRevokeSession = async (sessionId) => {
    try {
      await authApi.revokeSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch (err) {
      toast.error(err.message || 'Failed to revoke session.');
    }
  };

  return (
    <AppLayout>
      <div className="max-w-4xl mx-auto">
        <PageHeader title="Account" description="Appearance, password and the devices currently signed in to your account." />

        <SettingsSection
          id="appearance-h"
          title="Appearance"
          description="System follows your operating system's light or dark setting. Saved on this device."
        >
          <ThemeSwitcher />
        </SettingsSection>

        <SettingsSection id="password-h" title="Password" description="Use at least 8 characters. You'll need your current password to change it.">
          {passwordSuccess && (
            <div className="alert-success mb-5 flex items-center gap-2" role="status">
              <CheckCircle2 className="w-4 h-4 text-success" />
              Password updated.
            </div>
          )}

          {passwordError && <div className="alert-error mb-5" role="alert">{passwordError}</div>}

          <form onSubmit={handlePasswordSubmit} className="space-y-5 max-w-md">
            <Input
              label="Current password"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
            <Input
              label="New password"
              hint="8 characters minimum"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <Input
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
            />
            <Button type="submit" variant="primary" loading={savingPassword}>
              Update password
            </Button>
          </form>
        </SettingsSection>

        <SettingsSection id="sessions-h" title="Sessions" description="Browsers signed in to your account. Revoke any you don't recognise.">
          {loadingSessions ? (
            <p className="font-mono text-xs text-text-faint">loading sessions…</p>
          ) : sessions.length === 0 ? (
            <p className="text-[13px] text-text-muted">No active sessions found.</p>
          ) : (
            <ul className="border-t border-border">
              {sessions.map((s) => (
                <li key={s.id} className="py-3 flex items-center justify-between gap-4 border-b border-border">
                  <div className="flex items-start gap-3 min-w-0">
                    <Laptop className="w-4 h-4 mt-0.5 shrink-0 text-text-faint" strokeWidth={1.75} />
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-text-main truncate">{s.deviceInfo || 'Web browser'}</p>
                      <p className="font-mono text-2xs text-text-faint">
                        last active {new Date(s.lastActiveAt).toLocaleString()}
                      </p>
                    </div>
                  </div>
                  <Button size="sm" variant="danger" onClick={() => handleRevokeSession(s.id)}>
                    Revoke
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </SettingsSection>
      </div>
    </AppLayout>
  );
}
