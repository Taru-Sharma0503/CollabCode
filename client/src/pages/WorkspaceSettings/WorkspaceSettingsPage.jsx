import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { ArrowLeft, Trash2, UserX } from 'lucide-react';
import { workspaceApi } from '../../services/workspaceApi';
import AppLayout from '../../components/layout/AppLayout';
import PageHeader from '../../components/layout/PageHeader';
import SettingsSection from '../../components/layout/SettingsSection';
import Avatar from '../../components/common/Avatar';
import Input from '../../components/common/Input';
import Button from '../../components/common/Button';
import { useToast } from '../../context/ToastContext';

export default function WorkspaceSettingsPage() {
  const toast = useToast();
  const { workspaceId } = useParams();
  const navigate = useNavigate();

  const [workspace, setWorkspace] = useState(null);
  const [members, setMembers] = useState([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    async function loadData() {
      try {
        const [wsData, membersData] = await Promise.all([
          workspaceApi.getById(workspaceId),
          workspaceApi.getMembers(workspaceId)
        ]);

        setWorkspace(wsData.workspace);
        setName(wsData.workspace.name);
        setDescription(wsData.workspace.description || '');
        setMembers(membersData.members || []);
      } catch (err) {
        console.error('Failed to load settings:', err);
      }
    }

    loadData();
  }, [workspaceId]);

  const handleUpdate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await workspaceApi.update(workspaceId, { name, description });
      toast.success('Workspace updated successfully.');
    } catch (err) {
      toast.error(err.message || 'Failed to update workspace.');
    } finally {
      setSaving(false);
    }
  };

  const handleRoleChange = async (userId, newRole) => {
    try {
      await workspaceApi.updateMemberRole(workspaceId, userId, newRole);
      setMembers((prev) =>
        prev.map((m) => (m.userId === userId ? { ...m, role: newRole } : m))
      );
    } catch (err) {
      toast.error(err.message || 'Failed to update member role.');
    }
  };

  const handleRemoveMember = async (userId) => {
    if (!window.confirm('Remove this collaborator from the workspace?')) return;

    try {
      await workspaceApi.removeMember(workspaceId, userId);
      setMembers((prev) => prev.filter((m) => m.userId !== userId));
    } catch (err) {
      toast.error(err.message || 'Failed to remove member.');
    }
  };

  const handleDeleteWorkspace = async () => {
    const confirmation = prompt(`To delete this workspace permanently, type "${workspace?.name}":`);
    if (confirmation !== workspace?.name) {
      toast.error('Workspace name does not match. Deletion aborted.');
      return;
    }

    setDeleting(true);
    try {
      await workspaceApi.delete(workspaceId);
      navigate('/dashboard');
    } catch (err) {
      toast.error(err.message || 'Failed to delete workspace.');
    } finally {
      setDeleting(false);
    }
  };

  if (!workspace) return null;

  return (
    <AppLayout>
      <div className="max-w-4xl mx-auto">
        <PageHeader
          trail={[
            { label: 'workspaces', to: '/dashboard' },
            { label: workspace.name, to: `/workspaces/${workspaceId}` },
            { label: 'settings' }
          ]}
          title="Workspace settings"
          actions={
            <Link to={`/workspaces/${workspaceId}`}>
              <Button variant="secondary" icon={ArrowLeft}>
                Overview
              </Button>
            </Link>
          }
        />

        <SettingsSection id="general-h" title="General" description="Shown on the workspace page and in everyone's workspace list.">
          <form onSubmit={handleUpdate} className="space-y-5 max-w-md">
            <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} required />
            <Input label="Description" hint="optional" value={description} onChange={(e) => setDescription(e.target.value)} />
            <Button type="submit" variant="primary" loading={saving}>
              Save changes
            </Button>
          </form>
        </SettingsSection>

        <SettingsSection
          id="members-h"
          title="Members & roles"
          description="Admins can manage files and members. The owner's role can't be changed here."
        >
          <ul className="border-t border-border">
            {members.map((m) => (
              <li key={m.id} className="py-3 flex items-center justify-between gap-3 border-b border-border">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar id={m.user?.id || m.userId} name={m.user?.name} src={m.user?.avatarUrl} size="md" />
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-text-main truncate">{m.user?.name}</p>
                    <p className="font-mono text-2xs text-text-faint truncate">{m.user?.email}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {m.role === 'owner' ? (
                    <span className="tag">owner</span>
                  ) : (
                    <>
                      <select
                        value={m.role}
                        onChange={(e) => handleRoleChange(m.userId, e.target.value)}
                        aria-label={`Role for ${m.user?.name}`}
                        className="h-7 rounded-[3px] bg-bg-editor border border-border pl-2 text-xs text-text-main hover:border-border-strong focus:outline-none focus:border-accent"
                      >
                        <option value="member">Member</option>
                        <option value="admin">Admin</option>
                      </select>
                      <button
                        onClick={() => handleRemoveMember(m.userId)}
                        className="p-1.5 rounded-[3px] text-text-faint hover:text-error hover:bg-bg-raised transition-colors"
                        title={`Remove ${m.user?.name}`}
                        aria-label={`Remove ${m.user?.name}`}
                      >
                        <UserX className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </SettingsSection>

        {workspace.role === 'owner' && (
          <SettingsSection id="danger-h" title="Delete workspace" tone="danger" description="This cannot be undone.">
            <div className="rounded-surface border border-error/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <p className="text-[13px] leading-5 text-text-muted max-w-sm">
                Permanently removes <span className="text-text-main font-medium">{workspace.name}</span> with all of its
                files, revisions, comments and run history.
              </p>
              <Button variant="danger" onClick={handleDeleteWorkspace} loading={deleting} icon={Trash2}>
                Delete workspace
              </Button>
            </div>
          </SettingsSection>
        )}
      </div>
    </AppLayout>
  );
}
