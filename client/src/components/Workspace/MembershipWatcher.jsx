import { useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { getSocket } from '../../collaboration/socket';
import { SOCKET_EVENTS } from '../../../../shared/contracts/socketEvents';

/**
 * Sends the user back to the dashboard if they stop being a member of the workspace
 * they're looking at (they left in another tab, or an admin removed them).
 */
export default function MembershipWatcher({ router }) {
  const { user } = useAuth();
  const userId = user?.id || user?._id || null;

  useEffect(() => {
    if (!userId) return undefined;
    const socket = getSocket();
    if (!socket) return undefined;

    const handleMemberLeft = ({ workspaceId, userId: leftUserId } = {}) => {
      if (!workspaceId || String(leftUserId) !== String(userId)) return;
      const path = router.state.location.pathname;
      if (path === `/workspaces/${workspaceId}` || path.startsWith(`/workspaces/${workspaceId}/`)) {
        router.navigate('/dashboard', { replace: true });
      }
    };

    socket.on(SOCKET_EVENTS.MEMBER_LEFT, handleMemberLeft);
    return () => socket.off(SOCKET_EVENTS.MEMBER_LEFT, handleMemberLeft);
  }, [userId, router]);

  return null;
}
