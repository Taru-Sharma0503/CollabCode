process.env.NODE_ENV = 'test';
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const path = require('path');
const { spawnSync } = require('child_process');
const request = require('supertest');
const ioClient = require('socket.io-client');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const app = require('../app');
const env = require('../config/env');
const { connectDatabase, disconnectDatabase } = require('../config/database');
const { createSocketServer } = require('../config/socket');
const { initSocketIO } = require('../socket');
const authService = require('../modules/auth/auth.service');
const User = require('../models/User');
const Session = require('../models/Session');

const PASSWORD = 'Password123!';
let seq = 0;

function refreshCookie(res) {
  const raw = (res.headers['set-cookie'] || []).find((c) => c.startsWith('refreshToken='));
  return raw ? raw.split(';')[0] : null;
}

// Each test uses its own address so the per-IP limiters of one test never affect another.
function fromIp(req, ip) {
  return req.set('X-Forwarded-For', ip);
}
const nextIp = () => `10.0.${Math.floor(++seq / 250)}.${seq % 250}`;

async function register(label) {
  const email = `${label}.${++seq}@hardening.test`;
  const res = await fromIp(request(app).post('/api/v1/auth/register'), nextIp())
    .send({ name: label, email, password: PASSWORD, confirmPassword: PASSWORD });
  assert.strictEqual(res.status, 201, JSON.stringify(res.body));
  return { email, id: res.body.data.user.id, token: res.body.data.accessToken, cookie: refreshCookie(res) };
}

async function login(email, password = PASSWORD) {
  const res = await fromIp(request(app).post('/api/v1/auth/login'), nextIp()).send({ email, password });
  return { res, token: res.body.data?.accessToken, cookie: refreshCookie(res) };
}

const refresh = (cookie) => request(app).post('/api/v1/auth/refresh').set('Cookie', cookie);

