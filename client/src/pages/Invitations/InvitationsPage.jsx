import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useInvitations } from '../../context/InvitationsContext';
import AppLayout from '../../components/layout/AppLayout';
import Button from '../../components/common/Button';
import Avatar from '../../components/common/Avatar';
import PageHeader from '../../components/layout/PageHeader';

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
    <li className="py-5 border-b border-border">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <Avatar id={invitation.invitedBy?.id} name={inviterName} src={invitation.invitedBy?.avatarUrl} size="md" />
          <div className="min-w-0">
            <p className="text-[15px] font-medium text-text-main truncate">{invitation.workspace?.name || 'Workspace'}</p>
            <p className="text-[13px] text-text-muted">
              {inviterName} invited you as <span className="text-text-main">{invitation.role}</span>
            </p>
            {invitation.workspace?.description && (
              <p className="mt-1 text-[13px] text-text-muted line-clamp-2">{invitation.workspace.description}</p>
            )}
            {invitation.expiresAt && (
              <p className="mt-1.5 font-mono text-2xs text-text-faint">
                expires {new Date(invitation.expiresAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
              </p>
            )}
          </div>
        </div>
        <div className="flex shrink-0 gap-2 sm:pt-0.5 pl-11 sm:pl-0">
          <Button variant="ghost" size="sm" onClick={() => respond('decline')} loading={busy === 'decline'} disabled={!!busy}>
            Decline
          </Button>
          <Button variant="primary" size="sm" onClick={() => respond('accept')} loading={busy === 'accept'} disabled={!!busy}>
            Accept
          </Button>
        </div>
      </div>
      {error && <div className="alert-error mt-3" role="alert">{error}</div>}
    </li>
  );
}

export default function InvitationsPage() {
  const { invitations, loading } = useInvitations();

  return (
    <AppLayout>
      <div className="max-w-4xl mx-auto">
        <PageHeader
          title="Invitations"
          meta={invitations.length > 0 ? <span className="font-mono text-xs text-text-faint">{invitations.length}</span> : null}
          description="Workspaces you've been invited to but haven't answered yet."
        />

        {loading && invitations.length === 0 ? (
          <p className="py-6 font-mono text-xs text-text-faint" aria-busy="true">loading…</p>
        ) : invitations.length === 0 ? (
          <div className="py-12 max-w-md">
            <p className="font-mono text-xs text-text-faint mb-2">inbox · 0</p>
            <p className="text-[15px] font-medium text-text-main">Nothing waiting for you</p>
            <p className="mt-1 text-[13px] leading-5 text-text-muted">
              When someone invites your email to a workspace, it shows up here and as a pop-up while you're signed in.
            </p>
          </div>
        ) : (
          <ul>
            {invitations.map((inv) => (
              <InvitationRow key={inv.id} invitation={inv} />
            ))}
          </ul>
        )}
      </div>
    </AppLayout>
  );
}
