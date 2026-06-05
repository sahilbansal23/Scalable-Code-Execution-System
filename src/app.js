require('dotenv').config();
const express = require('express');
const cors = require('cors');
const executionRoutes = require('./routes/execution.routes');
const { errorHandler } = require('./middlewares/error.middleware');

const app = express();

app.use(cors({ origin: process.env.CLIENT_ORIGIN || '*' }));
app.use(express.json({ limit: '1mb' }));

app.get('/health', (req, res) =>
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
);

app.use('/', executionRoutes);
app.use(errorHandler);

module.exports = app;
