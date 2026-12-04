import React, { useCallback, useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { getSocket } from '../../collaboration/socket';
import { workspaceApi } from '../../services/workspaceApi';
import { SOCKET_EVENTS } from '../../../../shared/contracts/socketEvents';
import Modal from '../common/Modal';
import Button from '../common/Button';

/**
 * Shows workspace invitations addressed to the signed-in user as a pop-up.
 * Pending invitations are loaded on login, and new ones arrive live over the socket.
 */
export default function InvitationPrompt({ onAccepted }) {
  const { user } = useAuth();
  const [queue, setQueue] = useState([]);
  const [busy, setBusy] = useState(null); // 'accept' | 'decline' | null
  const [error, setError] = useState(null);

  const enqueue = useCallback((invitations) => {
    setQueue((prev) => {
      const byId = new Map(prev.map((inv) => [inv.id, inv]));
      for (const inv of invitations) byId.set(inv.id, inv);
      return Array.from(byId.values());
    });
  }, []);

  useEffect(() => {
    if (!user) {
      setQueue([]);
      return undefined;
    }

    let cancelled = false;
    workspaceApi
      .listInvitations()
      .then((res) => {
        if (!cancelled) enqueue(res?.invitations || []);
      })
      .catch((err) => console.warn('[Invitations] Failed to load pending invitations:', err.message));

    const socket = getSocket();
    const handleReceived = ({ invitation } = {}) => {
      if (invitation?.id) enqueue([invitation]);
    };
    socket?.on(SOCKET_EVENTS.INVITATION_RECEIVED, handleReceived);

    return () => {
      cancelled = true;
      socket?.off(SOCKET_EVENTS.INVITATION_RECEIVED, handleReceived);
    };
  }, [user, enqueue]);

  const current = queue[0];

  const dismissCurrent = useCallback(() => {
    setError(null);
    setQueue((prev) => prev.slice(1));
  }, []);

  const respond = async (action) => {
    if (!current) return;
    setBusy(action);
    setError(null);
    try {
      if (action === 'accept') {
        const res = await workspaceApi.acceptInvitation(current.id);
        dismissCurrent();
        onAccepted?.(res?.workspace?.id || current.workspace?.id);
      } else {
        await workspaceApi.declineInvitation(current.id);
        dismissCurrent();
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
    // Closing without answering just hides it for now; it comes back on the next login.
    <Modal isOpen onClose={dismissCurrent} title="Workspace invitation">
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

        {queue.length > 1 && (
          <p className="text-xs text-text-muted">
            {queue.length - 1} more invitation{queue.length > 2 ? 's' : ''} waiting.
          </p>
        )}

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
