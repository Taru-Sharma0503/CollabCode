const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');

// Search candidate paths for .env so it resolves regardless of CWD
const envCandidates = [
  path.resolve(__dirname, '../../.env'), // server/.env
  path.resolve(process.cwd(), 'server/.env'),
  path.resolve(process.cwd(), '.env'),
  path.resolve(__dirname, '../../../.env')
];

const initialNodeEnv = process.env.NODE_ENV;

let envLoaded = false;
for (const envPath of envCandidates) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: true });
    envLoaded = true;
    break;
  }
}

if (!envLoaded) {
  dotenv.config({ override: true });
}

// Preserve test environment so tests never connect to persistent database
if (initialNodeEnv === 'test') {
  process.env.NODE_ENV = 'test';
}

// Signing key for access tokens. There is deliberately no built-in default: a key that ships
// with the source code lets anyone forge a login for any user. Tests get a random key per run.
const KNOWN_PUBLIC_JWT_SECRETS = new Set([
  'dev_collabcode_jwt_access_secret_32chars!',
  'collabcode_jwt_access_super_secret_dev_key_2026!',
  'your_jwt_access_secret_key_32chars!',
  'change-me-generate-with-openssl-rand-hex-32'
]);

function resolveJwtAccessSecret() {
  const secret = process.env.JWT_ACCESS_SECRET || '';
  if (!secret && process.env.NODE_ENV === 'test') {
    return require('crypto').randomBytes(32).toString('hex');
  }
  if (secret.length < 32 || KNOWN_PUBLIC_JWT_SECRETS.has(secret)) {
    throw new Error(
      'JWT_ACCESS_SECRET must be set to a private random value of at least 32 characters ' +
        '(for example the output of: openssl rand -hex 32). See server/.env.example.'
    );
  }
  return secret;
}

const env = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: parseInt(process.env.PORT, 10) || 5000,
  CLIENT_URL: process.env.CLIENT_URL || 'http://localhost:5173',
  MONGODB_URI: process.env.MONGODB_URI || '',
  REDIS_URL: process.env.REDIS_URL || '',
  JWT_ACCESS_SECRET: resolveJwtAccessSecret(),
  JWT_ACCESS_TTL: process.env.JWT_ACCESS_TTL || '15m',
  REFRESH_TOKEN_TTL_DAYS: parseInt(process.env.REFRESH_TOKEN_TTL_DAYS, 10) || 7,
  // Secure cookies by default in production; set COOKIE_SECURE explicitly to override.
  COOKIE_SECURE: process.env.COOKIE_SECURE
    ? process.env.COOKIE_SECURE === 'true'
    : (process.env.NODE_ENV || 'development') === 'production',
  COOKIE_SAME_SITE: (process.env.COOKIE_SAME_SITE || 'lax').toLowerCase(),
  PASSWORD_RESET_BASE_URL: process.env.PASSWORD_RESET_BASE_URL || 'http://localhost:5173/reset-password',
  // Number of proxy hops in front of the server (e.g. 1 on Render/Railway). Empty = none.
  TRUST_PROXY: /^\d+$/.test(process.env.TRUST_PROXY || '') ? parseInt(process.env.TRUST_PROXY, 10) : process.env.TRUST_PROXY || '',
  EXECUTION_SERVICE_URL: process.env.EXECUTION_SERVICE_URL || '',
  EXECUTION_SERVICE_SECRET: process.env.EXECUTION_SERVICE_SECRET || '',

  // Code execution sandbox. "docker" (default) runs each execution in a locked-down container.
  // "unsafe-local" runs code directly on the host: development/tests only, refused in production.
  EXECUTION_SANDBOX:
    process.env.EXECUTION_SANDBOX || (process.env.NODE_ENV === 'test' ? 'unsafe-local' : 'docker'),
  EXECUTION_IMAGE_JAVASCRIPT: process.env.EXECUTION_IMAGE_JAVASCRIPT || 'node:22-alpine',
  EXECUTION_IMAGE_PYTHON: process.env.EXECUTION_IMAGE_PYTHON || 'python:3.12-alpine',
  EXECUTION_TIMEOUT_MS: parseInt(process.env.EXECUTION_TIMEOUT_MS, 10) || 5000,
  EXECUTION_MEMORY_MB: parseInt(process.env.EXECUTION_MEMORY_MB, 10) || 128,
  EXECUTION_CPUS: parseFloat(process.env.EXECUTION_CPUS) || 0.5,
  EXECUTION_MAX_OUTPUT_BYTES: parseInt(process.env.EXECUTION_MAX_OUTPUT_BYTES, 10) || 64 * 1024,
  EXECUTION_CONCURRENCY: parseInt(process.env.EXECUTION_CONCURRENCY, 10) || 2
};

// Browsers drop SameSite=None cookies that aren't Secure, which silently breaks sign-in.
if (env.COOKIE_SAME_SITE === 'none' && !env.COOKIE_SECURE) {
  throw new Error('COOKIE_SAME_SITE=none requires COOKIE_SECURE=true (browsers reject insecure SameSite=None cookies).');
}

if (env.NODE_ENV === 'production') {
  if (process.env.COOKIE_SECURE === 'false') {
    console.warn('[config] COOKIE_SECURE=false in production: the refresh cookie will be sent over plain HTTP.');
  }
  if (env.TRUST_PROXY === '') {
    console.warn('[config] TRUST_PROXY is not set in production: behind a proxy every client shares one IP for rate limiting.');
  }
}

module.exports = env;
