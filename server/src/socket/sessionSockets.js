const { ROOMS } = require('../../../shared/contracts/socketEvents');

/**
 * A socket is authenticated once, at connection. When a session is signed out
 * (logout, revocation, password change or reset, refresh token theft) its open
 * sockets must be closed too, or they keep receiving live edits and chat.
 */
let io = null;

function setSocketServer(server) {
  io = server;
}

/**
 * Disconnect a user's sockets.
 *   { only: sid }   - just the sockets opened with that session
 *   { except: sid } - every socket except that session's
 *   {}              - all of them
 */
async function disconnectUserSockets(userId, { only = null, except = null } = {}) {
  if (!io || !userId) return 0;
  try {
    const sockets = await io.in(ROOMS.user(String(userId))).fetchSockets();
    let closed = 0;
    for (const socket of sockets) {
      const sid = socket.data?.sid || null;
      if (only && sid !== String(only)) continue;
      if (except && sid === String(except)) continue;
      socket.disconnect(true);
      closed += 1;
    }
    return closed;
  } catch (err) {
    console.error('[Socket] Failed to disconnect signed-out sockets:', err);
    return 0;
  }
}

module.exports = { setSocketServer, disconnectUserSockets };
