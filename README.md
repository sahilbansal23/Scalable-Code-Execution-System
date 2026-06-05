# Scalable Code Execution System

A fault-tolerant, real-time code execution backend built for Code Guru. Handles concurrent execution requests via a Redis-backed job queue and streams lifecycle events to clients over WebSockets.

---

## Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js + Express 5 |
| Queue | BullMQ (Redis-backed) |
| Real-time | Socket.io |
| Execution | `child_process.spawn` (process isolation) |
| Languages | JavaScript (Node.js), Python |

---

## Architecture Overview

```
Client
  │
  ├─ POST /api/execute ──► Express API ──► BullMQ Queue (Redis)
  │                              │                    │
  │                        202 + job_id          Worker picks up
  │                                                   │
  └─ Socket.io subscribe(job_id) ◄── job:status events (queued → running → completed/failed)
```

See [DESIGN.md](./DESIGN.md) for full architecture, tradeoffs, and scaling strategy.

---

## Setup

### Prerequisites

- Node.js 18+
- Redis running locally (or remote)
- Python 3 (for Python execution support)

### Install

```bash
git clone https://github.com/sahilbansal23/Scalable-Code-Execution-System.git
cd Scalable-Code-Execution-System
npm install
```

### Configure

```bash
cp .env.example .env
# Edit .env — set REDIS_HOST, REDIS_PORT, PYTHON_BIN if needed
```

### Run Redis (Docker)

```bash
docker run -d -p 6379:6379 redis:alpine
```

### Start

```bash
# Development (auto-reload)
npm run dev

# Production
npm start
```

Server starts on `http://localhost:3000`.

---

## API Reference

### POST /api/execute

Submit code for execution.

**Request**
```json
{
  "user_id": "user-123",
  "language": "javascript",
  "code": "console.log('Hello sahil')"
}
```

**Response** `202 Accepted`
```json
{
  "job_id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "status": "queued",
  "message": "Job queued. Subscribe to WebSocket room job_id for real-time updates."
}
```

### GET /api/execute/:jobId

Poll job state (fallback for clients that miss WebSocket events).

**Response**
```json
{
  "job_id": "f47ac10b-...",
  "status": "completed",
  "result": {
    "status": "success",
    "output": "Hello sahil",
    "error": null,
    "execution_time_ms": 84
  }
}
```

### GET /health

```json
{ "status": "ok", "timestamp": "2026-06-02T10:00:00.000Z" }
```

---

## WebSocket Events

Connect to Socket.io at `http://localhost:3000`.

### Client → Server

| Event | Payload | Description |
|---|---|---|
| `subscribe` | `job_id` (string) | Join the job room to receive updates |
| `unsubscribe` | `job_id` (string) | Leave the job room |

### Server → Client

| Event | Payload | Description |
|---|---|---|
| `job:status` | see below | Lifecycle update |

**job:status payload**
```json
{
  "jobId": "f47ac10b-...",
  "status": "queued | running | completed | failed",
  "user_id": "user-123",
  "result": {
    "status": "success | error | timeout",
    "output": "Hello World",
    "error": null,
    "execution_time_ms": 84
  }
}
```
`result` is present only on `completed` and `failed` events.

---

## Execution Lifecycle

```
queued → running → completed
                 → failed (runtime error / exception)
                 → failed (timeout after 5 seconds)
```

---

## Supported Languages

| Language | Key |
|---|---|
| JavaScript | `javascript` |
| Python | `python` |

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | HTTP server port |
| `REDIS_HOST` | `127.0.0.1` | Redis hostname |
| `REDIS_PORT` | `6379` | Redis port |
| `REDIS_PASSWORD` | _(empty)_ | Redis auth password |
| `EXECUTION_TIMEOUT_MS` | `5000` | Max execution time per job |
| `MAX_CONCURRENT_JOBS` | `10` | Worker concurrency per instance |
| `PYTHON_BIN` | `python3` | Python binary path |
| `CLIENT_ORIGIN` | `*` | CORS allowed origin |
