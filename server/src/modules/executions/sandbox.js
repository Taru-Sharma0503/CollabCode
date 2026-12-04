const { spawn, execFile } = require('child_process');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const env = require('../../config/env');

/**
 * Builds the command used to run untrusted code.
 *
 * "docker" (the default) runs every execution in a throwaway container:
 *   - no network, read-only root filesystem, small noexec /tmp
 *   - memory, CPU, process-count and open-file limits
 *   - unprivileged user, all Linux capabilities dropped, no privilege escalation
 *   - the user's code is mounted read-only; nothing from the host is visible
 *
 * "unsafe-local" runs the code as a plain child process on the host. It exists only for
 * development and the test suite, must be opted into explicitly, and is refused in production.
 */

const LANGUAGES = {
  javascript: {
    fileName: 'main.js',
    image: () => env.EXECUTION_IMAGE_JAVASCRIPT,
    containerCommand: (file) => ['node', `--max-old-space-size=${Math.max(16, env.EXECUTION_MEMORY_MB - 32)}`, file],
    localCommand: (file) => ['node', ['--max-old-space-size=64', file]]
  },
  python: {
    fileName: 'main.py',
    image: () => env.EXECUTION_IMAGE_PYTHON,
    containerCommand: (file) => ['python', '-B', '-u', file],
    localCommand: (file) => [process.platform === 'win32' ? 'python' : 'python3', ['-B', '-u', file]]
  }
};

const DOCKER_CHECK_TTL_MS = 30_000;
let dockerCheck = { at: 0, ok: false, error: null };

function sandboxMode() {
  return env.EXECUTION_SANDBOX === 'unsafe-local' ? 'unsafe-local' : 'docker';
}

/** Resolves when the Docker daemon is reachable; throws a user-facing error otherwise. */
async function assertSandboxAvailable() {
  if (sandboxMode() === 'unsafe-local') {
    if (env.NODE_ENV === 'production') {
      throw new Error('Unsandboxed execution (EXECUTION_SANDBOX=unsafe-local) is not allowed in production.');
    }
    return;
  }

  if (Date.now() - dockerCheck.at < DOCKER_CHECK_TTL_MS) {
    if (dockerCheck.ok) return;
    throw dockerCheck.error;
  }

  const ok = await new Promise((resolve) => {
    execFile('docker', ['version', '--format', '{{.Server.Version}}'], { timeout: 5000, windowsHide: true }, (err) =>
      resolve(!err)
    );
  });

  dockerCheck = {
    at: Date.now(),
    ok,
    error: ok
      ? null
      : new Error(
          'Code runs inside a Docker sandbox, but Docker is not available on the server. ' +
            'Start Docker (or Docker Desktop) and try again.'
        )
  };
  if (!ok) throw dockerCheck.error;
}

/** The `docker run` arguments for one execution. Exported so the lockdown flags can be tested. */
function buildDockerArgs({ containerName, workDir, language }) {
  const spec = LANGUAGES[language];
  const timeoutSecs = Math.ceil(env.EXECUTION_TIMEOUT_MS / 1000);
  return [
    'run',
    '--rm',
    '-i',
    '--name', containerName,
    '--pull', 'never',
    '--network', 'none',
    '--read-only',
    '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=16m',
    '--memory', `${env.EXECUTION_MEMORY_MB}m`,
    '--memory-swap', `${env.EXECUTION_MEMORY_MB}m`,
    '--cpus', String(env.EXECUTION_CPUS),
    '--pids-limit', '64',
    '--ulimit', 'nofile=64:64',
    '--ulimit', 'fsize=1048576:1048576',
    '--user', '65534:65534',
    '--cap-drop', 'ALL',
    '--security-opt', 'no-new-privileges',
    '--env', 'HOME=/tmp',
    '--mount', `type=bind,source=${workDir},target=/sandbox,readonly`,
    '--workdir', '/sandbox',
    spec.image(),
    // The in-container timeout enforces the limit on the program itself, so slow container
    // start-up doesn't eat into the user's time budget. The host watchdog is the backstop.
    'timeout', '-s', 'KILL', String(timeoutSecs),
    ...spec.containerCommand(`/sandbox/${spec.fileName}`)
  ];
}

/**
 * Writes the code to a private temp directory and starts the sandboxed process.
 * Returns { proc, kill, cleanup }. `kill` stops the program (and its container).
 */
async function startSandboxedProcess({ executionId, language, code }) {
  const spec = LANGUAGES[language];
  if (!spec) throw new Error(`Unsupported language: ${language}`);

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'collabcode-exec-'));
  const hostFile = path.join(workDir, spec.fileName);
  await fs.writeFile(hostFile, code, { encoding: 'utf8', mode: 0o644 });
  // The container runs as "nobody"; it must be able to read the mounted directory.
  await fs.chmod(workDir, 0o755).catch(() => {});

  const cleanup = () => fs.rm(workDir, { recursive: true, force: true }).catch(() => {});

  if (sandboxMode() === 'unsafe-local') {
    const [cmd, args] = spec.localCommand(hostFile);
    const proc = spawn(cmd, args, {
      cwd: workDir,
      // Only what the interpreter needs to start; no secrets from the server's environment.
      env: Object.fromEntries(
        Object.entries({ PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT }).filter(([, v]) => v)
      ),
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    });
    return { proc, kill: () => proc.kill('SIGKILL'), cleanup };
  }

  const containerName = `collabcode-exec-${executionId}`;
  const args = buildDockerArgs({ containerName, workDir, language });

  const proc = spawn('docker', args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });

  // Killing the docker CLI does not stop the container, so remove it explicitly.
  const kill = () => {
    execFile('docker', ['rm', '-f', containerName], { timeout: 10_000, windowsHide: true }, () => {});
    proc.kill('SIGKILL');
  };

  return { proc, kill, cleanup };
}

/** Turns docker's own failures (as opposed to the user's program failing) into readable messages. */
function describeSandboxFailure(exitCode, stderr) {
  if (sandboxMode() !== 'docker') return null;
  if (exitCode === 125) {
    if (/No such image|pull access denied|not found/i.test(stderr)) {
      return (
        'The sandbox image for this language is not installed on the server. ' +
        `Run: docker pull ${env.EXECUTION_IMAGE_JAVASCRIPT} && docker pull ${env.EXECUTION_IMAGE_PYTHON}`
      );
    }
    return 'The code sandbox failed to start.';
  }
  return null;
}

module.exports = {
  LANGUAGES,
  sandboxMode,
  buildDockerArgs,
  assertSandboxAvailable,
  startSandboxedProcess,
  describeSandboxFailure
};
