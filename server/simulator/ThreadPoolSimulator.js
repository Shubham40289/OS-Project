import { Worker } from "node:worker_threads";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Logger } from "./Logger.js";
import { TASK_STATUS, THREAD_STATES } from "./constants.js";
import { clamp, createTaskId, createWorkerId, now, percentile, randomBetween } from "./utils.js";
import { TaskQueue } from "./TaskQueue.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_CONFIG = {
  minThreads: 3,
  maxThreads: 12,
  scaleUpQueuePerThread: 3,
  scaleDownIdleMs: 6000,
  maxLogs: 500,
  metricsHistoryLimit: 90,
};

export class ThreadPoolSimulator {
  constructor(config = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.queue = new TaskQueue();
    this.logger = new Logger(this.config.maxLogs);
    this.tasks = new Map();
    this.threads = new Map();
    this.subscribers = new Set();
    this.history = [];
    this.acceptingTasks = true;
    this.shutdownRequested = false;
    this.startedAt = now();
    this.lastSnapshotAt = now();

    this.summary = {
      completed: 0,
      failed: 0,
      cancelled: 0,
      timedOut: 0,
      retries: 0,
      submitted: 0,
      performanceRuns: [],
      latencySamples: [],
    };

    for (let index = 0; index < this.config.minThreads; index += 1) {
      this.spawnWorker("bootstrap");
    }

    this.metricsTimer = setInterval(() => {
      this.collectHistory();
      this.autoScale();
      this.broadcast("snapshot");
    }, 1000);
  }

  spawnWorker(reason = "scale-up") {
    if (this.threads.size >= this.config.maxThreads) return null;

    const workerId = createWorkerId();
    const workerFile = path.join(__dirname, "worker.js");
    const worker = new Worker(workerFile, {
      workerData: { workerId },
    });

    const thread = {
      id: workerId,
      worker,
      state: THREAD_STATES.IDLE,
      currentTaskId: null,
      currentTaskName: null,
      progress: 0,
      assignedQueue: [],
      startedAt: now(),
      lastActiveAt: now(),
      lastStateChangeAt: now(),
      shuttingDown: false,
    };

    worker.on("message", (message) => this.handleWorkerMessage(thread.id, message));
    worker.on("exit", () => {
      const existing = this.threads.get(thread.id);
      if (existing) {
        existing.state = THREAD_STATES.TERMINATED;
        existing.progress = 0;
        this.log("info", `Thread ${thread.id} terminated`, { threadId: thread.id });
        this.threads.delete(thread.id);
        this.broadcast("thread-exit");
      }
    });
    worker.on("error", (error) => {
      this.log("error", `Thread ${thread.id} crashed`, { threadId: thread.id, error: error.message });
      const broken = this.threads.get(thread.id);
      if (broken?.currentTaskId) {
        this.retryOrFailTask(broken.currentTaskId, "Worker crashed");
      }
      this.threads.delete(thread.id);
      if (!this.shutdownRequested) {
        this.spawnWorker("replacement");
      }
    });

    this.threads.set(thread.id, thread);
    this.log("info", `Thread ${thread.id} spawned`, { threadId: thread.id, reason });
    return thread;
  }

  handleWorkerMessage(workerId, message) {
    const thread = this.threads.get(workerId);
    if (!thread) return;

    if (message.type === "ready") {
      thread.state = thread.assignedQueue.length ? THREAD_STATES.WAITING : THREAD_STATES.IDLE;
      thread.lastActiveAt = now();
      thread.lastStateChangeAt = now();
      this.dispatchLoop();
      return;
    }

    if (message.type === "taskStarted") {
      const task = this.tasks.get(message.taskId);
      if (!task) return;
      task.status = TASK_STATUS.RUNNING;
      task.startedAt = message.startedAt;
      task.threadId = workerId;
      thread.state = THREAD_STATES.RUNNING;
      thread.currentTaskId = task.id;
      thread.currentTaskName = task.name;
      thread.lastStateChangeAt = now();
      this.log("info", `Executing ${task.id} on ${workerId}`, { workerId, taskId: task.id });
      this.broadcast("task-started");
      return;
    }

    if (message.type === "progress") {
      thread.progress = message.progress;
      const task = this.tasks.get(message.taskId);
      if (task) {
        task.progress = message.progress;
      }
      this.broadcast("progress");
      return;
    }

    if (message.type === "taskCompleted") {
      this.completeTask(message.taskId, workerId, message.completedAt);
      return;
    }

    if (message.type === "taskFailed") {
      this.retryOrFailTask(message.taskId, message.error);
      return;
    }

    if (message.type === "taskTimedOut") {
      this.failTask(message.taskId, TASK_STATUS.TIMED_OUT, message.error);
      return;
    }

    if (message.type === "taskCancelled") {
      this.failTask(message.taskId, TASK_STATUS.CANCELLED, message.error);
      return;
    }
  }

