const awarenessManager = require('../../collaboration/awarenessManager');
const { SOCKET_EVENTS, ROOMS } = require('../../../../shared/contracts/socketEvents');
const { PRESENCE_STATUS } = require('../../../../shared/contracts/constants');

function registerPresenceHandlers(io, socket) {
  socket.on(SOCKET_EVENTS.PRESENCE_UPDATE, (data) => {
    try {
      const { workspaceId, activeFileId, status, cursor } = data || {};
      if (!workspaceId) return;

      // Presence can only be published into workspaces this socket has joined
      // (workspace:join verifies membership).
      if (!socket.rooms.has(ROOMS.workspace(workspaceId))) return;

      const safeStatus = Object.values(PRESENCE_STATUS).includes(status) ? status : PRESENCE_STATUS.ACTIVE;
      const safeCursor = cursor && typeof cursor === 'object'
        ? {
            lineNumber: Number(cursor.lineNumber) || 1,
            column: Number(cursor.column) || 1,
            isTyping: Boolean(cursor.isTyping)
          }
        : cursor === null ? null : undefined;

      const updated = awarenessManager.setPresence(workspaceId, socket.user, {
        status: safeStatus,
        activeFileId,
        cursor: safeCursor,
        socketId: socket.id
      });

      // Broadcast to everyone else in the workspace
      socket.to(ROOMS.workspace(workspaceId)).emit(SOCKET_EVENTS.PRESENCE_UPDATED, updated);
    } catch (err) {
      console.error('[Socket] presence:update error:', err);
    }
  });
}

module.exports = registerPresenceHandlers;
