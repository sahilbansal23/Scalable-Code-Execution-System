const { Worker } = require('bullmq');
const { redisConfig } = require('../config/redis');
const { QUEUE_NAME, MAX_CONCURRENT_JOBS } = require('../config/queue');
const { executeCode } = require('../executors');
const socketService = require('../services/socket.service');

function startWorker() {
  const worker = new Worker(
    QUEUE_NAME,
    async (job) => {
      const { job_id, user_id, language, code } = job.data;

      socketService.emitJobStatus(job_id, 'running', { user_id });

      const result = await executeCode(language, code);
      const finalStatus = result.status === 'success' ? 'completed' : 'failed';

      socketService.emitJobStatus(job_id, finalStatus, { user_id, result });

      return result;
    },
    {
      connection: redisConfig,
      concurrency: MAX_CONCURRENT_JOBS,
    }
  );

  worker.on('error', (err) => {
    console.error('[Worker] Unhandled error:', err.message);
  });

  // Catch worker-level job failures (unexpected throws) and notify clients
  worker.on('failed', (job, err) => {
    if (!job) return;
    socketService.emitJobStatus(job.data.job_id, 'failed', {
      user_id: job.data.user_id,
      result: { status: 'error', output: '', error: err.message, execution_time_ms: 0 },
    });
  });

  console.log(`[Worker] Started — concurrency: ${MAX_CONCURRENT_JOBS}`);
  return worker;
}

module.exports = { startWorker };
