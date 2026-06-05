const { v4: uuidv4 } = require('uuid');
const { enqueueJob, getJobById } = require('../services/queue.service');
const socketService = require('../services/socket.service');

const STATE_MAP = {
  waiting: 'queued',
  active: 'running',
  completed: 'completed',
  failed: 'failed',
  delayed: 'queued',
  unknown: 'unknown',
};

async function submitExecution(req, res, next) {
  try {
    const { user_id, language, code } = req.body;
    const job_id = uuidv4();

    await enqueueJob({ job_id, user_id, language, code });

    socketService.emitJobStatus(job_id, 'queued', { user_id });

    res.status(202).json({
      job_id,
      status: 'queued',
      message: 'Job queued. Subscribe to WebSocket room job_id for real-time updates.',
    });
  } catch (err) {
    next(err);
  }
}

async function getExecution(req, res, next) {
  try {
    const { jobId } = req.params;
    const data = await getJobById(jobId);

    if (!data) {
      return res.status(404).json({ error: 'Job not found' });
    }

    res.json({
      job_id: jobId,
      status: STATE_MAP[data.state] || data.state,
      result: data.job.returnvalue || null,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { submitExecution, getExecution };
