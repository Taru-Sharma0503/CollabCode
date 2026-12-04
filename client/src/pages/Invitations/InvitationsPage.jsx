import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mail, UserPlus, Clock } from 'lucide-react';
import { useInvitations } from '../../context/InvitationsContext';
import AppLayout from '../../components/layout/AppLayout';
import Button from '../../components/common/Button';

function InvitationRow({ invitation }) {
  const navigate = useNavigate();
  const { accept, decline } = useInvitations();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  const respond = async (action) => {
    setBusy(action);
    setError(null);
    try {
      if (action === 'accept') {
        const workspaceId = await accept(invitation);
        navigate(workspaceId ? `/workspaces/${workspaceId}/editor` : '/dashboard');
      } else {
        await decline(invitation);
      }
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
      setBusy(null);
    }
  };

  const inviterName = invitation.invitedBy?.name || invitation.invitedBy?.email || 'Someone';

  return (
    <li className="rounded-surface bg-bg-card border border-border p-4 space-y-3">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start space-x-3 min-w-0">
          <div className="w-10 h-10 shrink-0 rounded-full bg-accent/20 border border-accent/40 flex items-center justify-center">
            <UserPlus className="w-5 h-5 text-accent" />
          </div>
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-semibold text-text-main truncate">
              {invitation.workspace?.name || 'Workspace'}
            </p>
            <p className="text-xs text-text-muted">
              Invited by <span className="text-text-main">{inviterName}</span> as{' '}
              <span className="capitalize text-text-main">{invitation.role}</span>
            </p>
            {invitation.workspace?.description && (
              <p className="text-xs text-text-muted line-clamp-2">{invitation.workspace.description}</p>
            )}
            {invitation.expiresAt && (
              <p className="flex items-center text-[11px] text-text-muted">
                <Clock className="w-3 h-3 mr-1" />
                Expires {new Date(invitation.expiresAt).toLocaleDateString()}
              </p>
            )}
          </div>
        </div>
        <div className="flex shrink-0 space-x-2">
          <Button variant="secondary" size="sm" onClick={() => respond('decline')} loading={busy === 'decline'} disabled={!!busy}>
            Decline
          </Button>
          <Button variant="primary" size="sm" onClick={() => respond('accept')} loading={busy === 'accept'} disabled={!!busy}>
            Accept
          </Button>
        </div>
      </div>
      {error && (
        <div className="p-2.5 bg-error/15 border border-error/30 rounded-surface text-xs text-error">{error}</div>
      )}
    </li>
  );
}

export default function InvitationsPage() {
  const { invitations, loading } = useInvitations();

  return (
    <AppLayout>
      <div className="max-w-4xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text-main">Pending invitations</h1>
          <p className="text-sm text-text-muted">Workspaces you&apos;ve been invited to but haven&apos;t answered yet.</p>
        </div>

        {loading && invitations.length === 0 ? (
          <div className="h-24 rounded-surface bg-bg-card border border-border animate-pulse" />
        ) : invitations.length === 0 ? (
          <div className="rounded-surface bg-bg-card border border-border p-12 text-center space-y-3 max-w-lg mx-auto">
            <div className="w-12 h-12 rounded-full bg-accent/20 border border-accent/40 flex items-center justify-center mx-auto text-accent">
              <Mail className="w-6 h-6" />
            </div>
            <h3 className="text-base font-semibold text-text-main">No pending invitations</h3>
            <p className="text-xs text-text-muted">When someone invites you to a workspace, it will show up here.</p>
          </div>
        ) : (
          <ul className="space-y-3">
            {invitations.map((inv) => (
              <InvitationRow key={inv.id} invitation={inv} />
            ))}
          </ul>
        )}
      </div>
    </AppLayout>
  );
}
