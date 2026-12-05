process.env.NODE_ENV = 'test';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const request = require('supertest');
const ioClient = require('socket.io-client');
const Y = require('yjs');
const app = require('../app');
const { connectDatabase, disconnectDatabase } = require('../config/database');
const { createSocketServer } = require('../config/socket');
const { initSocketIO } = require('../socket');
const User = require('../models/User');
const Workspace = require('../models/Workspace');
const Membership = require('../models/Membership');
const File = require('../models/File');
const Invitation = require('../models/Invitation');
const Message = require('../models/Message');
const DocumentSnapshot = require('../models/DocumentSnapshot');
const { SOCKET_EVENTS } = require('../../../shared/contracts/socketEvents');

/**
 * Authorization audit. Two users who share nothing:
 *   - Victim owns a private workspace with a secret file and invites an admin and a member.
 *   - Attacker owns an unrelated workspace and is a member of nothing else.
 */
const SECRET = 'const apiKey = "victim-private-content";';

function emitAck(socket, event, payload) {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

// Route paths depend on ids created in before(), so they are written as functions.
// For test names, render them as patterns: /workspaces/:ws/files/:file
function routeLabel(path) {
  if (typeof path === 'string') return path;
  const source = path.toString();
  return source.slice(source.indexOf('`') + 1, source.lastIndexOf('`')).replace(/\$\{ids\.(\w+)\}/g, ':$1');
}

describe('Authorization: every route and socket event', () => {
  let server;
  let port;
  const tokens = {};
  const ids = {};
  const sockets = [];

  async function register(key, name) {
    const res = await request(app).post('/api/v1/auth/register').send({
      name,
      email: `${key}.authz@example.com`,
      password: 'Password123!',
      confirmPassword: 'Password123!'
    });
    tokens[key] = res.body.data.accessToken;
    ids[key] = res.body.data.user.id;
  }

  const as = (key) => ({ Authorization: `Bearer ${tokens[key]}` });

  async function connect(key) {
    const socket = ioClient(`http://localhost:${port}`, { auth: { token: tokens[key] }, transports: ['websocket'] });
    sockets.push(socket);
    await new Promise((resolve, reject) => {
      socket.on('connect', resolve);
      socket.on('connect_error', reject);
    });
    return socket;
  }

  before(async () => {
    await connectDatabase();
    await Promise.all([User, Workspace, Membership, File, Invitation, Message, DocumentSnapshot].map((m) => m.deleteMany({})));

    server = http.createServer(app);
    const io = createSocketServer(server);
    initSocketIO(io);
    app.set('io', io);
    await new Promise((resolve) => server.listen(0, () => { port = server.address().port; resolve(); }));

    await register('victim', 'Victim Owner');
    await register('admin', 'Victim Admin');
    await register('member', 'Victim Member');
    await register('attacker', 'Attacker');

    const ws = await request(app).post('/api/v1/workspaces').set(as('victim')).send({ name: 'Private', template: 'blank' });
    ids.ws = ws.body.data.workspace.id;
    const file = await request(app).post(`/api/v1/workspaces/${ids.ws}/files`).set(as('victim'))
      .send({ name: 'secret.js', type: 'file', content: SECRET });
    ids.file = file.body.data.file.id;

    for (const [key, role] of [['admin', 'admin'], ['member', 'member']]) {
      const inv = await request(app).post(`/api/v1/workspaces/${ids.ws}/invitations`).set(as('victim'))
        .send({ email: `${key}.authz@example.com`, role });
      await request(app).post(`/api/v1/invitations/${inv.body.data.invitation.id}/accept`).set(as(key));
    }

    const own = await request(app).post('/api/v1/workspaces').set(as('attacker')).send({ name: 'Attacker WS', template: 'blank' });
    ids.attackerWs = own.body.data.workspace.id;

    const comment = await request(app).post(`/api/v1/workspaces/${ids.ws}/comments`).set(as('member'))
      .send({ fileId: ids.file, body: 'member comment', anchor: { start: 0, end: 1 } });
    ids.comment = comment.body.data.comment.id;

    const rev = await request(app).post(`/api/v1/workspaces/${ids.ws}/revisions`).set(as('victim')).send({ message: 'v1' });
    ids.revision = rev.body.data.revision.id;

    // A stored Yjs snapshot of the secret file, as exists after anyone has edited it.
    const ydoc = new Y.Doc();
    ydoc.getText('monaco').insert(0, SECRET);
    await DocumentSnapshot.create({
      workspaceId: ids.ws,
      fileId: ids.file,
      state: Buffer.from(Y.encodeStateAsUpdate(ydoc)).toString('base64'),
      version: 1
    });
  });

  after(async () => {
    sockets.forEach((s) => s.disconnect());
    await new Promise((resolve) => server.close(resolve));
    await disconnectDatabase();
  });

  // ---------------------------------------------------------------------------
  // Broken before the fix: socket handlers trusted the *type* of client-sent ids,
  // so a MongoDB operator object like { $ne: null } matched any record.
  // ---------------------------------------------------------------------------
  describe('Socket events reject non-string ids (NoSQL operator injection)', () => {
    test('document:join cannot read a file from a workspace the user is not in', async () => {
      const socket = await connect('attacker');
      const res = await emitAck(socket, SOCKET_EVENTS.DOCUMENT_JOIN, {
        workspaceId: { $ne: null },
        fileId: { $ne: null }
      });

      let leaked = '';
      if (res && res.initialUpdate) {
        const doc = new Y.Doc();
        Y.applyUpdate(doc, Buffer.from(res.initialUpdate, 'base64'));
        leaked = doc.getText('monaco').toString();
      }
      assert.notStrictEqual(leaked, SECRET, 'attacker read the victim file through document:join');
      assert.strictEqual(res.ok, false);
    });

    test('document:join with a known file id but injected workspaceId is refused', async () => {
      const socket = await connect('attacker');
      const res = await emitAck(socket, SOCKET_EVENTS.DOCUMENT_JOIN, { workspaceId: { $ne: null }, fileId: ids.file });
      assert.strictEqual(res.ok, false);
      assert.strictEqual(res.initialUpdate, undefined);
    });

    test('workspace:join cannot reveal workspaces the user is not in', async () => {
      // The membership check matches the attacker's own workspace, but the workspace lookup
      // with the same operator returns the first workspace in the collection: the victim's.
      const socket = await connect('attacker');
      const res = await emitAck(socket, SOCKET_EVENTS.WORKSPACE_JOIN, { workspaceId: { $ne: null } });
      assert.notStrictEqual(res.workspace?.id, ids.ws, 'attacker learned the victim workspace id and name');
      assert.strictEqual(res.ok, false);
    });

    test('chat:send rejects an injected workspaceId without touching the database', async () => {
      const socket = await connect('attacker');
      const res = await emitAck(socket, SOCKET_EVENTS.CHAT_SEND, { workspaceId: { $ne: null }, body: 'hi' });
      assert.strictEqual(res.ok, false);
      assert.match(res.error, /workspaceId/);
    });

    test('a member can still join and read their own document', async () => {
      const socket = await connect('member');
      const joined = await emitAck(socket, SOCKET_EVENTS.WORKSPACE_JOIN, { workspaceId: ids.ws });
      assert.strictEqual(joined.ok, true);
      const res = await emitAck(socket, SOCKET_EVENTS.DOCUMENT_JOIN, { workspaceId: ids.ws, fileId: ids.file });
      assert.strictEqual(res.ok, true);
    });

    test('an outsider with real ids is refused', async () => {
      const socket = await connect('attacker');
      assert.strictEqual((await emitAck(socket, SOCKET_EVENTS.WORKSPACE_JOIN, { workspaceId: ids.ws })).ok, false);
      assert.strictEqual((await emitAck(socket, SOCKET_EVENTS.DOCUMENT_JOIN, { workspaceId: ids.ws, fileId: ids.file })).ok, false);
      assert.strictEqual((await emitAck(socket, SOCKET_EVENTS.CHAT_SEND, { workspaceId: ids.ws, body: 'hi' })).ok, false);
    });
  });

  // ---------------------------------------------------------------------------
  // Guards that already hold. They pin the behaviour the audit verified.
  // ---------------------------------------------------------------------------
  describe('REST: login is checked on the server', () => {
    const routes = [
      ['get', '/api/v1/auth/me'],
      ['patch', '/api/v1/users/me'],
      ['get', '/api/v1/users/me/sessions'],
      ['get', '/api/v1/invitations'],
      ['get', '/api/v1/workspaces'],
      ['get', () => `/api/v1/workspaces/${ids.ws}`],
      ['get', () => `/api/v1/workspaces/${ids.ws}/files/${ids.file}`],
      ['get', () => `/api/v1/workspaces/${ids.ws}/messages`],
      ['post', () => `/api/v1/workspaces/${ids.ws}/executions`]
    ];
    for (const [method, path] of routes) {
      test(`${method.toUpperCase()} ${routeLabel(path)} needs a token`, async () => {
        const url = typeof path === 'string' ? path : path();
        const res = await request(app)[method](url);
        assert.strictEqual(res.status, 401);
      });
    }

    test('a token signed with another key is rejected', async () => {
      const jwt = require('jsonwebtoken');
      const forged = jwt.sign({ id: ids.victim, email: 'victim.authz@example.com' }, 'not-the-server-secret-but-32-chars!!');
      const res = await request(app).get(`/api/v1/workspaces/${ids.ws}`).set('Authorization', `Bearer ${forged}`);
      assert.strictEqual(res.status, 401);
    });
  });

  describe('REST: outsiders cannot reach another workspace (IDOR)', () => {
    const outsiderRoutes = [
      ['get', () => `/api/v1/workspaces/${ids.ws}`],
      ['get', () => `/api/v1/workspaces/${ids.ws}/members`],
      ['get', () => `/api/v1/workspaces/${ids.ws}/messages`],
      ['get', () => `/api/v1/workspaces/${ids.ws}/files`],
      ['get', () => `/api/v1/workspaces/${ids.ws}/files/${ids.file}`],
      ['get', () => `/api/v1/workspaces/${ids.ws}/comments`],
      ['get', () => `/api/v1/workspaces/${ids.ws}/revisions`],
      ['get', () => `/api/v1/workspaces/${ids.ws}/revisions/${ids.revision}`],
      ['post', () => `/api/v1/workspaces/${ids.ws}/executions`, { fileId: ids.file, language: 'javascript' }],
      ['post', () => `/api/v1/workspaces/${ids.ws}/leave`]
    ];
    for (const [method, path, body] of outsiderRoutes) {
      test(`${method.toUpperCase()} ${routeLabel(path)} returns 403`, async () => {
        const res = await request(app)[method](path()).set(as('attacker')).send(body || {});
        assert.strictEqual(res.status, 403);
      });
    }

    test('a file id from another workspace is not found through the attacker\'s own workspace', async () => {
      const res = await request(app).get(`/api/v1/workspaces/${ids.attackerWs}/files/${ids.file}`).set(as('attacker'));
      assert.strictEqual(res.status, 404);
    });

    test('a revision id from another workspace cannot be compared or read through the attacker\'s workspace', async () => {
      const read = await request(app).get(`/api/v1/workspaces/${ids.attackerWs}/revisions/${ids.revision}`).set(as('attacker'));
      assert.strictEqual(read.status, 404);
      const cmp = await request(app)
        .get(`/api/v1/workspaces/${ids.attackerWs}/revisions/compare?from=${ids.revision}&to=${ids.revision}`)
        .set(as('attacker'));
      assert.strictEqual(cmp.status, 404);
    });

    test('another user\'s session cannot be revoked', async () => {
      const sessions = await request(app).get('/api/v1/users/me/sessions').set(as('victim'));
      const victimSession = sessions.body.data.sessions[0].id;
      const res = await request(app).delete(`/api/v1/users/me/sessions/${victimSession}`).set(as('attacker'));
      assert.strictEqual(res.status, 404);
    });

    test('an invitation addressed to someone else cannot be accepted', async () => {
      const inv = await request(app).post(`/api/v1/workspaces/${ids.ws}/invitations`).set(as('victim'))
        .send({ email: 'someone.else@example.com', role: 'member' });
      const res = await request(app).post(`/api/v1/invitations/${inv.body.data.invitation.id}/accept`).set(as('attacker'));
      assert.strictEqual(res.status, 404);
      assert.strictEqual(await Membership.countDocuments({ workspaceId: ids.ws, userId: ids.attacker }), 0);
    });
  });

  describe('REST: members cannot reach admin or owner actions', () => {
    test('member cannot rename the workspace, invite, change roles, remove members or restore', async () => {
      const checks = [
        request(app).patch(`/api/v1/workspaces/${ids.ws}`).set(as('member')).send({ name: 'x' }),
        request(app).post(`/api/v1/workspaces/${ids.ws}/invitations`).set(as('member')).send({ email: 'a@b.co', role: 'member' }),
        request(app).patch(`/api/v1/workspaces/${ids.ws}/members/${ids.member}`).set(as('member')).send({ role: 'admin' }),
        request(app).delete(`/api/v1/workspaces/${ids.ws}/members/${ids.admin}`).set(as('member')),
        request(app).post(`/api/v1/workspaces/${ids.ws}/revisions/${ids.revision}/restore`).set(as('member')).send({})
      ];
      for (const res of await Promise.all(checks)) assert.strictEqual(res.status, 403);
    });

    test('admin cannot delete the workspace, promote to admin, demote/remove the owner or invite as owner', async () => {
      const del = await request(app).delete(`/api/v1/workspaces/${ids.ws}`).set(as('admin'));
      assert.strictEqual(del.status, 403);
      const promote = await request(app).patch(`/api/v1/workspaces/${ids.ws}/members/${ids.member}`).set(as('admin')).send({ role: 'admin' });
      assert.strictEqual(promote.status, 403);
      const demoteOwner = await request(app).patch(`/api/v1/workspaces/${ids.ws}/members/${ids.victim}`).set(as('admin')).send({ role: 'member' });
      assert.strictEqual(demoteOwner.status, 400);
      const removeOwner = await request(app).delete(`/api/v1/workspaces/${ids.ws}/members/${ids.victim}`).set(as('admin'));
      assert.strictEqual(removeOwner.status, 400);
      const ownerInvite = await request(app).post(`/api/v1/workspaces/${ids.ws}/invitations`).set(as('admin')).send({ email: 'x@y.co', role: 'owner' });
      assert.strictEqual(ownerInvite.status, 422);
      const roleOwner = await request(app).patch(`/api/v1/workspaces/${ids.ws}/members/${ids.member}`).set(as('victim')).send({ role: 'owner' });
      assert.strictEqual(roleOwner.status, 422);
    });

    test('member cannot edit or delete someone else\'s comment', async () => {
      const own = await request(app).post(`/api/v1/workspaces/${ids.ws}/comments`).set(as('victim'))
        .send({ fileId: ids.file, body: 'owner comment', anchor: { start: 0, end: 1 } });
      const id = own.body.data.comment.id;
      const edit = await request(app).patch(`/api/v1/workspaces/${ids.ws}/comments/${id}`).set(as('member')).send({ body: 'hacked' });
      assert.strictEqual(edit.status, 403);
      const del = await request(app).delete(`/api/v1/workspaces/${ids.ws}/comments/${id}`).set(as('member'));
      assert.strictEqual(del.status, 403);
    });
  });

  describe('REST: extra body fields are ignored (mass assignment)', () => {
    test('PATCH /users/me cannot change email, password hash or id', async () => {
      await request(app).patch('/api/v1/users/me').set(as('member')).send({
        name: 'Member Renamed',
        email: 'stolen@example.com',
        passwordHash: 'x',
        role: 'admin',
        isAdmin: true,
        _id: ids.victim
      });
      const user = await User.findById(ids.member);
      assert.strictEqual(user.name, 'Member Renamed');
      assert.strictEqual(user.email, 'member.authz@example.com');
      assert.notStrictEqual(user.passwordHash, 'x');
      assert.strictEqual(user.get('role'), undefined);
      assert.strictEqual(user.get('isAdmin'), undefined);
    });

    test('PATCH /workspaces/:id cannot change the owner', async () => {
      await request(app).patch(`/api/v1/workspaces/${ids.ws}`).set(as('admin')).send({ name: 'Private', ownerId: ids.admin });
      const ws = await Workspace.findById(ids.ws);
      assert.strictEqual(ws.ownerId.toString(), ids.victim);
    });

    test('POST /workspaces cannot set another owner', async () => {
      const res = await request(app).post('/api/v1/workspaces').set(as('attacker')).send({ name: 'Mine', ownerId: ids.victim });
      assert.strictEqual(res.body.data.workspace.ownerId, ids.attacker);
    });

    test('POST files cannot plant a file in another workspace', async () => {
      const res = await request(app).post(`/api/v1/workspaces/${ids.attackerWs}/files`).set(as('attacker'))
        .send({ name: 'planted.js', type: 'file', workspaceId: ids.ws });
      assert.strictEqual(res.body.data.file.workspaceId, ids.attackerWs);
      assert.strictEqual(await File.countDocuments({ workspaceId: ids.ws, name: 'planted.js' }), 0);
    });

    test('comments and chat take the author from the token, not the body', async () => {
      const res = await request(app).post(`/api/v1/workspaces/${ids.ws}/comments`).set(as('member'))
        .send({ fileId: ids.file, body: 'x', anchor: { start: 0, end: 0 }, author: { id: ids.victim, name: 'Victim Owner' }, status: 'resolved' });
      assert.strictEqual(res.body.data.comment.author.id, ids.member);
      assert.strictEqual(res.body.data.comment.status, 'open');

      const socket = await connect('member');
      const chat = await emitAck(socket, SOCKET_EVENTS.CHAT_SEND, { workspaceId: ids.ws, body: 'hello', sender: { id: ids.victim } });
      assert.strictEqual(chat.ok, true);
      assert.strictEqual(chat.message.sender.id, ids.member);
    });
  });
});
