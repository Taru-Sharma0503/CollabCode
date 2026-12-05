import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authApi } from '../../services/authApi';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/layout/PageHeader';
import SettingsSection from '../../components/layout/SettingsSection';
import Avatar from '../../components/common/Avatar';
import Input from '../../components/common/Input';
import Button from '../../components/common/Button';
import { useToast } from '../../context/ToastContext';

export default function ProfilePage() {
  const toast = useToast();
  const { user, refreshUser } = useAuth();
  const [name, setName] = useState(user?.name || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || '');
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSuccess(false);

    try {
      await authApi.updateProfile({ name, avatarUrl: avatarUrl || null });
      await refreshUser();
      setSuccess(true);
    } catch (err) {
      toast.error(err.message || 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppLayout>
      <div className="max-w-4xl mx-auto">
        <PageHeader title="Profile" description="How you appear to collaborators — next to your cursor, in chat and in member lists." />

        <SettingsSection id="identity-h" title="Identity" description="Your name and avatar are shown to everyone in workspaces you belong to.">
          <div className="flex items-center gap-4 mb-6">
            <Avatar id={user?.id} name={name || user?.name} src={avatarUrl || user?.avatarUrl} size="lg" />
            <div className="min-w-0">
              <p className="text-[15px] font-medium text-text-main truncate">{name || user?.name}</p>
              <p className="font-mono text-2xs text-text-faint truncate">{user?.email}</p>
            </div>
          </div>

          {success && (
            <div className="alert-success mb-5 flex items-center gap-2" role="status">
              <CheckCircle2 className="w-4 h-4 text-success" />
              Profile saved.
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5 max-w-md">
            <Input label="Display name" value={name} onChange={(e) => setName(e.target.value)} required />

            <Input
              label="Avatar image URL"
              hint="optional"
              value={avatarUrl}
              onChange={(e) => setAvatarUrl(e.target.value)}
              placeholder="https://example.com/avatar.png"
            />

            <Button type="submit" variant="primary" loading={saving}>
              Save profile
            </Button>
          </form>
        </SettingsSection>
      </div>
    </AppLayout>
  );
}
