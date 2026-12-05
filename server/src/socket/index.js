const { verifyAccessToken } = require('../utils/token');
const { SOCKET_EVENTS, ROOMS } = require('../../../shared/contracts/socketEvents');
const registerWorkspaceHandlers = require('./handlers/workspace.handler');
const registerPresenceHandlers = require('./handlers/presence.handler');
const registerDocumentHandlers = require('./handlers/document.handler');
const { releaseDocumentIfUnused } = require('./handlers/document.handler');
const registerChatHandlers = require('./handlers/chat.handler');
const awarenessManager = require('../collaboration/awarenessManager');
const { setSocketServer } = require('./sessionSockets');

function initSocketIO(io) {
  setSocketServer(io);

  // Authentication middleware for Socket.IO
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token ||
      (socket.handshake.headers.authorization && socket.handshake.headers.authorization.split(' ')[1]);

    if (!token) {
      return next(new Error('Authentication token required'));
    }

    const payload = verifyAccessToken(token);
    if (!payload || !payload.id) {
      return next(new Error('Invalid or expired authentication token'));
    }

    socket.user = {
      id: payload.id,
      name: payload.name,
      avatarUrl: payload.avatarUrl || null
    };
    // Kept in socket.data so it is visible through fetchSockets() when a session is signed out.
    socket.data.sid = payload.sid || null;
    socket.data.tokenExpiresAt = payload.exp ? payload.exp * 1000 : null;

    next();
  });

  io.on('connection', (socket) => {
    // The token was only checked at the handshake: close the connection when it expires.
    // The client then refreshes its token and reconnects.
    if (socket.data.tokenExpiresAt) {
      const expiryTimer = setTimeout(() => socket.disconnect(true), Math.max(0, socket.data.tokenExpiresAt - Date.now()));
      socket.on('disconnect', () => clearTimeout(expiryTimer));
    }

    // Join personal user room for direct notifications
    socket.join(ROOMS.user(socket.user.id));

    // Register event handlers
    registerWorkspaceHandlers(io, socket);
    registerPresenceHandlers(io, socket);
    registerDocumentHandlers(io, socket);
    registerChatHandlers(io, socket);

    // Remember which documents this socket had open, so they can be released from
    // memory once the last editor disconnects ('disconnecting' still has socket.rooms).
    let openDocuments = [];
    socket.on('disconnecting', () => {
      openDocuments = Array.from(socket.rooms)
        .filter((room) => room.startsWith('document:'))
        .map((room) => {
          const [, workspaceId, fileId] = room.split(':');
          return { workspaceId, fileId };
        });
    });

    socket.on('disconnect', (reason) => {
      for (const { workspaceId, fileId } of openDocuments) {
        releaseDocumentIfUnused(io, workspaceId, fileId);
      }

      // Clean up presence across all rooms
      const removedEntries = awarenessManager.removeSocketFromAll(socket.id, socket.user.id);
      for (const { workspaceId, presence } of removedEntries) {
        io.to(ROOMS.workspace(workspaceId)).emit(SOCKET_EVENTS.PRESENCE_UPDATED, presence);
      }
    });
  });

  return io;
}

module.exports = {
  initSocketIO
};
