# DESIGN.md — Scalable Code Execution System

---

## 1. System Architecture

### Key Components

```
┌─────────────────────────────────────────────────────────────┐
│                        CLIENT                               │
│  HTTP POST /api/execute  ←→  Socket.io (job:status events) │
└────────────────┬────────────────────────┬───────────────────┘
                 │ REST                   │ WebSocket
┌────────────────▼────────────────────────▼───────────────────┐
│                     API LAYER (Express 5)                   │
│  POST /api/execute   GET /api/execute/:jobId   /health      │
│  Validate → Controller → enqueueJob → return job_id        │
└────────────────────────────┬────────────────────────────────┘
                             │ BullMQ.add()
┌────────────────────────────▼────────────────────────────────┐
│                    REDIS (BullMQ Queue)                     │
│  Queue: "code-execution"                                    │
│  Job state: waiting → active → completed / failed          │
└────────────────────────────┬────────────────────────────────┘
                             │ BullMQ.Worker picks up job
┌────────────────────────────▼────────────────────────────────┐
│                     WORKER LAYER                            │
│  Concurrency: N (configurable via MAX_CONCURRENT_JOBS)     │
│  1. Emit "running" via Socket.io                           │
│  2. Route to language executor                             │
│  3. Emit "completed" or "failed" with result               │
└────────────────────────────┬────────────────────────────────┘
                             │ child_process.spawn()
┌────────────────────────────▼────────────────────────────────┐
│                   EXECUTION ENGINE                          │
│  Write code → temp file                                    │
│  Spawn: node --max-old-space-size=128 <file>               │
│       OR python3 <file>                                    │
│  Kill after EXECUTION_TIMEOUT_MS (default: 5000ms)         │
│  Capture stdout / stderr                                   │
│  Delete temp file                                          │
└─────────────────────────────────────────────────────────────┘
```

### Data Flow

1. Client sends `POST /api/execute` with `{user_id, language, code}`
2. Controller generates `job_id` (UUID v4), adds job to BullMQ queue
3. Controller emits `job:status { status: "queued" }` via Socket.io
4. API responds `202 Accepted` with `{ job_id, status: "queued" }`
5. Client connects to Socket.io, emits `subscribe(job_id)` → joins room `job:{job_id}`
6. Worker dequeues job → emits `running` → spawns isolated child process
7. Child process executes code with 5s timeout → writes to stdout/stderr
8. Worker collects output → emits `completed` or `failed` with structured result
9. Job result stored in BullMQ (Redis) for polling fallback via `GET /api/execute/:jobId`

---

## 2. Execution Strategy

### How Code is Executed

Each job writes code to a unique temp file (`/tmp/exec_{uuid}.{ext}`), spawns a child process, and kills it after the timeout. The temp file is deleted regardless of outcome.

```
Worker process
  └── child_process.spawn("node", ["--max-old-space-size=128", "/tmp/exec_abc.js"])
        stdout / stderr piped back
        SIGKILL after 5000ms if not finished
```

### Multi-language Support

| Language   | Binary         | Config             |
|------------|----------------|--------------------|
| JavaScript | `process.execPath` (current Node) | memory cap via `--max-old-space-size` |
| Python     | `python3` (or `PYTHON_BIN` env)   | configurable path  |

Adding a new language = add `src/executors/{lang}.js` + one `case` in `src/executors/index.js`.

### Isolation Tradeoffs

| Method | Isolation | Latency | Cost | Chosen? |
|---|---|---|---|---|
| **Child process** (this impl) | Process boundary, separate memory space | ~50–200ms | Zero infra overhead | ✅ |
| Docker container | Full OS isolation, filesystem, network | 500ms–2s cold start | Container overhead per job | Ideal for production |


---

## 3. Scalability Approach

### Concurrency Model

BullMQ worker concurrency is set via `MAX_CONCURRENT_JOBS` (default: 10). Each concurrent slot maps to one active child process. Setting this to `N` allows `N` parallel code executions per worker instance.

### Horizontal Scaling

Workers are stateless and share the same Redis queue. To scale:

```
Redis (shared) ←── Worker instance 1 (10 concurrent)
               ←── Worker instance 2 (10 concurrent)
               ←── Worker instance N (10 concurrent)
```

Each worker instance can be a separate Node.js process, container, or EC2 instance. No coordination needed — BullMQ handles locking via Redis to prevent double-processing.

The API layer and Socket.io layer also scale horizontally using `socket.io-redis-adapter` (not included in this implementation, but plug-and-play).

### Traffic Spikes

BullMQ queues absorb spikes naturally. If 1,000 requests arrive simultaneously:
- All 1,000 jobs are queued instantly (API layer is non-blocking)
- Workers drain the queue at their concurrency rate
- Clients receive `queued` status immediately, then `running`/`completed` asynchronously
- No requests are dropped; backpressure is handled by the queue depth

---

## 4. Failure Handling

