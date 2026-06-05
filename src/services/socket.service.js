let _io = null;

function init(io) {
  _io = io;
}

function getIO() {
  if (!_io) throw new Error('Socket.io not initialized');
  return _io;
}

function emitJobStatus(jobId, status, data = {}) {
  getIO().to(`job:${jobId}`).emit('job:status', { jobId, status, ...data });
}

module.exports = { init, getIO, emitJobStatus };
