const { spawn } = require('child_process');
const Execution = require('../../models/Execution');
const File = require('../../models/File');
const env = require('../../config/env');
const { EXECUTION_STATUS, SUPPORTED_LANGUAGES, ERROR_CODES } = require('../../../../shared/contracts/constants');
const { SOCKET_EVENTS, ROOMS } = require('../../../../shared/contracts/socketEvents');
const { AppError } = require('../../middleware/errorHandler');
const documentManager = require('../../collaboration/documentManager');

const EXECUTION_TIMEOUT_MS = 5000;
const MAX_OUTPUT_BYTES = 1024 * 1024; // cap captured stdout/stderr at 1 MB each
const FINAL_STATUSES = [
  EXECUTION_STATUS.COMPLETED,
  EXECUTION_STATUS.FAILED,
  EXECUTION_STATUS.TIMED_OUT,
  EXECUTION_STATUS.CANCELLED
];

class ExecutionsService {
  constructor() {
    this.activeProcesses = new Map(); // executionId -> ChildProcess
    this.cancelledExecutions = new Set(); // executionIds cancelled while running
    this.warnedAboutExternalService = false;
  }

  async submitExecution(workspaceId, { fileId, language, stdin = '' }, io = null) {
    if (!fileId || !language || typeof language !== 'string') {
      throw new AppError('fileId and language are required.', 422, ERROR_CODES.VALIDATION_ERROR);
    }
    if (stdin !== undefined && stdin !== null && typeof stdin !== 'string') {
      throw new AppError('stdin must be a string.', 422, ERROR_CODES.VALIDATION_ERROR);
    }

    const normalizedLang = language.toLowerCase().trim();
    if (!['javascript', 'python'].includes(normalizedLang)) {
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

    // Run execution asynchronously outside main event loop
    setImmediate(() => {
      this.executeJob(execution.id, workspaceId, file.content || '', normalizedLang, stdin, io);
    });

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

      // An external execution provider is not implemented yet; fall back to the
      // local sandbox instead of crashing every job with "not a function".
      if (env.EXECUTION_SERVICE_URL && !this.warnedAboutExternalService) {
        this.warnedAboutExternalService = true;
        console.warn('[Execution] EXECUTION_SERVICE_URL is set but no external runner is implemented; using local sandbox.');
      }

      // Isolated subprocess execution with strict limits
      await this.runSandboxedSubprocess(execution, code, language, stdin, io, room, startTime);
    } catch (err) {
      console.error(`[Execution] Job ${executionId} failed:`, err);
      await Execution.updateOne(
        { _id: executionId },
        {
          status: EXECUTION_STATUS.FAILED,
          stderr: err.message,
          duration: Date.now() - startTime
        }
      );
      if (io) {
        io.to(room).emit(SOCKET_EVENTS.EXECUTION_STATUS, {
          executionId,
          status: EXECUTION_STATUS.FAILED,
          error: err.message
        });
      }
    }
  }

  runSandboxedSubprocess(execution, code, language, stdin, io, room, startTime) {
    return new Promise((resolve) => {
      const executionId = execution.id;
      let cmd, args;

      if (language === 'javascript') {
        cmd = 'node';
        args = ['--max-old-space-size=64', '-e', code];
      } else if (language === 'python') {
        cmd = 'python';
        args = ['-c', code];
      }

      let stdoutAccumulator = '';
      let stderrAccumulator = '';
      let isTimedOut = false;
      let settled = false;

      const appendCapped = (current, text) => {
        if (current.length >= MAX_OUTPUT_BYTES) return current;
        const next = current + text;
        return next.length > MAX_OUTPUT_BYTES
          ? `${next.slice(0, MAX_OUTPUT_BYTES)}\n[Output truncated]`
          : next;
      };

      // NOTE: no spawn `timeout` option — it would SIGTERM the process before our
      // watchdog fires and the run would be reported as "failed" instead of "timed_out".
      const proc = spawn(cmd, args, {
        env: { PATH: process.env.PATH },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      });

      this.activeProcesses.set(executionId, proc);

      // Always close stdin, otherwise programs that read input (input(), readline)
      // block until the timeout even when no stdin was provided.
      if (proc.stdin) {
        proc.stdin.on('error', () => {}); // ignore EPIPE if the process exits early
        if (stdin) proc.stdin.write(stdin);
        proc.stdin.end();
      }

      // Stream stdout chunks
      proc.stdout?.on('data', (chunk) => {
        const text = chunk.toString();
        stdoutAccumulator = appendCapped(stdoutAccumulator, text);
        if (io) {
          io.to(room).emit(SOCKET_EVENTS.EXECUTION_OUTPUT, {
            executionId,
            stream: 'stdout',
            chunk: text
          });
        }
      });

      // Stream stderr chunks
      proc.stderr?.on('data', (chunk) => {
        const text = chunk.toString();
        stderrAccumulator = appendCapped(stderrAccumulator, text);
        if (io) {
          io.to(room).emit(SOCKET_EVENTS.EXECUTION_OUTPUT, {
            executionId,
            stream: 'stderr',
            chunk: text
          });
        }
      });

      // Timeout watchdog
      const timer = setTimeout(() => {
        isTimedOut = true;
        proc.kill('SIGKILL');
      }, EXECUTION_TIMEOUT_MS);

      proc.on('close', async (exitCode) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.activeProcesses.delete(executionId);
        const duration = Date.now() - startTime;

        // Cancelled by a user: cancelExecution already stored/broadcast the final status
        if (this.cancelledExecutions.has(executionId)) {
          this.cancelledExecutions.delete(executionId);
          await Execution.updateOne(
            { _id: executionId },
            { stdout: stdoutAccumulator, stderr: stderrAccumulator, exitCode: exitCode ?? -1, duration }
          );
          resolve();
          return;
        }

        let finalStatus = EXECUTION_STATUS.COMPLETED;
        if (isTimedOut) {
          finalStatus = EXECUTION_STATUS.TIMED_OUT;
          stderrAccumulator += `\n[Execution timed out after ${EXECUTION_TIMEOUT_MS}ms limit]`;
        } else if (exitCode !== 0) {
          finalStatus = EXECUTION_STATUS.FAILED;
        }

        await Execution.updateOne(
          { _id: executionId },
          {
            status: finalStatus,
            stdout: stdoutAccumulator,
            stderr: stderrAccumulator,
            exitCode: exitCode ?? -1,
            duration
          }
        );

        if (io) {
          io.to(room).emit(SOCKET_EVENTS.EXECUTION_STATUS, {
            executionId,
            status: finalStatus,
            exitCode,
            duration
          });
        }

        resolve();
      });

      proc.on('error', async (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.activeProcesses.delete(executionId);
        const duration = Date.now() - startTime;

        await Execution.updateOne(
          { _id: executionId },
          {
            status: EXECUTION_STATUS.FAILED,
            stderr: err.message,
            duration
          }
        );

        if (io) {
          io.to(room).emit(SOCKET_EVENTS.EXECUTION_STATUS, {
            executionId,
            status: EXECUTION_STATUS.FAILED,
            error: err.message
          });
        }

        resolve();
      });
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
      const proc = this.activeProcesses.get(executionId);
      this.cancelledExecutions.add(executionId);
      proc.kill('SIGKILL');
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
