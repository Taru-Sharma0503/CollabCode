const Execution = require('../../models/Execution');
const File = require('../../models/File');
const env = require('../../config/env');
const { EXECUTION_STATUS, ERROR_CODES } = require('../../../../shared/contracts/constants');
const { SOCKET_EVENTS, ROOMS } = require('../../../../shared/contracts/socketEvents');
const { AppError } = require('../../middleware/errorHandler');
const documentManager = require('../../collaboration/documentManager');
const sandbox = require('./sandbox');
const { isObjectIdString } = require('../../utils/ids');

const OUTPUT_FLUSH_INTERVAL_MS = 50; // batch output chunks instead of one socket event per write
const FINAL_STATUSES = [
  EXECUTION_STATUS.COMPLETED,
  EXECUTION_STATUS.FAILED,
  EXECUTION_STATUS.TIMED_OUT,
  EXECUTION_STATUS.CANCELLED
];

function formatBytes(bytes) {
  return bytes >= 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024))} MB` : `${Math.round(bytes / 1024)} KB`;
}

class ExecutionsService {
  constructor() {
    this.activeProcesses = new Map(); // executionId -> { kill }
    this.cancelledExecutions = new Set(); // executionIds cancelled while running
    this.warnedAboutExternalService = false;
    // Small worker pool: at most EXECUTION_CONCURRENCY programs run at once, the rest wait in order.
    this.queue = [];
    this.running = 0;
  }

  enqueue(job) {
    this.queue.push(job);
    this.drainQueue();
  }

  drainQueue() {
    while (this.running < Math.max(1, env.EXECUTION_CONCURRENCY) && this.queue.length > 0) {
      const job = this.queue.shift();
      this.running += 1;
      Promise.resolve()
        .then(job)
        .catch((err) => console.error('[Execution] Queued job crashed:', err))
        .finally(() => {
          this.running -= 1;
          this.drainQueue();
        });
    }
  }

  async submitExecution(workspaceId, { fileId, language, stdin = '' }, io = null) {
    if (!isObjectIdString(fileId)) {
      throw new AppError('fileId must be a file id.', 422, ERROR_CODES.VALIDATION_ERROR);
    }
    if (!language || typeof language !== 'string') {
      throw new AppError('language is required.', 422, ERROR_CODES.VALIDATION_ERROR);
    }
    if (stdin !== undefined && stdin !== null && typeof stdin !== 'string') {
      throw new AppError('stdin must be a string.', 422, ERROR_CODES.VALIDATION_ERROR);
    }

    const normalizedLang = language.toLowerCase().trim();
    if (!Object.keys(sandbox.LANGUAGES).includes(normalizedLang)) {
      throw new AppError(`Unsupported language: "${language}". Allowed languages: javascript, python.`, 422, ERROR_CODES.VALIDATION_ERROR);
    }

    // Persist live collaborative edits first so we run what users currently see,
    // not the last debounced snapshot.
    await documentManager.flushDoc(workspaceId, fileId);

    const file = await File.findOne({ _id: fileId, workspaceId });
    if (!file) {
      throw new AppError('File not found in this workspace.', 404, ERROR_CODES.NOT_FOUND);
    }
    if (file.type !== 'file') {
      throw new AppError('Only files can be executed.', 422, ERROR_CODES.VALIDATION_ERROR);
    }

    const execution = await Execution.create({
      workspaceId,
      fileId,
      language: normalizedLang,
      stdin: stdin || '',
      status: EXECUTION_STATUS.QUEUED,
      stdout: '',
      stderr: ''
    });

    this.enqueue(() => this.executeJob(execution.id, workspaceId, file.content || '', normalizedLang, stdin, io));

    return {
      id: execution.id,
      status: execution.status,
      language: execution.language,
      createdAt: execution.createdAt
    };
  }

  async executeJob(executionId, workspaceId, code, language, stdin, io) {
    const startTime = Date.now();
    const room = ROOMS.workspace(workspaceId);

    try {
      // Atomically move queued -> running so a cancel that lands in between is not overwritten
      const execution = await Execution.findOneAndUpdate(
        { _id: executionId, status: EXECUTION_STATUS.QUEUED },
        { status: EXECUTION_STATUS.RUNNING },
        { new: true }
      );
      if (!execution) return;

      if (io) {
        io.to(room).emit(SOCKET_EVENTS.EXECUTION_STATUS, {
          executionId,
          status: EXECUTION_STATUS.RUNNING
        });
      }

      if (env.EXECUTION_SERVICE_URL && !this.warnedAboutExternalService) {
        this.warnedAboutExternalService = true;
        console.warn('[Execution] EXECUTION_SERVICE_URL is set but no external runner is implemented; using the built-in sandbox.');
      }

      // Never fall back to running user code unsandboxed: fail loudly instead.
      await sandbox.assertSandboxAvailable();
      await this.runSandboxed(execution, code, language, stdin, io, room, startTime);
    } catch (err) {
      console.error(`[Execution] Job ${executionId} failed:`, err.message);
      await Execution.updateOne(
        { _id: executionId, status: { $ne: EXECUTION_STATUS.CANCELLED } },
        {
          status: EXECUTION_STATUS.FAILED,
          stderr: err.message,
          duration: Date.now() - startTime
        }
      );
      if (io) {
        io.to(room).emit(SOCKET_EVENTS.EXECUTION_OUTPUT, { executionId, stream: 'stderr', chunk: `${err.message}\n` });
        io.to(room).emit(SOCKET_EVENTS.EXECUTION_STATUS, {
          executionId,
          status: EXECUTION_STATUS.FAILED,
          error: err.message
        });
      }
    }
  }

  async runSandboxed(execution, code, language, stdin, io, room, startTime) {
    const executionId = execution.id;
    const maxOutput = env.EXECUTION_MAX_OUTPUT_BYTES;
    const timeoutMs = env.EXECUTION_TIMEOUT_MS;

    const { proc, kill, cleanup } = await sandbox.startSandboxedProcess({ executionId, language, code });
    this.activeProcesses.set(executionId, { kill });

    return new Promise((resolve) => {
      const captured = { stdout: '', stderr: '' };
      const pending = { stdout: '', stderr: '' };
      let outputBytes = 0;
      let outputLimitHit = false;
      let isTimedOut = false;
      let settled = false;
      let flushTimer = null;

      const flush = () => {
        flushTimer = null;
        if (!io) return;
        for (const stream of ['stdout', 'stderr']) {
          if (pending[stream]) {
            io.to(room).emit(SOCKET_EVENTS.EXECUTION_OUTPUT, { executionId, stream, chunk: pending[stream] });
            pending[stream] = '';
          }
        }
      };

      const push = (stream, text) => {
        captured[stream] += text;
        pending[stream] += text;
        if (!flushTimer) flushTimer = setTimeout(flush, OUTPUT_FLUSH_INTERVAL_MS);
      };

      const onData = (stream) => (chunk) => {
        if (outputLimitHit) return;
        let text = chunk.toString();
        const remaining = maxOutput - outputBytes;
        if (Buffer.byteLength(text) > remaining) {
          text = Buffer.from(text).subarray(0, Math.max(0, remaining)).toString();
          outputLimitHit = true;
        }
        outputBytes += Buffer.byteLength(text);
        if (text) push(stream, text);
        if (outputLimitHit) {
          push('stderr', `\n[Output limit of ${formatBytes(maxOutput)} reached. The program was stopped.]\n`);
          kill();
        }
      };

      proc.stdout?.on('data', onData('stdout'));
      proc.stderr?.on('data', onData('stderr'));

      // Always close stdin, otherwise programs that read input (input(), readline)
      // block until the timeout even when no stdin was provided.
      if (proc.stdin) {
        proc.stdin.on('error', () => {}); // ignore EPIPE if the process exits early
        if (stdin) proc.stdin.write(stdin);
        proc.stdin.end();
      }

      // Host-side watchdog. In Docker mode the container enforces the limit itself; this
      // backstop also allows for container start-up time.
      const watchdogMs = sandbox.sandboxMode() === 'docker' ? timeoutMs + 10_000 : timeoutMs;
      const timer = setTimeout(() => {
        isTimedOut = true;
        kill();
      }, watchdogMs);

      const finish = async (exitCode, spawnError = null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (flushTimer) clearTimeout(flushTimer);
        this.activeProcesses.delete(executionId);
        cleanup();
        const duration = Date.now() - startTime;

        if (spawnError) {
          captured.stderr += spawnError.message;
          push('stderr', spawnError.message);
        }

        // Cancelled by a user: cancelExecution already stored/broadcast the final status
        if (this.cancelledExecutions.has(executionId)) {
          this.cancelledExecutions.delete(executionId);
          flush();
          await Execution.updateOne(
            { _id: executionId },
            { stdout: captured.stdout, stderr: captured.stderr, exitCode: exitCode ?? -1, duration }
          );
          resolve();
          return;
        }

        // SIGKILL from the in-container `timeout`, or the host watchdog firing
        const killed = exitCode === 137 || exitCode === 124;
        const ranOutOfTime = isTimedOut || (killed && !outputLimitHit && duration >= timeoutMs);

        let finalStatus = EXECUTION_STATUS.COMPLETED;
        if (ranOutOfTime) {
          finalStatus = EXECUTION_STATUS.TIMED_OUT;
          push('stderr', `\n[Execution timed out after ${timeoutMs}ms limit]\n`);
        } else if (spawnError || outputLimitHit || exitCode !== 0) {
          finalStatus = EXECUTION_STATUS.FAILED;
          const sandboxProblem = sandbox.describeSandboxFailure(exitCode, captured.stderr);
          if (sandboxProblem) {
            push('stderr', `\n${sandboxProblem}\n`);
          } else if (killed && !outputLimitHit) {
            push('stderr', `\n[Program was killed. It may have exceeded the ${env.EXECUTION_MEMORY_MB} MB memory limit.]\n`);
          }
        }
        flush();

        // Only overwrite the status if nobody cancelled the run in the meantime (for example
        // while the sandbox was still starting).
        const result = await Execution.updateOne(
          { _id: executionId, status: EXECUTION_STATUS.RUNNING },
          {
            status: finalStatus,
            stdout: captured.stdout,
            stderr: captured.stderr,
            exitCode: exitCode ?? -1,
            duration
          }
        );
        if (result.modifiedCount === 0) {
          await Execution.updateOne(
            { _id: executionId },
            { stdout: captured.stdout, stderr: captured.stderr, exitCode: exitCode ?? -1, duration }
          );
          resolve();
          return;
        }

        if (io) {
          io.to(room).emit(SOCKET_EVENTS.EXECUTION_STATUS, {
            executionId,
            status: finalStatus,
            exitCode,
            duration
          });
        }

        resolve();
      };

      proc.on('close', (exitCode) => finish(exitCode));
      proc.on('error', (err) => finish(-1, err));
    });
  }

  async getExecution(workspaceId, executionId) {
    const execution = await Execution.findOne({ _id: executionId, workspaceId });
    if (!execution) {
      throw new AppError('Execution record not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    return {
      id: execution.id,
      workspaceId: execution.workspaceId.toString(),
      fileId: execution.fileId.toString(),
      language: execution.language,
      status: execution.status,
      stdout: execution.stdout || '',
      stderr: execution.stderr || '',
      exitCode: execution.exitCode,
      duration: execution.duration,
      createdAt: execution.createdAt
    };
  }

  async cancelExecution(workspaceId, executionId, io = null) {
    const execution = await Execution.findOne({ _id: executionId, workspaceId });
    if (!execution) {
      throw new AppError('Execution record not found.', 404, ERROR_CODES.NOT_FOUND);
    }

    // Finished runs cannot be cancelled; return their final state unchanged
    if (FINAL_STATUSES.includes(execution.status)) {
      return {
        id: execution.id,
        status: execution.status,
        language: execution.language
      };
    }

    if (this.activeProcesses.has(executionId)) {
      this.cancelledExecutions.add(executionId);
      this.activeProcesses.get(executionId).kill();
    }

    execution.status = EXECUTION_STATUS.CANCELLED;
    execution.duration = execution.duration ?? Date.now() - execution.createdAt.getTime();
    await execution.save();

    if (io) {
      io.to(ROOMS.workspace(workspaceId)).emit(SOCKET_EVENTS.EXECUTION_STATUS, {
        executionId,
        status: EXECUTION_STATUS.CANCELLED
      });
    }

    return {
      id: execution.id,
      status: execution.status,
      language: execution.language
    };
  }
}

module.exports = new ExecutionsService();
