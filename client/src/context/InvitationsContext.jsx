import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import { getSocket } from '../collaboration/socket';
import { workspaceApi } from '../services/workspaceApi';
import { SOCKET_EVENTS } from '../../../shared/contracts/socketEvents';

const InvitationsContext = createContext(null);

// Invitations the user closed with the X are remembered per user, so they stay out of the
// pop-up but remain listed under "Invitations" until accepted or declined.
const dismissedKey = (userId) => `collabcode:dismissed-invitations:${userId}`;

function readDismissed(userId) {
  try {
    const raw = localStorage.getItem(dismissedKey(userId));
    const ids = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(ids) ? ids : []);
  } catch {
    return new Set();
  }
}

export function InvitationsProvider({ children }) {
  const { user } = useAuth();
  const userId = user?.id || user?._id || null;
  const [invitations, setInvitations] = useState([]);
  const [dismissedIds, setDismissedIds] = useState(() => new Set());
  const [loading, setLoading] = useState(false);

  const upsert = useCallback((incoming) => {
    setInvitations((prev) => {
      const byId = new Map(prev.map((inv) => [inv.id, inv]));
      for (const inv of incoming) byId.set(inv.id, inv);
      return Array.from(byId.values());
    });
  }, []);

  const remove = useCallback((invitationId) => {
    setInvitations((prev) => prev.filter((inv) => inv.id !== invitationId));
  }, []);

  const refresh = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    try {
      const res = await workspaceApi.listInvitations();
      const list = res?.invitations || [];
      setInvitations(list);
      // Forget dismissals for invitations that no longer exist.
      setDismissedIds((prev) => {
        const live = new Set(list.map((inv) => inv.id));
        const next = new Set([...prev].filter((id) => live.has(id)));
        localStorage.setItem(dismissedKey(userId), JSON.stringify([...next]));
        return next;
      });
    } catch (err) {
      console.warn('[Invitations] Failed to load pending invitations:', err.message);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setInvitations([]);
      setDismissedIds(new Set());
      return undefined;
    }

    setDismissedIds(readDismissed(userId));
    refresh();

    const socket = getSocket();
    const handleReceived = ({ invitation } = {}) => {
      if (!invitation?.id) return;
      // A re-sent invitation should pop up again even if the old one was dismissed.
      setDismissedIds((prev) => {
        if (!prev.has(invitation.id)) return prev;
        const next = new Set(prev);
        next.delete(invitation.id);
        localStorage.setItem(dismissedKey(userId), JSON.stringify([...next]));
        return next;
      });
      upsert([invitation]);
    };
    socket?.on(SOCKET_EVENTS.INVITATION_RECEIVED, handleReceived);
    return () => socket?.off(SOCKET_EVENTS.INVITATION_RECEIVED, handleReceived);
  }, [userId, refresh, upsert]);

  const dismiss = useCallback(
    (invitationId) => {
      if (!userId) return;
      setDismissedIds((prev) => {
        const next = new Set(prev);
        next.add(invitationId);
        localStorage.setItem(dismissedKey(userId), JSON.stringify([...next]));
        return next;
      });
    },
    [userId]
  );

  /** Accepts an invitation and resolves with the workspace id to open. */
  const accept = useCallback(
    async (invitation) => {
      const res = await workspaceApi.acceptInvitation(invitation.id);
      remove(invitation.id);
      return res?.workspace?.id || invitation.workspace?.id || null;
    },
    [remove]
  );

  const decline = useCallback(
    async (invitation) => {
      await workspaceApi.declineInvitation(invitation.id);
      remove(invitation.id);
    },
    [remove]
  );

  const value = useMemo(() => {
    const popupQueue = invitations.filter((inv) => !dismissedIds.has(inv.id));
    return { invitations, popupQueue, loading, refresh, dismiss, accept, decline };
  }, [invitations, dismissedIds, loading, refresh, dismiss, accept, decline]);

  return <InvitationsContext.Provider value={value}>{children}</InvitationsContext.Provider>;
}

export function useInvitations() {
  const ctx = useContext(InvitationsContext);
  if (!ctx) throw new Error('useInvitations must be used inside InvitationsProvider');
  return ctx;
}
