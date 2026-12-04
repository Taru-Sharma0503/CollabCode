import React, { useCallback, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useInvitations } from '../../context/InvitationsContext';
import Modal from '../common/Modal';
import Button from '../common/Button';

/**
 * Pops up workspace invitations addressed to the signed-in user.
 * Closing it with the X moves the invitation to the Invitations page instead of losing it.
 */
export default function InvitationPrompt({ onAccepted }) {
  const { user } = useAuth();
  const { popupQueue, dismiss, accept, decline } = useInvitations();
  const [busy, setBusy] = useState(null); // 'accept' | 'decline' | null
  const [error, setError] = useState(null);

  const current = popupQueue[0];

  const handleClose = useCallback(() => {
    if (!current || busy) return;
    setError(null);
    dismiss(current.id);
  }, [current, busy, dismiss]);

  const respond = async (action) => {
    if (!current) return;
    setBusy(action);
    setError(null);
    try {
      if (action === 'accept') {
        const workspaceId = await accept(current);
        onAccepted?.(workspaceId);
      } else {
        await decline(current);
      }
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  if (!user || !current) return null;

  const inviterName = current.invitedBy?.name || current.invitedBy?.email || 'Someone';
  const workspaceName = current.workspace?.name || 'a workspace';

  return (
    <Modal isOpen onClose={handleClose} title="Workspace invitation">
      <div className="space-y-4">
        <div className="flex items-start space-x-3">
          <div className="w-10 h-10 shrink-0 rounded-full bg-accent/20 border border-accent/40 flex items-center justify-center">
            <UserPlus className="w-5 h-5 text-accent" />
          </div>
          <div className="space-y-1">
            <p className="text-sm text-text-main">
              <span className="font-semibold">{inviterName}</span> invited you to collaborate on{' '}
              <span className="font-semibold">{workspaceName}</span>.
            </p>
            <p className="text-xs text-text-muted">
              You&apos;ll join as <span className="capitalize">{current.role}</span>.
              {current.workspace?.description ? ` ${current.workspace.description}` : ''}
            </p>
          </div>
        </div>

        {error && (
          <div className="p-2.5 bg-error/15 border border-error/30 rounded-surface text-xs text-error">{error}</div>
        )}

        {popupQueue.length > 1 && (
          <p className="text-xs text-text-muted">
            {popupQueue.length - 1} more invitation{popupQueue.length > 2 ? 's' : ''} waiting.
          </p>
        )}

        <p className="text-xs text-text-muted">
          Not ready to decide? Close this and you&apos;ll find it under <span className="font-semibold">Invitations</span> in
          the sidebar.
        </p>

        <div className="flex justify-end space-x-2 pt-1">
          <Button variant="secondary" onClick={() => respond('decline')} loading={busy === 'decline'} disabled={!!busy}>
            Decline
          </Button>
          <Button variant="primary" onClick={() => respond('accept')} loading={busy === 'accept'} disabled={!!busy}>
            Accept &amp; start collaborating
          </Button>
        </div>
      </div>
    </Modal>
  );
}
