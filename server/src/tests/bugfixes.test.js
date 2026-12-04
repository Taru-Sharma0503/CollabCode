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
const documentManager = require('../collaboration/documentManager');
const User = require('../models/User');
const Workspace = require('../models/Workspace');
const Membership = require('../models/Membership');
const File = require('../models/File');
const Invitation = require('../models/Invitation');
const DocumentSnapshot = require('../models/DocumentSnapshot');
const { SOCKET_EVENTS } = require('../../../shared/contracts/socketEvents');

async function register(name, email) {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .send({ name, email, password: 'Password123!', confirmPassword: 'Password123!' });
  return { token: res.body.data.accessToken, id: res.body.data.user.id };
}

function connectSocket(port, token) {
  return new Promise((resolve, reject) => {
    const socket = ioClient(`http://localhost:${port}`, { auth: { token }, transports: ['websocket'] });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

describe('Regression tests for fixed bugs', () => {
  let server;
  let port;
  let owner;
  let admin;
  let member;
  let outsider;
  let workspaceId;
  const sockets = [];

  before(async () => {
    await connectDatabase();
    await Promise.all([
      User.deleteMany({}),
      Workspace.deleteMany({}),
      Membership.deleteMany({}),
      File.deleteMany({}),
      Invitation.deleteMany({})
    ]);

    server = http.createServer(app);
    const io = createSocketServer(server);
    initSocketIO(io);
    app.set('io', io);
    await new Promise((resolve) => server.listen(0, () => { port = server.address().port; resolve(); }));

    owner = await register('Owner User', 'owner.fix@example.com');
    admin = await register('Admin User', 'admin.fix@example.com');
    member = await register('Member User', 'member.fix@example.com');
    outsider = await register('Outsider User', 'outsider.fix@example.com');

    const wsRes = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Bugfix Workspace', template: 'blank' });
    workspaceId = wsRes.body.data.workspace.id;

    // Owner invites an admin and a member
    for (const [user, role] of [[admin, 'admin'], [member, 'member']]) {
      const inv = await request(app)
        .post(`/api/v1/workspaces/${workspaceId}/invitations`)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ email: `${role}.fix@example.com`, role });
      assert.strictEqual(inv.status, 201);
      const acc = await request(app)
        .post(`/api/v1/invitations/${inv.body.data.invitation.id}/accept`)
        .set('Authorization', `Bearer ${user.token}`);
      assert.strictEqual(acc.status, 200);
    }
  });

  after(async () => {
    sockets.forEach((s) => s.disconnect());
    await new Promise((resolve) => server.close(resolve));
    await disconnectDatabase();
  });

  test('Auth: malformed register/login payloads return 422 instead of 500', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({});
    assert.strictEqual(reg.status, 422);
    const login = await request(app).post('/api/v1/auth/login').send({});
    assert.strictEqual(login.status, 422);
  });

  test('Invalid ObjectId in URL returns 400 instead of 500', async () => {
    const res = await request(app)
      .get('/api/v1/workspaces/not-an-id')
      .set('Authorization', `Bearer ${owner.token}`);
    assert.strictEqual(res.status, 400);
  });

  test('Invitations cannot grant the owner role, and admins cannot invite admins', async () => {
    const ownerInvite = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/invitations`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ email: 'x@example.com', role: 'owner' });
    assert.strictEqual(ownerInvite.status, 422);

    const adminInvite = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/invitations`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ email: 'y@example.com', role: 'admin' });
    assert.strictEqual(adminInvite.status, 403);
  });

  test('Admins cannot promote to owner/admin or remove other admins', async () => {
    const toOwner = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${member.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'owner' });
    assert.strictEqual(toOwner.status, 422);

    const toAdmin = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${member.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'admin' });
    assert.strictEqual(toAdmin.status, 403);

    // Second admin (promoted by owner) cannot be removed by the first admin
    const promote = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${member.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ role: 'admin' });
    assert.strictEqual(promote.status, 200);

    const remove = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/members/${member.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    assert.strictEqual(remove.status, 403);

    // restore member role for later tests
    await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/members/${member.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ role: 'member' });
  });

  test('Accepting an invitation never demotes an existing owner', async () => {
    const inv = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: 'owner.fix@example.com', role: 'member' });
    // Owner is already a member -> conflict, but even a direct accept must not demote
    assert.strictEqual(inv.status, 409);
    const membership = await Membership.findOne({ workspaceId, userId: owner.id });
    assert.strictEqual(membership.role, 'owner');
  });

  test('Comments can only be deleted by their author or an admin', async () => {
    const files = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/files`)
      .set('Authorization', `Bearer ${owner.token}`);
    const fileId = files.body.data.items[0].id;

    const created = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/comments`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ fileId, body: 'Owner comment', anchor: { start: 0, end: 1 } });
    assert.strictEqual(created.status, 201);

    const del = await request(app)
      .delete(`/api/v1/workspaces/${workspaceId}/comments/${created.body.data.comment.id}`)
      .set('Authorization', `Bearer ${member.token}`);
    assert.strictEqual(del.status, 403);
  });

  test('Moving a folder into its own subfolder is rejected', async () => {
    const parent = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/files`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'outer', type: 'folder' });
    const child = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/files`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'inner', type: 'folder', parentId: parent.body.data.file.id });

    const move = await request(app)
      .patch(`/api/v1/workspaces/${workspaceId}/files/${parent.body.data.file.id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ parentId: child.body.data.file.id });
    assert.strictEqual(move.status, 400);
  });

  test('Sockets cannot push document updates without joining the document (membership check)', async () => {
    const files = await File.find({ workspaceId, type: 'file' });
    const fileId = files[0].id;

    const outsiderSocket = await connectSocket(port, outsider.token);
    sockets.push(outsiderSocket);

    const before = (await documentManager.getOrCreateDoc(workspaceId, fileId)).getText('monaco').toString();

    const doc = new Y.Doc();
    doc.getText('monaco').insert(0, 'HACKED ');
    outsiderSocket.emit(SOCKET_EVENTS.DOCUMENT_SYNC, {
      workspaceId,
      fileId,
      update: Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64')
    });

    const errorEvent = await new Promise((resolve) => outsiderSocket.once(SOCKET_EVENTS.SERVER_ERROR, resolve));
    assert.ok(errorEvent.message);

    const after = (await documentManager.getOrCreateDoc(workspaceId, fileId)).getText('monaco').toString();
    assert.strictEqual(after, before);
  });

  test('Restore preserves folder structure and is not undone by stale Yjs snapshots', async () => {
    const folder = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/files`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'src', type: 'folder' });
    const folderId = folder.body.data.file.id;
    const nested = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/files`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'app.js', type: 'file', parentId: folderId, content: 'original' });
    const nestedId = nested.body.data.file.id;

    const rev = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/revisions`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ message: 'Before edit' });
    assert.strictEqual(rev.status, 201);

    // Edit the file through Yjs and persist it (creates a DocumentSnapshot)
    const ydoc = await documentManager.getOrCreateDoc(workspaceId, nestedId);
    ydoc.getText('monaco').insert(0, 'EDITED ');
    await documentManager.flushAll();
    await documentManager.evict(workspaceId, nestedId);
    assert.ok(await DocumentSnapshot.exists({ fileId: nestedId }));

    // Restore without expectedVersion (must not be treated as a version conflict)
    const restore = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/revisions/${rev.body.data.revision.id}/restore`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({});
    assert.strictEqual(restore.status, 200);

    const restored = await File.findById(nestedId);
    assert.ok(restored, 'file keeps its original id');
    assert.strictEqual(String(restored.parentId), folderId, 'file is still inside its folder');
    assert.strictEqual(restored.content, 'original');

    // Re-opening the document must show the restored content, not the stale snapshot
    const reopened = await documentManager.getOrCreateDoc(workspaceId, nestedId);
    assert.strictEqual(reopened.getText('monaco').toString(), 'original');
  });

  test('Cancelled executions stay cancelled after the process exits', async () => {
    const file = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/files`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'loop.js', type: 'file', content: 'setInterval(() => {}, 1000);' });

    const submit = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/executions`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ fileId: file.body.data.file.id, language: 'javascript' });
    const executionId = submit.body.data.execution.id;

    await new Promise((resolve) => setTimeout(resolve, 300));
    const cancel = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/executions/${executionId}/cancel`)
      .set('Authorization', `Bearer ${owner.token}`);
    assert.strictEqual(cancel.body.data.execution.status, 'cancelled');

    await new Promise((resolve) => setTimeout(resolve, 500));
    const final = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}/executions/${executionId}`)
      .set('Authorization', `Bearer ${owner.token}`);
    assert.strictEqual(final.body.data.execution.status, 'cancelled');
  });

  test('Programs reading stdin do not hang when no stdin is provided', async () => {
    const file = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/files`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        name: 'stdin.js',
        type: 'file',
        content: "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log('len='+d.length));"
      });

    const submit = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/executions`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ fileId: file.body.data.file.id, language: 'javascript' });
    const executionId = submit.body.data.execution.id;

    let result;
    for (let i = 0; i < 30; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const res = await request(app)
        .get(`/api/v1/workspaces/${workspaceId}/executions/${executionId}`)
        .set('Authorization', `Bearer ${owner.token}`);
      result = res.body.data.execution;
      if (!['queued', 'running'].includes(result.status)) break;
    }
    assert.strictEqual(result.status, 'completed');
    assert.match(result.stdout, /len=0/);
  });
  test('Invitations pop up live for the invitee and the owner hears back on decline', async () => {
    const ownerSocket = await connectSocket(port, owner.token);
    const outsiderSocket = await connectSocket(port, outsider.token);
    sockets.push(ownerSocket, outsiderSocket);

    const received = new Promise((resolve) => outsiderSocket.once(SOCKET_EVENTS.INVITATION_RECEIVED, resolve));
    const inv = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: 'outsider.fix@example.com', role: 'member' });
    assert.strictEqual(inv.status, 201);

    const { invitation } = await received;
    assert.strictEqual(invitation.id, inv.body.data.invitation.id);
    assert.strictEqual(invitation.workspace.id, workspaceId);
    assert.strictEqual(invitation.invitedBy.id, owner.id);

    // Re-inviting refreshes the same pending invitation rather than creating a duplicate
    const again = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: 'outsider.fix@example.com', role: 'member' });
    assert.strictEqual(again.body.data.invitation.id, invitation.id);

    const responded = new Promise((resolve) => ownerSocket.once(SOCKET_EVENTS.INVITATION_RESPONDED, resolve));
    const dec = await request(app)
      .post(`/api/v1/invitations/${invitation.id}/decline`)
      .set('Authorization', `Bearer ${outsider.token}`);
    assert.strictEqual(dec.status, 200);

    const response = await responded;
    assert.strictEqual(response.status, 'declined');
    assert.strictEqual(response.workspaceId, workspaceId);

    // A declined invitation can no longer be accepted, and the outsider is still not a member
    const acc = await request(app)
      .post(`/api/v1/invitations/${invitation.id}/accept`)
      .set('Authorization', `Bearer ${outsider.token}`);
    assert.strictEqual(acc.status, 404);
    assert.strictEqual(await Membership.findOne({ workspaceId, userId: outsider.id }), null);
  });

  test('A member can leave a workspace on their own, and the owner cannot', async () => {
    // Bring the outsider in as a member
    const inv = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/invitations`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ email: 'outsider.fix@example.com', role: 'member' });
    assert.strictEqual(inv.status, 201);
    const acc = await request(app)
      .post(`/api/v1/invitations/${inv.body.data.invitation.id}/accept`)
      .set('Authorization', `Bearer ${outsider.token}`);
    assert.strictEqual(acc.status, 200);

    const ownerSocket = await connectSocket(port, owner.token);
    const leaverSocket = await connectSocket(port, outsider.token);
    sockets.push(ownerSocket, leaverSocket);
    assert.strictEqual((await emitAck(ownerSocket, SOCKET_EVENTS.WORKSPACE_JOIN, { workspaceId })).ok, true);
    assert.strictEqual((await emitAck(leaverSocket, SOCKET_EVENTS.WORKSPACE_JOIN, { workspaceId })).ok, true);

    const ownerHeard = new Promise((resolve) => ownerSocket.once(SOCKET_EVENTS.MEMBER_LEFT, resolve));
    const leaverHeard = new Promise((resolve) => leaverSocket.once(SOCKET_EVENTS.MEMBER_LEFT, resolve));

    const leave = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/leave`)
      .set('Authorization', `Bearer ${outsider.token}`);
    assert.strictEqual(leave.status, 204);

    for (const event of await Promise.all([ownerHeard, leaverHeard])) {
      assert.strictEqual(event.workspaceId, workspaceId);
      assert.strictEqual(event.userId, outsider.id);
      assert.strictEqual(event.reason, 'left');
    }

    assert.strictEqual(await Membership.findOne({ workspaceId, userId: outsider.id }), null);

    // The leaver's live socket no longer gets the workspace's broadcasts
    const room = app.get('io').sockets.adapter.rooms.get(`workspace:${workspaceId}`);
    assert.ok(!room || !room.has(leaverSocket.id));

    const afterLeave = await request(app)
      .get(`/api/v1/workspaces/${workspaceId}`)
      .set('Authorization', `Bearer ${outsider.token}`);
    assert.strictEqual(afterLeave.status, 403);

    // Leaving twice is rejected because they're no longer a member
    const again = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/leave`)
      .set('Authorization', `Bearer ${outsider.token}`);
    assert.strictEqual(again.status, 403);

    // The owner can't leave their own workspace
    const ownerLeave = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/leave`)
      .set('Authorization', `Bearer ${owner.token}`);
    assert.strictEqual(ownerLeave.status, 400);
    assert.ok(await Membership.findOne({ workspaceId, userId: owner.id }));
  });

  test('Revisions are numbered from v1 in a fresh workspace, and only admins can restore', async () => {
    const ws = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ name: 'Numbering WS', template: 'blank' });
    const wsId = ws.body.data.workspace.id;
    await Membership.create({ workspaceId: wsId, userId: member.id, role: 'member' });

    const snap = (token, message) =>
      request(app)
        .post(`/api/v1/workspaces/${wsId}/revisions`)
        .set('Authorization', `Bearer ${token}`)
        .send({ message });

    const first = await snap(owner.token, 'first');
    assert.strictEqual(first.status, 201);
    assert.strictEqual(first.body.data.revision.version, 1);

    // Members can still take snapshots
    const second = await snap(member.token, 'second');
    assert.strictEqual(second.body.data.revision.version, 2);

    const memberRestore = await request(app)
      .post(`/api/v1/workspaces/${wsId}/revisions/${first.body.data.revision.id}/restore`)
      .set('Authorization', `Bearer ${member.token}`)
      .send({});
    assert.strictEqual(memberRestore.status, 403);

    const ownerRestore = await request(app)
      .post(`/api/v1/workspaces/${wsId}/revisions/${first.body.data.revision.id}/restore`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({});
    assert.strictEqual(ownerRestore.status, 200);

    // The automatic pre-restore backup takes the next number, with no gaps
    const third = await snap(owner.token, 'third');
    assert.strictEqual(third.body.data.revision.version, 4);
    const list = await request(app)
      .get(`/api/v1/workspaces/${wsId}/revisions`)
      .set('Authorization', `Bearer ${owner.token}`);
    const versions = list.body.data.items.map((r) => r.version).sort((a, b) => a - b);
    assert.deepStrictEqual(versions, [1, 2, 3, 4]);
  });
});