  addTask(input) {
    if (!this.acceptingTasks) {
      throw new Error("The simulator is shutting down and is not accepting new tasks.");
    }

    const createdAt = now();
    const task = {
      id: createTaskId(),
      name: input.name ?? `Compute-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      executionTime: clamp(Number(input.executionTime) || 1200, 200, 15000),
      priority: ["high", "medium", "low"].includes(input.priority) ? input.priority : "medium",
      status: TASK_STATUS.QUEUED,
      createdAt,
      updatedAt: createdAt,
      startedAt: null,
      completedAt: null,
      progress: 0,
      threadId: null,
      maxRetries: clamp(Number(input.maxRetries) || 1, 0, 4),
      attempt: 0,
      timeoutMs: clamp(Number(input.timeoutMs) || 0, 0, 20000),
      failureRate: clamp(Number(input.failureRate) || 0.08, 0, 0.8),
      batchId: input.batchId ?? null,
      cancelledByUser: false,
    };

    this.tasks.set(task.id, task);
    this.queue.enqueue(task);
    this.summary.submitted += 1;
    this.log("info", `Queued ${task.id}`, { taskId: task.id, priority: task.priority, executionTime: task.executionTime });
    this.autoScale();
    this.dispatchLoop();
    return task;
  }

  seedPerformanceTest(count = 500) {
    const batchId = `batch-${Date.now()}`;
    const normalizedCount = clamp(Number(count) || 500, 100, 1000);
    const submittedAt = now();

    for (let index = 0; index < normalizedCount; index += 1) {
      const priority = index % 7 === 0 ? "high" : index % 3 === 0 ? "medium" : "low";
      this.addTask({
        name: `Perf-${index + 1}`,
        priority,
        executionTime: randomBetween(350, 6000),
        timeoutMs: 7000,
        maxRetries: priority === "high" ? 2 : 1,
        failureRate: priority === "high" ? 0.03 : 0.07,
        batchId,
      });
    }

    this.summary.performanceRuns.unshift({
      id: batchId,
      submittedAt: new Date(submittedAt).toISOString(),
      count: normalizedCount,
      baselineSequentialMs: Math.round(normalizedCount * 1800),
    });
    this.summary.performanceRuns = this.summary.performanceRuns.slice(0, 10);
    this.broadcast("performance-seeded");

    return {
      batchId,
      count: normalizedCount,
    };
  }

  dispatchLoop() {
    this.fillReservations();

    const idleThreads = [...this.threads.values()]
      .filter((thread) => !thread.shuttingDown)
      .sort((a, b) => a.assignedQueue.length - b.assignedQueue.length);

    for (const thread of idleThreads) {
      if (thread.currentTaskId || thread.state === THREAD_STATES.RUNNING) continue;

      const task = this.pickTaskForThread(thread.id);
      if (!task) {
        thread.state = THREAD_STATES.IDLE;
        thread.progress = 0;
        continue;
      }

      this.assignTask(thread, task);
    }
  }

  pickTaskForThread(workerId) {
    const ownReservation = this.threads.get(workerId)?.assignedQueue.shift();
    if (ownReservation) return ownReservation;

    return this.stealTask(workerId);
  }

  fillReservations() {
    const reservationCap = 2;
    const threads = [...this.threads.values()]
      .filter((thread) => !thread.shuttingDown)
      .sort(
        (a, b) =>
          (Number(Boolean(a.currentTaskId)) + a.assignedQueue.length) -
          (Number(Boolean(b.currentTaskId)) + b.assignedQueue.length),
      );

    let assigned = true;
    while (assigned) {
      assigned = false;

      for (const thread of threads) {
        if (thread.assignedQueue.length >= reservationCap) continue;
        if (Number(Boolean(thread.currentTaskId)) + thread.assignedQueue.length >= reservationCap) continue;

        const task = this.queue.dequeue();
        if (!task) return;

        task.status = TASK_STATUS.ASSIGNED;
        task.updatedAt = now();
        task.threadId = thread.id;
        thread.assignedQueue.push(task);
        assigned = true;
      }
    }
  }

  stealTask(workerId) {
    const donors = [...this.threads.values()]
      .filter((thread) => thread.id !== workerId && thread.assignedQueue.length > 1)
      .sort((a, b) => b.assignedQueue.length - a.assignedQueue.length);

    const donor = donors[0];
    if (!donor) return null;

    const stolenTask = donor.assignedQueue.pop() ?? null;
    if (stolenTask) {
      this.log("info", `Work stealing moved ${stolenTask.id} from ${donor.id} to ${workerId}`, {
        taskId: stolenTask.id,
        from: donor.id,
        to: workerId,
      });
    }

    return stolenTask;
  }

  assignTask(thread, task) {
    task.attempt += 1;
    thread.currentTaskId = task.id;
    thread.currentTaskName = task.name;
    thread.state = THREAD_STATES.WAITING;
    thread.progress = 0;
    thread.lastActiveAt = now();

    thread.worker.postMessage({
      type: "runTask",
      task,
    });
  }

  completeTask(taskId, workerId, completedAt) {
    const task = this.tasks.get(taskId);
    const thread = this.threads.get(workerId);
    if (!task || !thread) return;

    task.status = TASK_STATUS.COMPLETED;
    task.completedAt = completedAt;
    task.updatedAt = completedAt;
    task.progress = 100;
    this.summary.completed += 1;
    this.summary.latencySamples.push((completedAt || now()) - task.createdAt);
    this.summary.latencySamples = this.summary.latencySamples.slice(-500);
    this.log("info", `Completed ${task.id}`, { taskId: task.id, workerId });

    thread.currentTaskId = null;
    thread.currentTaskName = null;
    thread.progress = 0;
    thread.lastActiveAt = now();
    this.dispatchLoop();
  }

  retryOrFailTask(taskId, errorMessage) {
    const task = this.tasks.get(taskId);
    if (!task) return;

    const thread = task.threadId ? this.threads.get(task.threadId) : null;
    if (thread) {
      thread.currentTaskId = null;
      thread.currentTaskName = null;
      thread.progress = 0;
    }

    if (task.attempt <= task.maxRetries) {
      task.status = TASK_STATUS.RETRYING;
      task.updatedAt = now();
      task.progress = 0;
      task.threadId = null;
      this.summary.retries += 1;
      this.queue.enqueue(task);
      this.log("warn", `Retrying ${task.id}`, { taskId: task.id, attempt: task.attempt, error: errorMessage });
      this.dispatchLoop();
      return;
    }

    this.failTask(taskId, TASK_STATUS.FAILED, errorMessage);
  }

  failTask(taskId, status, errorMessage) {
    const task = this.tasks.get(taskId);
    if (!task) return;

    const thread = task.threadId ? this.threads.get(task.threadId) : null;
    if (thread) {
      thread.currentTaskId = null;
      thread.currentTaskName = null;
      thread.progress = 0;
      thread.lastActiveAt = now();
    }

    task.status = status;
    task.error = errorMessage;
    task.completedAt = now();
    task.updatedAt = now();
    task.progress = status === TASK_STATUS.CANCELLED ? task.progress : 100;

    if (status === TASK_STATUS.FAILED) this.summary.failed += 1;
    if (status === TASK_STATUS.CANCELLED) this.summary.cancelled += 1;
    if (status === TASK_STATUS.TIMED_OUT) this.summary.timedOut += 1;

    this.log(
      status === TASK_STATUS.CANCELLED ? "warn" : "error",
      `${status.replaceAll("_", " ")} ${task.id}`,
      { taskId: task.id, error: errorMessage },
    );
    this.dispatchLoop();
  }

  cancelTask(taskId) {
    const queued = this.queue.remove(taskId);
    if (queued) {
      queued.status = TASK_STATUS.CANCELLED;
      queued.cancelledByUser = true;
      queued.completedAt = now();
      queued.updatedAt = now();
      this.summary.cancelled += 1;
      this.log("warn", `Cancelled queued task ${taskId}`, { taskId });
      return queued;
    }

    for (const thread of this.threads.values()) {
      const assignedIndex = thread.assignedQueue.findIndex((task) => task.id === taskId);
      if (assignedIndex >= 0) {
        const [task] = thread.assignedQueue.splice(assignedIndex, 1);
        task.status = TASK_STATUS.CANCELLED;
        task.cancelledByUser = true;
        task.completedAt = now();
        task.updatedAt = now();
        this.summary.cancelled += 1;
        this.log("warn", `Cancelled reserved task ${taskId}`, { taskId, threadId: thread.id });
        return task;
      }

      if (thread.currentTaskId === taskId) {
        thread.worker.postMessage({ type: "cancelTask", taskId });
        return this.tasks.get(taskId) ?? null;
      }
    }

    return null;
  }

  autoScale() {
    if (this.shutdownRequested) return;

    const queueSize = this.queue.size();
    const activeThreads = [...this.threads.values()].filter((thread) => thread.currentTaskId).length;
    const idleThreads = [...this.threads.values()].filter((thread) => !thread.currentTaskId && !thread.shuttingDown).length;

    if (queueSize > this.threads.size * this.config.scaleUpQueuePerThread && this.threads.size < this.config.maxThreads) {
      const target = Math.min(
        this.config.maxThreads,
        this.threads.size + Math.ceil(queueSize / this.config.scaleUpQueuePerThread) - activeThreads,
      );

      while (this.threads.size < target) {
        this.spawnWorker("queue-pressure");
      }
    }

    if (idleThreads <= 1) return;

    const scaleDownCandidates = [...this.threads.values()].filter((thread) => {
      const idleFor = now() - thread.lastActiveAt;
      return (
        !thread.currentTaskId &&
        !thread.shuttingDown &&
        this.threads.size > this.config.minThreads &&
        idleFor >= this.config.scaleDownIdleMs
      );
    });

    if (scaleDownCandidates.length) {
      const candidate = scaleDownCandidates[0];
      candidate.shuttingDown = true;
      candidate.state = THREAD_STATES.TERMINATED;
      candidate.worker.postMessage({ type: "shutdown" });
      this.log("info", `Scaling down ${candidate.id}`, { threadId: candidate.id });
    }
  }

  collectHistory() {
    const totalThreads = this.threads.size;
    const activeThreads = [...this.threads.values()].filter((thread) => thread.state === THREAD_STATES.RUNNING).length;
    const queueSize = this.queue.size();
    const utilization = totalThreads ? Math.round((activeThreads / totalThreads) * 100) : 0;
    const completedNow = this.summary.completed;
    const deltaSeconds = Math.max(1, Math.round((now() - this.lastSnapshotAt) / 1000));
    const previousCompleted = this.history[0]?.completed ?? 0;
    const throughput = Math.max(0, Math.round((completedNow - previousCompleted) / deltaSeconds));

    this.lastSnapshotAt = now();
    this.history.unshift({
      timestamp: new Date().toLocaleTimeString("en-US", { hour12: false }),
      throughput,
      utilization,
      queueSize,
      completed: completedNow,
    });
    this.history = this.history.slice(0, this.config.metricsHistoryLimit);
  }

  gracefulShutdown() {
    this.acceptingTasks = false;
    this.shutdownRequested = true;
    this.log("warn", "Graceful shutdown initiated", {});

    if (!this.queue.size() && ![...this.threads.values()].some((thread) => thread.currentTaskId)) {
      this.terminateAllWorkers();
      return { shuttingDown: true, drained: true };
    }

    const watcher = setInterval(() => {
      const running = [...this.threads.values()].some((thread) => thread.currentTaskId);
      if (!running && this.queue.size() === 0) {
        clearInterval(watcher);
        this.terminateAllWorkers();
      }
    }, 200);

    return { shuttingDown: true, drained: false };
  }

  terminateAllWorkers() {
    clearInterval(this.metricsTimer);
    for (const thread of this.threads.values()) {
      thread.shuttingDown = true;
      thread.worker.postMessage({ type: "shutdown" });
    }
  }

  resetSimulation() {
    clearInterval(this.metricsTimer);
    for (const thread of this.threads.values()) {
      thread.worker.terminate();
    }
  }

  state() {
    const threads = [...this.threads.values()].map((thread) => ({
      id: thread.id,
      state: thread.state,
      currentTaskId: thread.currentTaskId,
      currentTaskName: thread.currentTaskName,
      progress: thread.progress,
      reservedTasks: thread.assignedQueue.length,
      startedAt: new Date(thread.startedAt).toISOString(),
      idleForMs: now() - thread.lastActiveAt,
    }));

    const tasks = [...this.tasks.values()]
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 250)
      .map((task) => ({
        ...task,
        createdAt: new Date(task.createdAt).toISOString(),
        startedAt: task.startedAt ? new Date(task.startedAt).toISOString() : null,
        completedAt: task.completedAt ? new Date(task.completedAt).toISOString() : null,
      }));

    const totalThreads = threads.length;
    const activeThreads = threads.filter((thread) => thread.state === THREAD_STATES.RUNNING).length;
    const idleThreads = threads.filter((thread) => thread.state === THREAD_STATES.IDLE).length;
    const waitingThreads = threads.filter((thread) => thread.state === THREAD_STATES.WAITING).length;
    const queueBreakdown = this.queue.snapshot();
    const latencyP95 = percentile(this.summary.latencySamples, 0.95);

    return {
      meta: {
        acceptingTasks: this.acceptingTasks,
        shutdownRequested: this.shutdownRequested,
        uptimeMs: now() - this.startedAt,
      },
      overview: {
        totalThreads,
        activeThreads,
        idleThreads,
        waitingThreads,
        queueSize: this.queue.size(),
        queueBreakdown,
        completedTasks: this.summary.completed,
        failedTasks: this.summary.failed,
        cancelledTasks: this.summary.cancelled,
        timedOutTasks: this.summary.timedOut,
        submittedTasks: this.summary.submitted,
        retries: this.summary.retries,
        threadUtilization: totalThreads ? Math.round((activeThreads / totalThreads) * 100) : 0,
        latencyP95,
      },
      threads,
      tasks,
      logs: this.logger.list(),
      history: [...this.history].reverse(),
      performanceRuns: this.summary.performanceRuns.map((run) => {
        const runTasks = [...this.tasks.values()].filter((task) => task.batchId === run.id);
        const finished = runTasks.filter((task) =>
          [TASK_STATUS.COMPLETED, TASK_STATUS.FAILED, TASK_STATUS.CANCELLED, TASK_STATUS.TIMED_OUT].includes(task.status),
        );
        const actualMs =
          finished.length === runTasks.length && finished.length
            ? Math.max(...finished.map((task) => task.completedAt || 0)) -
              Math.min(...runTasks.map((task) => task.createdAt))
            : null;

        return {
          ...run,
          actualConcurrentMs: actualMs,
          speedup:
            actualMs && actualMs > 0
              ? Number((run.baselineSequentialMs / actualMs).toFixed(2))
              : null,
          finished: finished.length,
        };
      }),
    };
  }

  log(level, message, meta = {}) {
    this.logger.push(level, message, meta);
    this.broadcast("log");
  }

  subscribe(res) {
    this.subscribers.add(res);
    return () => this.subscribers.delete(res);
  }

  broadcast(event) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(this.state())}\n\n`;
    for (const subscriber of this.subscribers) {
      subscriber.write(payload);
    }
  }
}
