process.env.NODE_ENV = 'test';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const request = require('supertest');
const ioClient = require('socket.io-client');
const app = require('../app');
const env = require('../config/env');
const sandbox = require('../modules/executions/sandbox');
const { connectDatabase, disconnectDatabase } = require('../config/database');
const { createSocketServer } = require('../config/socket');
const { initSocketIO } = require('../socket');
const User = require('../models/User');
const Workspace = require('../models/Workspace');
const Membership = require('../models/Membership');
const File = require('../models/File');
const Execution = require('../models/Execution');
const { SOCKET_EVENTS } = require('../../../shared/contracts/socketEvents');

describe('Execution sandbox safeguards', () => {
  let server;
  let port;
  let token;
  let workspaceId;
  let socket;

  async function runFile(name, content) {
    const file = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/files`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name, type: 'file', content });
    const submit = await request(app)
      .post(`/api/v1/workspaces/${workspaceId}/executions`)
      .set('Authorization', `Bearer ${token}`)
      .send({ fileId: file.body.data.file.id, language: 'javascript' });
    assert.strictEqual(submit.status, 202);
    const executionId = submit.body.data.execution.id;

    let result;
    for (let i = 0; i < 100; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      const res = await request(app)
        .get(`/api/v1/workspaces/${workspaceId}/executions/${executionId}`)
        .set('Authorization', `Bearer ${token}`);
      result = res.body.data.execution;
      if (!['queued', 'running'].includes(result.status)) break;
    }
    return { executionId, result };
  }

  before(async () => {
    await connectDatabase();
    await Promise.all([User, Workspace, Membership, File, Execution].map((M) => M.deleteMany({})));

    server = http.createServer(app);
    const io = createSocketServer(server);
    initSocketIO(io);
    app.set('io', io);
    await new Promise((resolve) => server.listen(0, () => { port = server.address().port; resolve(); }));

    const reg = await request(app).post('/api/v1/auth/register').send({
      name: 'Sandbox Tester',
      email: 'sandbox@example.com',
      password: 'Password123!',
      confirmPassword: 'Password123!'
    });
    token = reg.body.data.accessToken;
    const ws = await request(app)
      .post('/api/v1/workspaces')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Sandbox WS', template: 'blank' });
    workspaceId = ws.body.data.workspace.id;

    socket = ioClient(`http://localhost:${port}`, { auth: { token }, transports: ['websocket'] });
    await new Promise((resolve) => socket.on('connect', resolve));
    await new Promise((resolve) => socket.emit(SOCKET_EVENTS.WORKSPACE_JOIN, { workspaceId }, resolve));
  });

  after(async () => {
    socket?.disconnect();
    await new Promise((resolve) => server.close(resolve));
    await disconnectDatabase();
  });

  test('Huge output is capped, the program is stopped, and output is streamed in a few batches', async () => {
    const events = [];
    const onOutput = (data) => events.push(data);
    socket.on(SOCKET_EVENTS.EXECUTION_OUTPUT, onOutput);

    const { executionId, result } = await runFile(
      'flood.js',
      "for (let i = 0; i < 200000; i++) console.log('line ' + i + ' padding padding padding padding');"
    );
    await new Promise((resolve) => setTimeout(resolve, 200));
    socket.off(SOCKET_EVENTS.EXECUTION_OUTPUT, onOutput);

    assert.strictEqual(result.status, 'failed');
    assert.ok(Buffer.byteLength(result.stdout) <= env.EXECUTION_MAX_OUTPUT_BYTES);
    assert.match(result.stderr, /Output limit of 64 KB reached/);

    const mine = events.filter((e) => e.executionId === executionId);
    const streamed = mine.filter((e) => e.stream === 'stdout').map((e) => e.chunk).join('');
    assert.ok(Buffer.byteLength(streamed) <= env.EXECUTION_MAX_OUTPUT_BYTES);
    assert.ok(mine.length < 50, `expected batched output, got ${mine.length} socket events`);
  });

  test('Programs do not see the server environment', async () => {
    process.env.SANDBOX_TEST_SECRET = 'should-not-leak';
    const { result } = await runFile('env.js', 'console.log(JSON.stringify(Object.keys(process.env)))');
    delete process.env.SANDBOX_TEST_SECRET;
    assert.strictEqual(result.status, 'completed');
    assert.doesNotMatch(result.stdout, /SANDBOX_TEST_SECRET|JWT_ACCESS_SECRET|MONGODB_URI/);
  });

  test('Unsandboxed mode is refused in production', async () => {
    const original = { mode: env.EXECUTION_SANDBOX, nodeEnv: env.NODE_ENV };
    env.EXECUTION_SANDBOX = 'unsafe-local';
    env.NODE_ENV = 'production';
    try {
      await assert.rejects(sandbox.assertSandboxAvailable(), /not allowed in production/);
    } finally {
      env.EXECUTION_SANDBOX = original.mode;
      env.NODE_ENV = original.nodeEnv;
    }
  });

  test('Docker mode runs the program in a locked-down container', () => {
    const args = sandbox.buildDockerArgs({ containerName: 'c1', workDir: '/tmp/x', language: 'python' });
    const joined = args.join(' ');
    for (const flag of [
      '--rm',
      '--network none',
      '--read-only',
      '--cap-drop ALL',
      '--security-opt no-new-privileges',
      '--user 65534:65534',
      '--pids-limit 64',
      `--memory ${env.EXECUTION_MEMORY_MB}m`,
      `--memory-swap ${env.EXECUTION_MEMORY_MB}m`,
      `--cpus ${env.EXECUTION_CPUS}`,
      '--pull never'
    ]) {
      assert.ok(joined.includes(flag), `missing ${flag}`);
    }
    // Code is mounted read-only and nothing else from the host is mounted
    assert.ok(joined.includes('type=bind,source=/tmp/x,target=/sandbox,readonly'));
    assert.strictEqual(args.filter((a) => a === '--mount' || a === '-v' || a === '--volume').length, 1);
    assert.ok(args.includes(env.EXECUTION_IMAGE_PYTHON));
    assert.strictEqual(args[args.length - 1], '/sandbox/main.py');
  });
});