### Execution Failures

| Failure Type | Detection | Handling |
|---|---|---|
| Runtime error (syntax, exception) | Non-zero exit code | `status: "error"`, stderr returned |
| Timeout / infinite loop | `setTimeout` + `SIGKILL` | `status: "timeout"` |
| Binary not found (node/python3) | `child.on('error')` | `status: "error"` |
| Worker crash (uncaught exception) | BullMQ `worker.on('failed')` | Socket.io emits `failed` to client |

### Retry Strategy

Attempts is set to `1` — no retries for code execution. Code execution is deterministic: if it failed once retry again is waste

### Worker Crash Recovery

If the worker process crashes mid-job, BullMQ marks the job as `failed` automatically (via Redis lock expiry). On next worker startup, BullMQ recovers stalled jobs. Clients can use the polling endpoint `GET /api/execute/:jobId` to check state after reconnecting.

### Failure Isolation

Each job runs in its own child process with its own memory space. A crash or infinite loop in one job cannot affect other jobs or the parent worker process — it is killed and the worker continues processing the queue.

---

## 5. State & Persistence

### Execution State Tracking

State is tracked in Redis via BullMQ job lifecycle:

```
BullMQ job states:
  waiting    → job in queue, not yet picked up
  active     → worker processing it
  completed  → execution finished (success, error, or timeout)
  failed     → unhandled worker exception
```

Custom semantic states are mapped:
```
waiting/delayed → "queued"
active          → "running"
completed       → "completed"
failed          → "failed"
```

### Handling User Disconnections

- If a client disconnects mid-execution, the job continues running in the worker
- On reconnect, client re-subscribes to `job:{job_id}` room
- The `subscribe` handler checks if the job is already `completed`/`failed` and emits the current state immediately to the rejoining socket
- Fallback: `GET /api/execute/:jobId` returns current state and result at any time

### Storage

| Data | Where | TTL |
|---|---|---|
| Job definition + result | Redis (BullMQ) | `removeOnComplete: 100` (last 100) |
| Active socket rooms | Socket.io in-memory | Cleared on disconnect |
| Temp code files | OS temp dir | Deleted immediately post-execution |

No database writes needed for the execution flow.

---

## 6. Low-Bandwidth Optimization

### Response Strategy

- API returns only `job_id` on submit (202 bytes) — not the full result
- Socket.io payloads are minimal: `{ jobId, status, result }` — no redundant fields

### Streaming Logs (Extension)

For long-running scripts, stdout could be streamed progressively: each `child.stdout.on('data')` chunk emits a `job:output` Socket.io event instead of buffering.

### Minimizing Payload Size

- No stack traces sent to client (only the error message line)
- Status strings are short tokens (`queued`, `running`, `completed`, `failed`, `timeout`)
- JSON keys are short; no nested objects
- Socket.io binary protocol compresses payloads automatically

---

## 7. Operational Considerations

### Logging

Current: structured `console.log/error` with `[Worker]`, `[Socket]`, `[Error]` prefixes.

Production upgrade: replace with `pino` for JSON structured logs, enabling log aggregation (CloudWatch ).

### Monitoring Points

| Signal | What to watch |
|---|---|
| Job failure rate | BullMQ failed count — spike = executor or Redis issue |
| Execution time | Time from `active` to `completed` |
| Worker concurrency saturation | if Active jobs = MAX_CONCURRENT_JOBS constantly = scale up |


### Deployment

| Environment | Approach |
|---|---|
| Local dev | `npm run dev` + local Redis |
| Production | API layer on EC2 behind LB; worker layer as separate ECS service (scales independently); Redis Elasticache with persistence |

---

## 8. Tradeoffs

### Performance vs Cost

Child process execution has near-zero overhead (no container startup) but weaker isolation. Docker-based execution costs 500ms–2s cold start per job and requires Docker daemon management. For a learning platform where exercises are short and users expect fast feedback, child process isolation is the right default.

### Latency vs Isolation

Child processes share the host OS. A malicious script could theoretically exhaust CPU/memory of the host, affecting other processes. Docker solves this completely at the cost of higher latency and operational complexity. Production systems handling untrusted code should use Docker.

### Simplicity vs Scalability

The current architecture runs the API, Socket.io server, and worker in a single Node.js process. This is fine for moderate loads and easy to operate. For high scale:
- Split worker into a separate service (different deployment unit, independent scaling)
- Add `socket.io-redis-adapter` to fan out Socket.io events across multiple API server instances
- Add rate limiting per `user_id` on the `/execute` endpoint to prevent abuse

The internal module boundaries (queue service, socket service, executors) are already written such that this split is a deployment change, not a code rewrite.

### Retry vs No-retry

No retries on code execution — deliberate. Execution is deterministic (same code = same result), so retrying a timed-out infinite loop wastes a worker slot and delays other users. Retries are appropriate at the infrastructure level (Redis reconnect, worker restart).
