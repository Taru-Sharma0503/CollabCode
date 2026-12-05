process.env.NODE_ENV = 'test';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const request = require('supertest');
const app = require('../app');
const { connectDatabase, disconnectDatabase } = require('../config/database');
const User = require('../models/User');
const Workspace = require('../models/Workspace');
const Membership = require('../models/Membership');
const File = require('../models/File');
const Message = require('../models/Message');
const Comment = require('../models/Comment');
const Revision = require('../models/Revision');

/**
 * HTTP inputs that should be ids or strings must never reach a MongoDB filter as an
 * operator object such as { "$ne": null } or { "$gt": "000..." }. Query strings can
 * produce those objects (?id[$ne]=x) as easily as JSON bodies can.
 */
const ZERO_ID = '000000000000000000000000';

describe('Operator injection through HTTP inputs', () => {
  let token;
  const ids = {};
  const as = () => ({ Authorization: `Bearer ${token}` });
  const base = () => `/api/v1/workspaces/${ids.ws}`;

  before(async () => {
    await connectDatabase();
    await Promise.all([User, Workspace, Membership, File, Message, Comment, Revision].map((m) => m.deleteMany({})));

    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Injector', email: 'injector@example.com', password: 'Password123!', confirmPassword: 'Password123!'
    });
    token = reg.body.data.accessToken;
    const userId = reg.body.data.user.id;

    // A message in a workspace this user can't see, stored before any of theirs.
    const other = await Workspace.create({ name: 'Elsewhere', ownerId: userId });
    await Message.create({ workspaceId: other._id, sender: { id: userId, name: 'x' }, body: 'other workspace' });

    const ws = await request(app).post('/api/v1/workspaces').set(as()).send({ name: 'Mine', template: 'blank' });
    ids.ws = ws.body.data.workspace.id;
    await File.deleteMany({ workspaceId: ids.ws });

    const folder = await request(app).post(`${base()}/files`).set(as()).send({ name: 'src', type: 'folder' });
    ids.folder = folder.body.data.file.id;
    const a = await request(app).post(`${base()}/files`).set(as()).send({ name: 'a.js', type: 'file', content: '1' });
    ids.fileA = a.body.data.file.id;
    const b = await request(app).post(`${base()}/files`).set(as()).send({ name: 'b.js', type: 'file', content: '2' });
    ids.fileB = b.body.data.file.id;

    for (const [fileId, body] of [[ids.fileA, 'on a'], [ids.fileB, 'on b']]) {
      await request(app).post(`${base()}/comments`).set(as()).send({ fileId, body, anchor: { start: 0, end: 1 } });
    }
    for (const body of ['first', 'second']) {
      await Message.create({ workspaceId: ids.ws, sender: { id: userId, name: 'x' }, body });
    }
    await request(app).post(`${base()}/revisions`).set(as()).send({ message: 'v1' });
  });

  after(disconnectDatabase);

  test('chat history: a ?before operator cannot pick a message from another workspace as the cursor', async () => {
    const res = await request(app).get(`${base()}/messages?before[$gt]=${ZERO_ID}`).set(as());
    if (res.status === 200) {
      assert.deepStrictEqual(res.body.data.items.map((m) => m.body), ['first', 'second'],
        'the cursor came from another workspace and hid this workspace\'s messages');
    } else {
      assert.strictEqual(res.status, 422);
    }
  });

  test('chat history: a malformed ?before id is a 422', async () => {
    const res = await request(app).get(`${base()}/messages?before=not-an-id`).set(as());
    assert.strictEqual(res.status, 422);
  });

  test('revision compare: ?from / ?to operators are rejected', async () => {
    const res = await request(app).get(`${base()}/revisions/compare?from[$gt]=${ZERO_ID}&to[$gt]=${ZERO_ID}`).set(as());
    assert.strictEqual(res.status, 422);
  });

  test('comment list: ?fileId[$ne] does not become a "not this file" filter', async () => {
    const res = await request(app).get(`${base()}/comments?fileId[$ne]=${ids.fileA}`).set(as());
    if (res.status === 200) {
      const bodies = res.body.data.items.map((c) => c.body).sort();
      assert.notDeepStrictEqual(bodies, ['on b'], 'the $ne operator reached the query');
    } else {
      assert.strictEqual(res.status, 422);
    }
  });

  test('comment list: a malformed ?fileId is a 422', async () => {
    const res = await request(app).get(`${base()}/comments?fileId=nope`).set(as());
    assert.strictEqual(res.status, 422);
  });

  test('execution: a fileId operator object is rejected instead of running some file', async () => {
    const res = await request(app).post(`${base()}/executions`).set(as())
      .send({ fileId: { $ne: null }, language: 'javascript' });
    assert.strictEqual(res.status, 422);
    assert.match(res.body.error.message, /fileId/);
  });

  test('file create: a parentId operator object is rejected', async () => {
    const res = await request(app).post(`${base()}/files`).set(as())
      .send({ name: 'c.js', type: 'file', parentId: { $ne: null } });
    assert.strictEqual(res.status, 422);
    assert.match(res.body.error.message, /parentId/);
  });

  test('file move: a parentId operator object is rejected', async () => {
    const res = await request(app).patch(`${base()}/files/${ids.fileA}`).set(as())
      .send({ parentId: { $ne: null } });
    assert.strictEqual(res.status, 422);
    assert.match(res.body.error.message, /parentId/);
  });

  test('file create: form-encoded bodies cannot build operator objects either', async () => {
    const res = await request(app).post(`${base()}/files`).set(as()).type('form')
      .send(`name=d.js&type=file&parentId[$ne]=${ZERO_ID}`);
    assert.strictEqual(res.status, 201, JSON.stringify(res.body));
    assert.strictEqual(res.body.data.file.parentId ?? null, null);
  });

  test('forgot password: a non-string email is handled, not a 500', async () => {
    const res = await request(app).post('/api/v1/auth/forgot-password').send({ email: { $ne: null } });
    assert.ok(res.status < 500, `got ${res.status}`);
  });
});
