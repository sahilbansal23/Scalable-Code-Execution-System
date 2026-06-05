const http = require('http');
const { Server } = require('socket.io');
const app = require('./app');
const socketService = require('./services/socket.service');
const { startWorker } = require('./workers/execution.worker');
const { getJobById } = require('./services/queue.service');

const PORT = process.env.PORT || 3000;

const httpServer = http.createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: process.env.CLIENT_ORIGIN || '*',
    methods: ['GET', 'POST'],
  },
});

socketService.init(io);

const STATE_MAP = {
  waiting: 'queued',
  active: 'running',
  completed: 'completed',
  failed: 'failed',
  delayed: 'queued',
};

io.on('connection', (socket) => {
  console.log(`[Socket] Connected: ${socket.id}`);

  // Client subscribes to a job room; if job already finished, emit current state immediately
  socket.on('subscribe', async (jobId) => {
    socket.join(`job:${jobId}`);

    try {
      const data = await getJobById(jobId);
      if (data && (data.state === 'completed' || data.state === 'failed')) {
        socket.emit('job:status', {
          jobId,
          status: STATE_MAP[data.state] || data.state,
          result: data.job.returnvalue || null,
        });
      }
    } catch (_) {}
  });

  socket.on('unsubscribe', (jobId) => {
    socket.leave(`job:${jobId}`);
  });

  socket.on('disconnect', () => {
    console.log(`[Socket] Disconnected: ${socket.id}`);
  });
});

startWorker();

httpServer.listen(PORT, () => {
  console.log(`[Server] Listening on port ${PORT}`);
});