describe('Authentication hardening', () => {
  let server;
  let port;
  const sockets = [];

  function connect(token) {
    const socket = ioClient(`http://localhost:${port}`, { auth: { token }, transports: ['websocket'], reconnection: false });
    sockets.push(socket);
    return new Promise((resolve, reject) => {
      socket.on('connect', () => resolve(socket));
      socket.on('connect_error', reject);
    });
  }

  function waitForDisconnect(socket, ms) {
    return new Promise((resolve) => {
      if (!socket.connected) return resolve(true);
      const timer = setTimeout(() => resolve(false), ms);
      socket.on('disconnect', () => { clearTimeout(timer); resolve(true); });
    });
  }

  before(async () => {
    await connectDatabase();
    await User.deleteMany({});
    await Session.deleteMany({});
    // Let tests present different client addresses through X-Forwarded-For.
    app.set('trust proxy', true);
    server = http.createServer(app);
    const io = createSocketServer(server);
    initSocketIO(io);
    app.set('io', io);
    await new Promise((resolve) => server.listen(0, () => { port = server.address().port; resolve(); }));
  });

  after(async () => {
    sockets.forEach((s) => s.disconnect());
    app.set('trust proxy', false);
    await new Promise((resolve) => server.close(resolve));
    await disconnectDatabase();
  });

  describe('Changing a password ends every other session', () => {
    test('other sessions can no longer refresh; the current one keeps working', async () => {
      const a = await register('changer');
      const other = await login(a.email);

      const res = await request(app).patch('/api/v1/users/me/password')
        .set('Authorization', `Bearer ${a.token}`).set('Cookie', a.cookie)
        .send({ currentPassword: PASSWORD, newPassword: 'NewPassword456!', confirmPassword: 'NewPassword456!' });
      assert.strictEqual(res.status, 200);

      assert.strictEqual((await refresh(other.cookie)).status, 401, 'stolen session survived a password change');
      assert.strictEqual((await refresh(a.cookie)).status, 200, 'the session that changed the password was signed out');
    });

    test('open sockets of the other sessions are disconnected', async () => {
      const a = await register('changer-sockets');
      const other = await login(a.email);
      const otherSocket = await connect(other.token);
      const ownSocket = await connect(a.token);

      await request(app).patch('/api/v1/users/me/password')
        .set('Authorization', `Bearer ${a.token}`).set('Cookie', a.cookie)
        .send({ currentPassword: PASSWORD, newPassword: 'NewPassword456!', confirmPassword: 'NewPassword456!' });

      assert.strictEqual(await waitForDisconnect(otherSocket, 2000), true, 'other session socket stayed connected');
      assert.strictEqual(ownSocket.connected, true);
    });
  });

  describe('Sockets do not outlive their token or session', () => {
    test('logout disconnects that session\'s sockets', async () => {
      const a = await register('logout-socket');
      const socket = await connect(a.token);
      await request(app).post('/api/v1/auth/logout').set('Cookie', a.cookie);
      assert.strictEqual(await waitForDisconnect(socket, 2000), true);
    });

    test('revoking a session from the session list disconnects its sockets', async () => {
      const a = await register('revoke-socket');
      const other = await login(a.email);
      const socket = await connect(other.token);
      const sessions = await request(app).get('/api/v1/users/me/sessions').set('Authorization', `Bearer ${a.token}`);
      const otherSession = await Session.findOne({ userId: a.id, _id: { $in: sessions.body.data.sessions.map((s) => s.id) } })
        .sort({ createdAt: -1 });
      await request(app).delete(`/api/v1/users/me/sessions/${otherSession.id}`).set('Authorization', `Bearer ${a.token}`);
      assert.strictEqual(await waitForDisconnect(socket, 2000), true);
    });

    test('a password reset disconnects every socket of the user', async () => {
      const a = await register('reset-socket');
      const socket = await connect(a.token);
      const token = 'a'.repeat(64);
      await User.updateOne({ _id: a.id }, {
        resetPasswordTokenHash: require('crypto').createHash('sha256').update(token).digest('hex'),
        resetPasswordExpiresAt: new Date(Date.now() + 60_000)
      });
      const res = await fromIp(request(app).post('/api/v1/auth/reset-password'), nextIp())
        .send({ token, password: 'ResetPassword789!', confirmPassword: 'ResetPassword789!' });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(await waitForDisconnect(socket, 2000), true);
    });

    test('a socket is disconnected when its access token expires', async () => {
      const original = env.JWT_ACCESS_TTL;
      env.JWT_ACCESS_TTL = '2s';
      try {
        const a = await register('expiring');
        const socket = await connect(a.token);
        assert.strictEqual(await waitForDisconnect(socket, 4500), true, 'socket kept working after its token expired');
      } finally {
        env.JWT_ACCESS_TTL = original;
      }
    });
  });

  describe('Refresh token reuse is treated as theft', () => {
    test('replaying a rotated refresh token revokes the session', async () => {
      const original = authService.reuseGraceMs;
      authService.reuseGraceMs = 0;
      try {
        const a = await register('reuse');
        const rotated = await refresh(a.cookie);
        assert.strictEqual(rotated.status, 200);
        const newCookie = refreshCookie(rotated);

        assert.strictEqual((await refresh(a.cookie)).status, 401);
        assert.strictEqual((await refresh(newCookie)).status, 401, 'the thief\'s or victim\'s rotated token still works after reuse');
      } finally {
        authService.reuseGraceMs = original;
      }
    });

    test('a near-simultaneous retry from another tab does not sign the user out', async () => {
      const a = await register('reuse-grace');
      const rotated = await refresh(a.cookie);
      await refresh(a.cookie); // the second tab, a moment later, still holding the old cookie
      assert.strictEqual((await refresh(refreshCookie(rotated))).status, 200);
    });
  });

  describe('Login and sign-up do not reveal which emails exist', () => {
    test('an unknown email still costs a bcrypt comparison', async () => {
      const original = bcrypt.compare;
      let calls = 0;
      bcrypt.compare = (...args) => { calls += 1; return original.apply(bcrypt, args); };
      try {
        const res = (await login(`nobody.${++seq}@hardening.test`, 'Whatever123!')).res;
        assert.strictEqual(res.status, 401);
      } finally {
        bcrypt.compare = original;
      }
      assert.strictEqual(calls, 1, 'unknown emails answer faster than known ones');
    });

    test('sign-up is limited per address', async () => {
      const ip = nextIp();
      let last;
      for (let i = 0; i < 11; i++) {
        last = await fromIp(request(app).post('/api/v1/auth/register'), ip)
          .send({ name: 'Bulk', email: `bulk.${++seq}@hardening.test`, password: PASSWORD, confirmPassword: PASSWORD });
      }
      assert.strictEqual(last.status, 429);
    });
  });

  describe('Brute-force protection', () => {
    test('an account is locked after repeated failures, even from many addresses', async () => {
      const a = await register('spray');
      for (let i = 0; i < 10; i++) {
        await login(a.email, 'WrongPassword!');
      }
      const blocked = await login(a.email);
      assert.strictEqual(blocked.res.status, 429, 'correct password accepted after 10 failures from 10 addresses');
    });

    test('changing the password limits wrong current-password guesses', async () => {
      const a = await register('guess-current');
      let last;
      for (let i = 0; i < 6; i++) {
        last = await request(app).patch('/api/v1/users/me/password').set('Authorization', `Bearer ${a.token}`)
          .send({ currentPassword: `wrong-${i}`, newPassword: 'NewPassword456!', confirmPassword: 'NewPassword456!' });
      }
      assert.strictEqual(last.status, 429);
    });
  });

  describe('Passwords longer than bcrypt can use are refused', () => {
    const long = `${'x'.repeat(72)}Y`;

    test('sign-up', async () => {
      const res = await fromIp(request(app).post('/api/v1/auth/register'), nextIp())
        .send({ name: 'Long', email: `long.${++seq}@hardening.test`, password: long, confirmPassword: long });
      assert.strictEqual(res.status, 422);
    });

    test('password change', async () => {
      const a = await register('long-change');
      const res = await request(app).patch('/api/v1/users/me/password').set('Authorization', `Bearer ${a.token}`)
        .send({ currentPassword: PASSWORD, newPassword: long, confirmPassword: long });
      assert.strictEqual(res.status, 422);
    });

    test('password reset', async () => {
      const res = await fromIp(request(app).post('/api/v1/auth/reset-password'), nextIp())
        .send({ token: 'b'.repeat(64), password: long, confirmPassword: long });
      assert.strictEqual(res.status, 422);
    });
  });

  describe('JWT', () => {
    test('the payload carries no email address', async () => {
      const a = await register('payload');
      const payload = jwt.decode(a.token);
      assert.strictEqual(payload.email, undefined);
      assert.ok(payload.sid, 'token is not bound to its session');
    });

    test('only HS256 is accepted, even when signed with the real secret', async () => {
      const a = await register('alg');
      const forged = jwt.sign({ id: a.id, name: 'alg' }, env.JWT_ACCESS_SECRET, { algorithm: 'HS512', expiresIn: '5m' });
      const res = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${forged}`);
      assert.strictEqual(res.status, 401);
    });
  });

  describe('Cookie defaults in production', () => {
    // Load config/env.js in a clean process, bypassing the developer's server/.env.
    function loadEnv(vars) {
      const serverDir = path.resolve(__dirname, '../..');
      const script = `
        require.cache[require.resolve('dotenv')] = { id: 'dotenv', loaded: true, exports: { config: () => ({}) } };
        try { const e = require('./src/config/env'); console.log(JSON.stringify({ secure: e.COOKIE_SECURE, sameSite: e.COOKIE_SAME_SITE })); }
        catch (err) { console.log(JSON.stringify({ error: err.message })); }`;
      const childEnv = { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, JWT_ACCESS_SECRET: 'x'.repeat(40), ...vars };
      const out = spawnSync(process.execPath, ['-e', script], { cwd: serverDir, env: childEnv, encoding: 'utf8' });
      return JSON.parse(out.stdout.trim().split('\n').pop());
    }

    test('the refresh cookie is Secure by default when NODE_ENV=production', () => {
      assert.strictEqual(loadEnv({ NODE_ENV: 'production' }).secure, true);
    });

    test('it stays off by default in development', () => {
      assert.strictEqual(loadEnv({ NODE_ENV: 'development' }).secure, false);
    });

    test('SameSite=None without Secure is refused', () => {
      const result = loadEnv({ NODE_ENV: 'development', COOKIE_SAME_SITE: 'none', COOKIE_SECURE: 'false' });
      assert.match(result.error || '', /COOKIE_SAME_SITE/);
    });
  });
});
