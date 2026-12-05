const awarenessManager = require('../../collaboration/awarenessManager');
const { SOCKET_EVENTS, ROOMS } = require('../../../../shared/contracts/socketEvents');
const { PRESENCE_STATUS } = require('../../../../shared/contracts/constants');
const { isObjectIdString } = require('../../utils/ids');

function registerPresenceHandlers(io, socket) {
  socket.on(SOCKET_EVENTS.PRESENCE_UPDATE, (data) => {
    try {
      const { workspaceId, status, cursor } = data || {};
      if (!isObjectIdString(workspaceId)) return;
      // Broadcast to other members as-is, so only accept a plain id (or null to clear it).
      const activeFileId = isObjectIdString(data.activeFileId) ? data.activeFileId : data.activeFileId === null ? null : undefined;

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
