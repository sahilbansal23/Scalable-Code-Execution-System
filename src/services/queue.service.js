const { Queue } = require('bullmq');
const { redisConfig } = require('../config/redis');
const { QUEUE_NAME } = require('../config/queue');

const executionQueue = new Queue(QUEUE_NAME, {
  connection: redisConfig,
  defaultJobOptions: {
    removeOnComplete: 100,
    removeOnFail: 50,
    attempts: 1, // no retries — code execution is deterministic
  },
});

async function enqueueJob(jobData) {
  return executionQueue.add('execute', jobData, { jobId: jobData.job_id });
}

async function getJobById(jobId) {
  const job = await executionQueue.getJob(jobId);
  if (!job) return null;
  const state = await job.getState();
  return { job, state };
}

module.exports = { executionQueue, enqueueJob, getJobById };
