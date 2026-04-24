/**
 * Thread Pool Management System Simulator
 * =========================================
 * Simulates: Thread Pool, Priority Task Queue, Work Stealing, Dynamic Scaling,
 * Task Cancellation, Timeouts, Graceful Shutdown, Real-time Monitoring,
 * Manual Thread Control (Add / Remove buttons)
 */

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, AreaChart, Area, CartesianGrid } from "recharts";

const THREAD_STATE  = { IDLE: "IDLE", RUNNING: "RUNNING", WAITING: "WAITING", TERMINATED: "TERMINATED" };
const TASK_STATUS   = { PENDING: "PENDING", RUNNING: "RUNNING", COMPLETED: "COMPLETED", FAILED: "FAILED", CANCELLED: "CANCELLED", TIMEOUT: "TIMEOUT" };
const PRIORITY      = { HIGH: 3, MEDIUM: 2, LOW: 1 };
const PRIORITY_LABEL = { 3: "HIGH", 2: "MEDIUM", 1: "LOW" };
const PRIORITY_COLOR = { 3: "#ff4d6d", 2: "#f4a261", 1: "#4cc9f0" };

const CONFIG = {
  MIN_THREADS: 2,
  MAX_THREADS: 16,
  SCALE_UP_THRESHOLD: 3,
  SCALE_DOWN_DELAY: 4000,
  TASK_TIMEOUT: 15000,
  STARVATION_PROMOTE_MS: 8000,
  TICK_MS: 250,
  MAX_LOGS: 300,
};

// ── Priority Queue (Binary Max-Heap) ──────────────────────────────────────────
class PriorityQueue {
  constructor() { this._heap = []; }
  get size() { return this._heap.length; }

  enqueue(task) { this._heap.push(task); this._bubbleUp(this._heap.length - 1); }

  dequeue() {
    if (!this._heap.length) return null;
    const top = this._heap[0];
    const last = this._heap.pop();
    if (this._heap.length) { this._heap[0] = last; this._sinkDown(0); }
    return top;
  }

  peek() { return this._heap[0] || null; }

  remove(taskId) {
    const idx = this._heap.findIndex(t => t.id === taskId);
    if (idx === -1) return false;
    const last = this._heap.pop();
    if (idx < this._heap.length) { this._heap[idx] = last; this._bubbleUp(idx); this._sinkDown(idx); }
    return true;
  }

  promoteAging(now) {
    this._heap.forEach(task => {
      const age = now - task.enqueuedAt;
      task._effectivePriority = task.priority + Math.floor(age / CONFIG.STARVATION_PROMOTE_MS);
    });
    for (let i = Math.floor(this._heap.length / 2) - 1; i >= 0; i--) this._sinkDown(i);
  }

  _score(task) { return -(task._effectivePriority ?? task.priority); }

  _bubbleUp(i) {
    while (i > 0) {
      const p = Math.floor((i - 1) / 2);
      if (this._score(this._heap[p]) <= this._score(this._heap[i])) break;
      [this._heap[p], this._heap[i]] = [this._heap[i], this._heap[p]];
      i = p;
    }
  }

  _sinkDown(i) {
    const n = this._heap.length;
    while (true) {
      let best = i, l = 2*i+1, r = 2*i+2;
      if (l < n && this._score(this._heap[l]) < this._score(this._heap[best])) best = l;
      if (r < n && this._score(this._heap[r]) < this._score(this._heap[best])) best = r;
      if (best === i) break;
      [this._heap[i], this._heap[best]] = [this._heap[best], this._heap[i]];
      i = best;
    }
  }

  snapshot() { return [...this._heap]; }
}

// ── Thread Pool Engine ─────────────────────────────────────────────────────────
class ThreadPoolEngine {
  constructor(onStateChange) {
    this._queue          = new PriorityQueue();
    this._threads        = new Map();
    this._tasks          = new Map();
    this._logs           = [];
    this._metrics        = [];
    this._onStateChange  = onStateChange;
    this._nextTaskId     = 1;
    this._nextThreadId   = 1;
    this._shutdown       = false;
    this._tickInterval   = null;
    this._completedCount = 0;
    this._failedCount    = 0;
    this._throughputWindow = [];

    for (let i = 0; i < CONFIG.MIN_THREADS; i++) this._spawnThread();
    this._startTick();
  }

  // ── Public API ───────────────────────────────────────────────────────────────

  submitTask({ priority = PRIORITY.MEDIUM, executionTime = 2000, label = "" } = {}) {
    if (this._shutdown) { this._log("WARN", "System", "Rejected task — shutdown in progress"); return null; }
    const id = `T-${String(this._nextTaskId++).padStart(4,"0")}`;
    const task = {
      id, priority, executionTime, label: label || `Task ${id}`,
      status: TASK_STATUS.PENDING,
      enqueuedAt: Date.now(), startedAt: null, completedAt: null,
      assignedThread: null, retries: 0, maxRetries: 1,
      _effectivePriority: priority, progress: 0,
    };
    this._tasks.set(id, task);
    this._queue.enqueue(task);
    this._log("INFO", "Queue", `Enqueued ${id} [${PRIORITY_LABEL[priority]}] ~${(executionTime/1000).toFixed(1)}s`);
    return id;
  }

  cancelTask(taskId) {
    const task = this._tasks.get(taskId);
    if (!task) return false;
    if (task.status === TASK_STATUS.PENDING) {
      this._queue.remove(taskId);
      task.status = TASK_STATUS.CANCELLED;
      this._log("WARN", "Scheduler", `Cancelled pending ${taskId}`);
      return true;
    }
    if (task.status === TASK_STATUS.RUNNING) {
      const thread = this._threads.get(task.assignedThread);
      if (thread) thread._cancelCurrentTask = true;
      this._log("WARN", "Scheduler", `Cancel signal sent to ${task.assignedThread} for ${taskId}`);
      return true;
    }
    return false;
  }

  // ── MANUAL THREAD CONTROL (NEW) ──────────────────────────────────────────────

  manualSpawnThread() {
    if (this._threads.size >= CONFIG.MAX_THREADS) {
      this._log("WARN", "Pool", `Cannot add thread — already at MAX (${CONFIG.MAX_THREADS})`);
      return false;
    }
    this._spawnThread();
    this._log("INFO", "Pool", `Thread manually added by operator (pool: ${this._threads.size})`);
    return true;
  }

  manualTerminateThread() {
    if (this._threads.size <= CONFIG.MIN_THREADS) {
      this._log("WARN", "Pool", `Cannot remove thread — already at MIN (${CONFIG.MIN_THREADS})`);
      return false;
    }
    const idleThread = [...this._threads.values()].find(t => t.state === THREAD_STATE.IDLE);
    if (!idleThread) {
      this._log("WARN", "Pool", `Cannot remove thread — all threads are RUNNING`);
      return false;
    }
    this._terminateThread(idleThread.id);
    this._log("INFO", "Pool", `Thread manually removed by operator (pool: ${this._threads.size})`);
    return true;
  }

  // ─────────────────────────────────────────────────────────────────────────────

  gracefulShutdown() {
    this._shutdown = true;
    this._log("WARN", "System", "Graceful shutdown initiated — draining queue...");
    const pending = this._queue.snapshot();
    pending.forEach(t => { t.status = TASK_STATUS.CANCELLED; });
    while (this._queue.size) this._queue.dequeue();
  }

  resumeSystem() {
    this._shutdown = false;
    this._log("INFO", "System", "System resumed — accepting new tasks");
  }

  bulkSubmit(count, options = {}) {
    for (let i = 0; i < count; i++) {
      const priority = options.priority ?? ([PRIORITY.HIGH, PRIORITY.MEDIUM, PRIORITY.LOW][Math.floor(Math.random() * 3)]);
      const execTime = options.executionTime ?? (500 + Math.random() * 4500);
      this.submitTask({ priority, executionTime: execTime });
    }
    this._log("INFO", "System", `Bulk submitted ${count} tasks`);
  }

  getSnapshot() {
    return {
      threads: [...this._threads.values()].map(t => ({...t})),
      queue:   this._queue.snapshot(),
      tasks:   [...this._tasks.values()],
      logs:    [...this._logs],
      metrics: [...this._metrics],
      stats: {
        totalThreads:  this._threads.size,
        activeThreads: [...this._threads.values()].filter(t => t.state === THREAD_STATE.RUNNING).length,
        idleThreads:   [...this._threads.values()].filter(t => t.state === THREAD_STATE.IDLE).length,
        queueSize:     this._queue.size,
        completed:     this._completedCount,
        failed:        this._failedCount,
        throughput:    this._calcThroughput(),
        shutdown:      this._shutdown,
      }
    };
  }

  destroy() { clearInterval(this._tickInterval); }

  // ── Internal Engine ──────────────────────────────────────────────────────────

  _startTick() {
    this._tickInterval = setInterval(() => this._tick(), CONFIG.TICK_MS);
  }

  _tick() {
    const now = Date.now();
    this._queue.promoteAging(now);

    this._threads.forEach(thread => {
      if (thread.state === THREAD_STATE.RUNNING && thread.currentTask) {
        const task = this._tasks.get(thread.currentTask);
        if (task && task.startedAt && (now - task.startedAt) > CONFIG.TASK_TIMEOUT) {
          thread._timeoutCurrentTask = true;
        }
        if (task && task.startedAt) {
          task.progress = Math.min(100, ((now - task.startedAt) / task.executionTime) * 100);
        }
      }
    });

    this._scheduleWork(now);
    this._autoscale(now);
    this._recordMetrics(now);
    this._onStateChange(this.getSnapshot());
  }

  _scheduleWork(now) {
    const idleThreads = [...this._threads.values()]
      .filter(t => t.state === THREAD_STATE.IDLE)
      .sort((a, b) => (a._tasksCompleted || 0) - (b._tasksCompleted || 0));

    for (const thread of idleThreads) {
      if (!this._queue.size) break;
      const task = this._queue.dequeue();
      if (!task || task.status === TASK_STATUS.CANCELLED) continue;
      this._assignTask(thread, task, now);
    }
  }

  _assignTask(thread, task, now) {
    task.status         = TASK_STATUS.RUNNING;
    task.startedAt      = now;
    task.assignedThread = thread.id;
    task.progress       = 0;
    thread.state              = THREAD_STATE.RUNNING;
    thread.currentTask        = task.id;
    thread.taskStartedAt      = now;
    thread._cancelCurrentTask  = false;
    thread._timeoutCurrentTask = false;

    this._log("INFO", thread.id, `Started ${task.id} [${PRIORITY_LABEL[task.priority]}] ~${(task.executionTime/1000).toFixed(1)}s`);

    const jitter = (Math.random() - 0.5) * task.executionTime * 0.1;
    const actualDuration = Math.max(300, task.executionTime + jitter);

    const checkInterval = setInterval(() => {
      if (thread._cancelCurrentTask) {
        clearInterval(checkInterval);
        task.status = TASK_STATUS.CANCELLED;
        task.completedAt = Date.now();
        task.progress = 0;
        this._releaseThread(thread);
        this._log("WARN", thread.id, `Cancelled ${task.id} mid-execution`);
        return;
      }
      if (thread._timeoutCurrentTask) {
        clearInterval(checkInterval);
        if (task.retries < task.maxRetries) {
          task.retries++;
          task.status = TASK_STATUS.PENDING;
          task.startedAt = null;
          task.assignedThread = null;
          task.progress = 0;
          task._effectivePriority = task.priority + 1;
          this._queue.enqueue(task);
          this._log("WARN", thread.id, `Timeout ${task.id} — retry ${task.retries}/${task.maxRetries}`);
        } else {
          task.status = TASK_STATUS.TIMEOUT;
          task.completedAt = Date.now();
          this._failedCount++;
          this._log("ERROR", thread.id, `Timeout ${task.id} — max retries exceeded`);
        }
        this._releaseThread(thread);
        return;
      }
    }, 100);

    setTimeout(() => {
      clearInterval(checkInterval);
      if (task.status === TASK_STATUS.RUNNING) {
        if (Math.random() < 0.05 && task.retries === 0) {
          task.retries++;
          task.status = TASK_STATUS.PENDING;
          task.startedAt = null;
          task.assignedThread = null;
          task.progress = 0;
          this._queue.enqueue(task);
          this._log("ERROR", thread.id, `Failed ${task.id} — retrying`);
        } else {
          task.status      = TASK_STATUS.COMPLETED;
          task.completedAt = Date.now();
          task.progress    = 100;
          this._completedCount++;
          this._throughputWindow.push(Date.now());
          thread._tasksCompleted = (thread._tasksCompleted || 0) + 1;
          const waitMs = task.startedAt - task.enqueuedAt;
          this._log("INFO", thread.id, `Completed ${task.id} (waited ${waitMs}ms)`);
        }
        this._releaseThread(thread);
      }
    }, actualDuration);
  }

  _releaseThread(thread) {
    thread.state        = THREAD_STATE.IDLE;
    thread.currentTask  = null;
    thread.taskStartedAt = null;
    thread._idleSince   = Date.now();
  }

  _spawnThread() {
    const id = `W-${String(this._nextThreadId++).padStart(2,"0")}`;
    const thread = {
      id, state: THREAD_STATE.IDLE, currentTask: null,
      spawnedAt: Date.now(), _idleSince: Date.now(),
      _tasksCompleted: 0,
      _cancelCurrentTask: false,
      _timeoutCurrentTask: false,
    };
    this._threads.set(id, thread);
    this._log("INFO", "Pool", `Spawned thread ${id} (pool: ${this._threads.size})`);
    return thread;
  }

  _terminateThread(threadId) {
    const thread = this._threads.get(threadId);
    if (!thread || thread.state === THREAD_STATE.RUNNING) return false;
    thread.state = THREAD_STATE.TERMINATED;
    this._threads.delete(threadId);
    this._log("INFO", "Pool", `Terminated thread ${threadId} (pool: ${this._threads.size})`);
    return true;
  }

  _autoscale(now) {
    const total  = this._threads.size;
    const running = [...this._threads.values()].filter(t => t.state === THREAD_STATE.RUNNING).length;
    const idle   = total - running;
    const qSize  = this._queue.size;

    if (qSize >= CONFIG.SCALE_UP_THRESHOLD && total < CONFIG.MAX_THREADS && !this._shutdown) {
      const needed = Math.min(Math.ceil(qSize / 2), CONFIG.MAX_THREADS - total, 3);
      for (let i = 0; i < needed; i++) this._spawnThread();
    }

    if (idle > 1 && total > CONFIG.MIN_THREADS) {
      const oldIdle = [...this._threads.values()]
        .filter(t => t.state === THREAD_STATE.IDLE && t._idleSince && (now - t._idleSince) > CONFIG.SCALE_DOWN_DELAY)
        .sort((a, b) => a._idleSince - b._idleSince);
      const toRemove = Math.min(oldIdle.length, total - CONFIG.MIN_THREADS, 1);
      for (let i = 0; i < toRemove; i++) this._terminateThread(oldIdle[i].id);
    }
  }

  _recordMetrics(now) {
    const s = this.getSnapshot().stats;
    this._metrics.push({
      time: new Date(now).toLocaleTimeString("en", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      ts: now,
      threads: s.totalThreads, active: s.activeThreads, idle: s.idleThreads,
      queue: s.queueSize, completed: s.completed, failed: s.failed,
      throughput: s.throughput,
      utilization: s.totalThreads ? Math.round((s.activeThreads / s.totalThreads) * 100) : 0,
    });
    if (this._metrics.length > 120) this._metrics.shift();
  }

  _calcThroughput() {
    const now = Date.now();
    this._throughputWindow = this._throughputWindow.filter(t => now - t < 5000);
    return parseFloat((this._throughputWindow.length / 5).toFixed(2));
  }

  _log(level, source, message) {
    this._logs.unshift({
      id: Date.now() + Math.random(), level, source, message,
      time: new Date().toLocaleTimeString("en", { hour12: false }), ts: Date.now(),
    });
    if (this._logs.length > CONFIG.MAX_LOGS) this._logs.pop();
  }
}

// ── Hook ──────────────────────────────────────────────────────────────────────
function useEngine() {
  const [state, setState] = useState(null);
  const engineRef = useRef(null);
  useEffect(() => {
    const engine = new ThreadPoolEngine(snap => setState(snap));
    engineRef.current = engine;

    // Seed with demo tasks so the Tasks tab is populated on first visit
    const seedTasks = [
      { priority: PRIORITY.HIGH,   executionTime: 1200, label: "Auth Service Init"      },
      { priority: PRIORITY.HIGH,   executionTime: 2500, label: "DB Connection Pool"     },
      { priority: PRIORITY.HIGH,   executionTime: 800,  label: "Cache Warm-up"          },
      { priority: PRIORITY.MEDIUM, executionTime: 3000, label: "Report Generator"       },
      { priority: PRIORITY.MEDIUM, executionTime: 1800, label: "Email Notification"     },
      { priority: PRIORITY.MEDIUM, executionTime: 2200, label: "Data Sync Job"          },
      { priority: PRIORITY.MEDIUM, executionTime: 4000, label: "ETL Pipeline"           },
      { priority: PRIORITY.LOW,    executionTime: 5000, label: "Log Archiver"           },
      { priority: PRIORITY.LOW,    executionTime: 3500, label: "Analytics Aggregation"  },
      { priority: PRIORITY.LOW,    executionTime: 1500, label: "Thumbnail Resize"       },
      { priority: PRIORITY.LOW,    executionTime: 2800, label: "Cleanup Worker"         },
      { priority: PRIORITY.MEDIUM, executionTime: 900,  label: "Health Check"          },
    ];
    seedTasks.forEach(t => engine.submitTask(t));

    return () => engine.destroy();
  }, []);
  return [state, engineRef];
}

// ── Sub-Components ────────────────────────────────────────────────────────────
function StatCard({ label, value, sub, color = "#4cc9f0", icon }) {
  return (
    <div style={{
      background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)",
      borderLeft: `3px solid ${color}`, borderRadius: 8, padding: "14px 18px",
      display: "flex", flexDirection: "column", gap: 4, minWidth: 120,
    }}>
      <span style={{ fontSize: 11, color: "#666", letterSpacing: 1, textTransform: "uppercase", fontFamily: "monospace" }}>{icon} {label}</span>
      <span style={{ fontSize: 28, fontWeight: 700, color, fontFamily: "monospace", lineHeight: 1 }}>{value}</span>
      {sub && <span style={{ fontSize: 11, color: "#555" }}>{sub}</span>}
    </div>
  );
}

function ThreadCard({ thread, task }) {
  const stateColor = { IDLE: "#4cc9f0", RUNNING: "#2ecc71", WAITING: "#f4a261", TERMINATED: "#555" }[thread.state] || "#888";
  return (
    <div style={{
      background: "rgba(255,255,255,0.03)", border: `1px solid ${stateColor}33`,
      borderRadius: 8, padding: "10px 14px", display: "flex", flexDirection: "column", gap: 6,
      position: "relative", overflow: "hidden", transition: "border-color 0.3s",
    }}>
      {thread.state === THREAD_STATE.RUNNING && (
        <div style={{
          position: "absolute", top: 0, left: 0, right: 0, height: 2,
          background: `linear-gradient(90deg, transparent, ${stateColor}, transparent)`,
          animation: "scan 2s linear infinite",
        }} />
      )}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ fontFamily: "monospace", fontWeight: 700, color: stateColor, fontSize: 13 }}>{thread.id}</span>
        <span style={{ fontSize: 10, padding: "2px 6px", borderRadius: 4, background: `${stateColor}22`, color: stateColor, fontFamily: "monospace", letterSpacing: 1 }}>{thread.state}</span>
      </div>
      {task ? (
        <>
          <div style={{ fontSize: 11, color: "#aaa", fontFamily: "monospace" }}>
            {task.id} <span style={{ color: PRIORITY_COLOR[task.priority] }}>[{PRIORITY_LABEL[task.priority]}]</span>
          </div>
          <div style={{ height: 4, background: "#1a1a2e", borderRadius: 2, overflow: "hidden" }}>
            <div style={{ height: "100%", width: `${task.progress || 0}%`, background: `linear-gradient(90deg, ${stateColor}88, ${stateColor})`, transition: "width 0.3s", borderRadius: 2 }} />
          </div>
          <div style={{ fontSize: 10, color: "#555", fontFamily: "monospace" }}>{Math.round(task.progress || 0)}% complete</div>
        </>
      ) : (
        <div style={{ fontSize: 11, color: "#444", fontFamily: "monospace" }}>— awaiting task —</div>
      )}
    </div>
  );
}

const LOG_COLORS = { INFO: "#4cc9f0", WARN: "#f4a261", ERROR: "#ff4d6d" };
function LogEntry({ log }) {
  return (
    <div style={{ display: "flex", gap: 8, padding: "3px 0", borderBottom: "1px solid rgba(255,255,255,0.03)", fontFamily: "monospace", fontSize: 11 }}>
      <span style={{ color: "#444", minWidth: 60 }}>{log.time}</span>
      <span style={{ minWidth: 40, color: LOG_COLORS[log.level] || "#888", fontWeight: 700 }}>{log.level}</span>
      <span style={{ color: "#4cc9f0", minWidth: 60 }}>{log.source}</span>
      <span style={{ color: "#888" }}>{log.message}</span>
    </div>
  );
}

function TaskRow({ task, onCancel }) {
  const statusColor = { PENDING: "#f4a261", RUNNING: "#2ecc71", COMPLETED: "#4cc9f0", FAILED: "#ff4d6d", CANCELLED: "#555", TIMEOUT: "#ff4d6d" }[task.status] || "#888";
  const waitTime = task.startedAt ? task.startedAt - task.enqueuedAt : Date.now() - task.enqueuedAt;
  return (
    <div style={{
      display: "grid", gridTemplateColumns: "80px 1fr 80px 80px 80px 80px 70px",
      gap: 8, alignItems: "center", padding: "6px 8px",
      background: task.status === TASK_STATUS.RUNNING ? "rgba(46,204,113,0.05)" : "rgba(255,255,255,0.01)",
      borderRadius: 4, borderLeft: `2px solid ${statusColor}44`, fontFamily: "monospace", fontSize: 11,
    }}>
      <span style={{ color: "#888" }}>{task.id}</span>
      <span style={{ color: "#ccc", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{task.label}</span>
      <span style={{ color: PRIORITY_COLOR[task.priority] }}>{PRIORITY_LABEL[task.priority]}</span>
      <span style={{ color: statusColor }}>{task.status}</span>
      <span style={{ color: "#666" }}>{(task.executionTime/1000).toFixed(1)}s</span>
      <span style={{ color: "#555" }}>{(waitTime/1000).toFixed(1)}s</span>
      {(task.status === TASK_STATUS.PENDING || task.status === TASK_STATUS.RUNNING) ? (
        <button onClick={() => onCancel(task.id)} style={{ background: "rgba(255,77,109,0.1)", border: "1px solid #ff4d6d44", color: "#ff4d6d", borderRadius: 4, padding: "2px 8px", cursor: "pointer", fontSize: 10, fontFamily: "monospace" }}>CANCEL</button>
      ) : (
        <span style={{ color: "#333", fontSize: 10 }}>{task.retries > 0 ? `↻${task.retries}` : "—"}</span>
      )}
    </div>
  );
}

const CustomTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: "#0d0d1a", border: "1px solid #222", borderRadius: 6, padding: "8px 12px", fontFamily: "monospace", fontSize: 11 }}>
      <div style={{ color: "#666", marginBottom: 4 }}>{label}</div>
      {payload.map((p, i) => <div key={i} style={{ color: p.color }}>{p.name}: {p.value}</div>)}
    </div>
  );
};

// ── MAIN APP ──────────────────────────────────────────────────────────────────
export default function App() {
  const [state, engineRef] = useEngine();
  const [activeTab, setActiveTab]     = useState("dashboard");
  const [taskForm, setTaskForm]       = useState({ priority: PRIORITY.MEDIUM, executionTime: 2000 });
  const [filterStatus, setFilterStatus] = useState("ALL");
  const [bulkCount, setBulkCount]     = useState(50);
  const logsEndRef = useRef(null);
  const engine = engineRef.current;

  const submitTask       = useCallback(() => engine?.submitTask(taskForm), [engine, taskForm]);
  const cancelTask       = useCallback((id) => engine?.cancelTask(id), [engine]);
  const shutdown         = useCallback(() => engine?.gracefulShutdown(), [engine]);
  const resume           = useCallback(() => engine?.resumeSystem(), [engine]);
  const bulkSubmit       = useCallback(() => engine?.bulkSubmit(bulkCount), [engine, bulkCount]);
  const manualAddThread  = useCallback(() => engine?.manualSpawnThread(), [engine]);
  const manualRemoveThread = useCallback(() => engine?.manualTerminateThread(), [engine]);

  const filteredTasks = useMemo(() => {
    if (!state) return [];
    const tasks = state.tasks.slice().reverse();
    if (filterStatus === "ALL") return tasks.slice(0, 200);
    return tasks.filter(t => t.status === filterStatus).slice(0, 200);
  }, [state, filterStatus]);

  const threadTaskMap = useMemo(() => {
    if (!state) return {};
    const map = {};
    state.threads.forEach(t => {
      if (t.currentTask) map[t.id] = state.tasks.find(task => task.id === t.currentTask);
    });
    return map;
  }, [state]);

  if (!state) return (
    <div style={{ background: "#080810", height: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: "#4cc9f0", fontFamily: "monospace" }}>
      Initializing Thread Pool Engine...
    </div>
  );

  const { stats, metrics, logs } = state;
  const canAddThread    = stats.totalThreads < CONFIG.MAX_THREADS && !stats.shutdown;
  const canRemoveThread = stats.totalThreads > CONFIG.MIN_THREADS && stats.idleThreads > 0;

  const TAB_STYLE = (t) => ({
    padding: "8px 20px", cursor: "pointer", fontFamily: "monospace", fontSize: 12, letterSpacing: 1,
    background: "transparent", border: "none",
    borderBottom: activeTab === t ? "2px solid #4cc9f0" : "2px solid transparent",
    color: activeTab === t ? "#4cc9f0" : "#555", transition: "all 0.2s",
  });

  return (
    <div style={{ background: "#080810", minHeight: "100vh", color: "#ccc", fontFamily: "'JetBrains Mono', 'Fira Code', monospace" }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700&family=Rajdhani:wght@400;600;700&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        ::-webkit-scrollbar { width: 4px; }
        ::-webkit-scrollbar-track { background: #080810; }
        ::-webkit-scrollbar-thumb { background: #222; border-radius: 2px; }
        @keyframes scan { 0% { transform: translateX(-100%); } 100% { transform: translateX(100%); } }
        @keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.4; } }
      `}</style>

      {/* ── Header ── */}
      <div style={{
        borderBottom: "1px solid rgba(255,255,255,0.06)", background: "rgba(0,0,0,0.4)",
        backdropFilter: "blur(10px)", position: "sticky", top: 0, zIndex: 100,
        padding: "0 24px", display: "flex", alignItems: "center", justifyContent: "space-between",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "12px 0" }}>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <span style={{ fontFamily: "Rajdhani, sans-serif", fontWeight: 700, fontSize: 20, color: "#4cc9f0", letterSpacing: 2 }}>⬡ THREAD POOL</span>
            <span style={{ fontSize: 10, color: "#444", letterSpacing: 3 }}>MANAGEMENT SYSTEM v2.0</span>
          </div>
          <div style={{
            padding: "4px 12px", borderRadius: 20,
            background: stats.shutdown ? "#ff4d6d22" : "#2ecc7122",
            border: `1px solid ${stats.shutdown ? "#ff4d6d44" : "#2ecc7144"}`,
            fontSize: 10, color: stats.shutdown ? "#ff4d6d" : "#2ecc71",
            fontFamily: "monospace", letterSpacing: 1,
            animation: !stats.shutdown ? "pulse 2s infinite" : "none",
          }}>● {stats.shutdown ? "SHUTDOWN" : "LIVE"}</div>
        </div>

        <div style={{ display: "flex", gap: 0 }}>
          {["dashboard","threads","tasks","logs","performance"].map(t => (
            <button key={t} style={TAB_STYLE(t)} onClick={() => setActiveTab(t)}>{t.toUpperCase()}</button>
          ))}
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          {stats.shutdown ? (
            <button onClick={resume} style={{ padding: "6px 16px", background: "#2ecc7122", border: "1px solid #2ecc7144", color: "#2ecc71", borderRadius: 6, cursor: "pointer", fontFamily: "monospace", fontSize: 11 }}>▶ RESUME</button>
          ) : (
            <button onClick={shutdown} style={{ padding: "6px 16px", background: "#ff4d6d11", border: "1px solid #ff4d6d33", color: "#ff4d6d", borderRadius: 6, cursor: "pointer", fontFamily: "monospace", fontSize: 11 }}>⏹ SHUTDOWN</button>
          )}
        </div>
      </div>

      <div style={{ padding: "20px 24px" }}>

        {/* ── Stats Bar ── */}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 20 }}>
          <StatCard label="Total Threads"  value={stats.totalThreads}  color="#4cc9f0" icon="⬡" sub={`min:${CONFIG.MIN_THREADS} max:${CONFIG.MAX_THREADS}`} />
          <StatCard label="Active"         value={stats.activeThreads} color="#2ecc71" icon="▶" sub="running tasks" />
          <StatCard label="Idle"           value={stats.idleThreads}   color="#f4a261" icon="◌" sub="awaiting work" />
          <StatCard label="Queue Depth"    value={stats.queueSize}     color="#f4a261" icon="≡" sub="tasks pending" />
          <StatCard label="Completed"      value={stats.completed}     color="#4cc9f0" icon="✓" sub="all time" />
          <StatCard label="Failed"         value={stats.failed}        color="#ff4d6d" icon="✗" sub="timeout+error" />
          <StatCard label="Throughput"     value={`${stats.throughput}/s`} color="#2ecc71" icon="⚡" sub="5s rolling avg" />
          <StatCard label="Utilization"    value={`${stats.totalThreads ? Math.round((stats.activeThreads/stats.totalThreads)*100) : 0}%`} color="#a855f7" icon="◈" sub="thread load" />
        </div>

        {/* ── DASHBOARD TAB ── */}
        {activeTab === "dashboard" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 8, padding: 20 }}>
              <div style={{ fontSize: 12, color: "#4cc9f0", letterSpacing: 2, marginBottom: 16, fontFamily: "monospace" }}>▸ SUBMIT TASK</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ display: "flex", gap: 8 }}>
                  {[PRIORITY.HIGH, PRIORITY.MEDIUM, PRIORITY.LOW].map(p => (
                    <button key={p} onClick={() => setTaskForm(f => ({...f, priority: p}))} style={{
                      flex: 1, padding: "8px 0", borderRadius: 6, cursor: "pointer",
                      fontFamily: "monospace", fontSize: 11, letterSpacing: 1,
                      background: taskForm.priority === p ? `${PRIORITY_COLOR[p]}22` : "transparent",
                      border: `1px solid ${taskForm.priority === p ? PRIORITY_COLOR[p] : "#333"}`,
                      color: taskForm.priority === p ? PRIORITY_COLOR[p] : "#555",
                    }}>{PRIORITY_LABEL[p]}</button>
                  ))}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <label style={{ fontSize: 11, color: "#555" }}>EXECUTION TIME: {(taskForm.executionTime/1000).toFixed(1)}s</label>
                  <input type="range" min={300} max={10000} step={100} value={taskForm.executionTime}
                    onChange={e => setTaskForm(f => ({...f, executionTime: +e.target.value}))}
                    style={{ accentColor: "#4cc9f0", width: "100%" }} />
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "#444" }}>
                    <span>0.3s</span><span>5s</span><span>10s</span>
                  </div>
                </div>
                <button onClick={submitTask} disabled={stats.shutdown} style={{
                  padding: "10px 0", background: stats.shutdown ? "#111" : "rgba(76,201,240,0.1)",
                  border: `1px solid ${stats.shutdown ? "#222" : "#4cc9f0"}`,
                  color: stats.shutdown ? "#333" : "#4cc9f0",
                  borderRadius: 6, cursor: stats.shutdown ? "not-allowed" : "pointer",
                  fontFamily: "monospace", fontSize: 12, letterSpacing: 2,
                }}>▸ SUBMIT TASK</button>
                <div style={{ borderTop: "1px solid #1a1a2e", paddingTop: 12, display: "flex", gap: 8, alignItems: "center" }}>
                  <input type="number" min={1} max={1000} value={bulkCount}
                    onChange={e => setBulkCount(+e.target.value)}
                    style={{ width: 80, background: "#0d0d1a", border: "1px solid #222", color: "#ccc", borderRadius: 4, padding: "6px 8px", fontFamily: "monospace", fontSize: 12 }} />
                  <button onClick={bulkSubmit} disabled={stats.shutdown} style={{
                    flex: 1, padding: "8px 0",
                    background: stats.shutdown ? "#111" : "rgba(168,85,247,0.1)",
                    border: `1px solid ${stats.shutdown ? "#222" : "#a855f7"}`,
                    color: stats.shutdown ? "#333" : "#a855f7",
                    borderRadius: 6, cursor: stats.shutdown ? "not-allowed" : "pointer",
                    fontFamily: "monospace", fontSize: 11, letterSpacing: 1,
                  }}>⚡ BULK SUBMIT</button>
                </div>
              </div>
            </div>

            <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 8, padding: 20 }}>
              <div style={{ fontSize: 12, color: "#4cc9f0", letterSpacing: 2, marginBottom: 16, fontFamily: "monospace" }}>▸ LIVE QUEUE</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 200, overflowY: "auto" }}>
                {state.queue.length === 0 ? (
                  <div style={{ color: "#333", fontFamily: "monospace", fontSize: 12, textAlign: "center", padding: 20 }}>Queue empty</div>
                ) : state.queue.slice(0, 20).map(task => (
                  <div key={task.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "4px 8px", background: "rgba(255,255,255,0.02)", borderRadius: 4, fontFamily: "monospace", fontSize: 11, borderLeft: `2px solid ${PRIORITY_COLOR[task.priority]}` }}>
                    <span style={{ color: "#888" }}>{task.id}</span>
                    <span style={{ color: PRIORITY_COLOR[task.priority] }}>{PRIORITY_LABEL[task.priority]}</span>
                    <span style={{ color: "#555" }}>{(task.executionTime/1000).toFixed(1)}s</span>
                    <span style={{ color: "#4cc9f0", fontSize: 10 }}>wait: {((Date.now() - task.enqueuedAt)/1000).toFixed(0)}s</span>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 8, padding: 20, gridColumn: "1 / -1" }}>
              <div style={{ fontSize: 12, color: "#4cc9f0", letterSpacing: 2, marginBottom: 16, fontFamily: "monospace" }}>▸ THREAD ACTIVITY (30s window)</div>
              <ResponsiveContainer width="100%" height={200}>
                <AreaChart data={metrics}>
                  <defs>
                    <linearGradient id="gActive" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#2ecc71" stopOpacity={0.3}/><stop offset="95%" stopColor="#2ecc71" stopOpacity={0}/></linearGradient>
                    <linearGradient id="gTotal"  x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#4cc9f0" stopOpacity={0.2}/><stop offset="95%" stopColor="#4cc9f0" stopOpacity={0}/></linearGradient>
                    <linearGradient id="gQueue"  x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#f4a261" stopOpacity={0.3}/><stop offset="95%" stopColor="#f4a261" stopOpacity={0}/></linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#111" />
                  <XAxis dataKey="time" tick={{ fill: "#444", fontSize: 10, fontFamily: "monospace" }} interval={9} />
                  <YAxis tick={{ fill: "#444", fontSize: 10, fontFamily: "monospace" }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Area type="monotone" dataKey="threads"  name="Threads" stroke="#4cc9f0" fill="url(#gTotal)"  strokeWidth={1.5} dot={false} />
                  <Area type="monotone" dataKey="active"   name="Active"  stroke="#2ecc71" fill="url(#gActive)" strokeWidth={2}   dot={false} />
                  <Area type="monotone" dataKey="queue"    name="Queue"   stroke="#f4a261" fill="url(#gQueue)"  strokeWidth={1.5} dot={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* ── THREADS TAB ── */}
        {activeTab === "threads" && (
          <div>

            {/* ══ MANUAL THREAD CONTROL PANEL ══ */}
            <div style={{
              background: "rgba(255,255,255,0.02)",
              border: "1px solid rgba(76,201,240,0.2)",
              borderRadius: 8, padding: 20, marginBottom: 20,
            }}>
              <div style={{ fontSize: 12, color: "#4cc9f0", letterSpacing: 2, marginBottom: 16, fontFamily: "monospace" }}>
                ▸ MANUAL THREAD CONTROL
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 24, flexWrap: "wrap" }}>

                {/* Live thread count */}
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4, minWidth: 80 }}>
                  <span style={{ fontSize: 48, fontWeight: 700, color: "#4cc9f0", fontFamily: "monospace", lineHeight: 1 }}>
                    {stats.totalThreads}
                  </span>
                  <span style={{ fontSize: 10, color: "#555", fontFamily: "monospace", letterSpacing: 1 }}>THREADS</span>
                  <span style={{ fontSize: 10, color: "#333", fontFamily: "monospace" }}>min {CONFIG.MIN_THREADS} / max {CONFIG.MAX_THREADS}</span>
                </div>

                {/* Visual slot grid */}
                <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 10 }}>
                  <div style={{ display: "flex", gap: 5, flexWrap: "wrap" }}>
                    {Array.from({ length: CONFIG.MAX_THREADS }).map((_, i) => {
                      const thread = state.threads[i];
                      const color = thread
                        ? thread.state === THREAD_STATE.RUNNING ? "#2ecc71"
                        : thread.state === THREAD_STATE.IDLE    ? "#4cc9f0"
                        : "#555"
                        : "#1a1a2e";
                      return (
                        <div key={i}
                          title={thread ? `${thread.id} — ${thread.state}` : `Slot ${i+1} empty`}
                          style={{
                            width: 32, height: 32, borderRadius: 5,
                            background: thread ? color : "transparent",
                            border: `1px solid ${thread ? color : "#1e1e2e"}`,
                            opacity: thread ? 1 : 0.4,
                            transition: "all 0.4s",
                            display: "flex", alignItems: "center", justifyContent: "center",
                            fontSize: 9, color: "#000", fontWeight: 700, fontFamily: "monospace",
                          }}>
                          {thread ? i + 1 : ""}
                        </div>
                      );
                    })}
                  </div>
                  <div style={{ display: "flex", gap: 20, fontSize: 10, fontFamily: "monospace" }}>
                    <span style={{ color: "#2ecc71" }}>■ Running ({stats.activeThreads})</span>
                    <span style={{ color: "#4cc9f0" }}>■ Idle ({stats.idleThreads})</span>
                    <span style={{ color: "#333" }}>■ Empty ({CONFIG.MAX_THREADS - stats.totalThreads})</span>
                  </div>
                </div>

                {/* Buttons */}
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  <button
                    onClick={manualAddThread}
                    disabled={!canAddThread}
                    style={{
                      padding: "14px 32px", borderRadius: 6,
                      background: canAddThread ? "rgba(46,204,113,0.12)" : "#0d0d0d",
                      border: `1px solid ${canAddThread ? "#2ecc71" : "#1a1a1a"}`,
                      color: canAddThread ? "#2ecc71" : "#2a2a2a",
                      cursor: canAddThread ? "pointer" : "not-allowed",
                      fontFamily: "monospace", fontSize: 14, letterSpacing: 2, fontWeight: 700,
                      transition: "all 0.2s",
                    }}
                  >
                    ＋ ADD THREAD
                  </button>

                  <button
                    onClick={manualRemoveThread}
                    disabled={!canRemoveThread}
                    style={{
                      padding: "14px 32px", borderRadius: 6,
                      background: canRemoveThread ? "rgba(255,77,109,0.12)" : "#0d0d0d",
                      border: `1px solid ${canRemoveThread ? "#ff4d6d" : "#1a1a1a"}`,
                      color: canRemoveThread ? "#ff4d6d" : "#2a2a2a",
                      cursor: canRemoveThread ? "pointer" : "not-allowed",
                      fontFamily: "monospace", fontSize: 14, letterSpacing: 2, fontWeight: 700,
                      transition: "all 0.2s",
                    }}
                  >
                    － REMOVE THREAD
                  </button>

                  <div style={{ fontSize: 10, color: "#444", fontFamily: "monospace", textAlign: "center" }}>
                    {!canAddThread && stats.totalThreads >= CONFIG.MAX_THREADS && <span style={{ color: "#ff4d6d" }}>At maximum (16)</span>}
                    {!canRemoveThread && stats.totalThreads <= CONFIG.MIN_THREADS && <span style={{ color: "#f4a261" }}>At minimum (2)</span>}
                    {!canRemoveThread && stats.idleThreads === 0 && stats.totalThreads > CONFIG.MIN_THREADS && <span style={{ color: "#f4a261" }}>All threads busy</span>}
                    {canAddThread && canRemoveThread && <span style={{ color: "#555" }}>Pool is adjustable</span>}
                  </div>
                </div>
              </div>
            </div>
            {/* ════════════════════════════════════ */}

            <div style={{ fontSize: 12, color: "#4cc9f0", letterSpacing: 2, marginBottom: 12, fontFamily: "monospace" }}>
              ▸ THREAD CARDS — {state.threads.length} WORKERS
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 10 }}>
              {state.threads.map(thread => (
                <ThreadCard key={thread.id} thread={thread} task={threadTaskMap[thread.id]} />
              ))}
            </div>

            <div style={{ marginTop: 24, background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 8, padding: 20 }}>
              <div style={{ fontSize: 12, color: "#4cc9f0", letterSpacing: 2, marginBottom: 16, fontFamily: "monospace" }}>▸ THREAD UTILIZATION (Stacked)</div>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={metrics.slice(-30)}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#111" />
                  <XAxis dataKey="time" tick={{ fill: "#444", fontSize: 10 }} interval={4} />
                  <YAxis tick={{ fill: "#444", fontSize: 10 }} />
                  <Tooltip content={<CustomTooltip />} />
                  <Bar dataKey="active" name="Active" stackId="a" fill="#2ecc71" />
                  <Bar dataKey="idle"   name="Idle"   stackId="a" fill="#4cc9f044" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* ── TASKS TAB ── */}
        {activeTab === "tasks" && (
          <div>
            <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
              {["ALL", ...Object.values(TASK_STATUS)].map(s => (
                <button key={s} onClick={() => setFilterStatus(s)} style={{
                  padding: "5px 14px", borderRadius: 20, cursor: "pointer",
                  fontFamily: "monospace", fontSize: 10, letterSpacing: 1,
                  background: filterStatus === s ? "rgba(76,201,240,0.15)" : "transparent",
                  border: `1px solid ${filterStatus === s ? "#4cc9f0" : "#333"}`,
                  color: filterStatus === s ? "#4cc9f0" : "#555",
                }}>{s}</button>
              ))}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "80px 1fr 80px 80px 80px 80px 70px", gap: 8, padding: "6px 8px", fontFamily: "monospace", fontSize: 10, color: "#444", letterSpacing: 1, borderBottom: "1px solid #1a1a2e" }}>
              <span>ID</span><span>LABEL</span><span>PRIORITY</span><span>STATUS</span><span>EXEC TIME</span><span>WAIT</span><span>ACTION</span>
            </div>
            <div style={{ maxHeight: "60vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: 2, marginTop: 4 }}>
              {filteredTasks.map(task => <TaskRow key={task.id} task={task} onCancel={cancelTask} />)}
              {filteredTasks.length === 0 && <div style={{ color: "#333", fontFamily: "monospace", fontSize: 12, textAlign: "center", padding: 40 }}>No tasks</div>}
            </div>
          </div>
        )}

        {/* ── LOGS TAB ── */}
        {activeTab === "logs" && (
          <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 8, padding: 20 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 12 }}>
              <span style={{ fontSize: 12, color: "#4cc9f0", letterSpacing: 2, fontFamily: "monospace" }}>▸ SYSTEM LOGS</span>
              <span style={{ fontSize: 10, color: "#444", fontFamily: "monospace" }}>{logs.length} entries (latest first)</span>
            </div>
            <div style={{ maxHeight: "70vh", overflowY: "auto", display: "flex", flexDirection: "column" }}>
              {logs.map(log => <LogEntry key={log.id} log={log} />)}
              <div ref={logsEndRef} />
            </div>
          </div>
        )}

        {/* ── PERFORMANCE TAB ── */}
        {activeTab === "performance" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>

              <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 8, padding: 20 }}>
                <div style={{ fontSize: 12, color: "#2ecc71", letterSpacing: 2, marginBottom: 16, fontFamily: "monospace" }}>▸ THROUGHPUT (tasks/sec)</div>
                <ResponsiveContainer width="100%" height={180}>
                  <LineChart data={metrics}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#111" />
                    <XAxis dataKey="time" tick={{ fill: "#444", fontSize: 10 }} interval={9} />
                    <YAxis tick={{ fill: "#444", fontSize: 10 }} />
                    <Tooltip content={<CustomTooltip />} />
                    <Line type="monotone" dataKey="throughput" name="Tasks/s" stroke="#2ecc71" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>

              <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 8, padding: 20 }}>
                <div style={{ fontSize: 12, color: "#a855f7", letterSpacing: 2, marginBottom: 16, fontFamily: "monospace" }}>▸ THREAD UTILIZATION %</div>
                <ResponsiveContainer width="100%" height={180}>
                  <AreaChart data={metrics}>
                    <defs>
                      <linearGradient id="gUtil" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#a855f7" stopOpacity={0.3}/><stop offset="95%" stopColor="#a855f7" stopOpacity={0}/></linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#111" />
                    <XAxis dataKey="time" tick={{ fill: "#444", fontSize: 10 }} interval={9} />
                    <YAxis domain={[0, 100]} tick={{ fill: "#444", fontSize: 10 }} />
                    <Tooltip content={<CustomTooltip />} />
                    <Area type="monotone" dataKey="utilization" name="Utilization %" stroke="#a855f7" fill="url(#gUtil)" strokeWidth={2} dot={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>

              <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 8, padding: 20 }}>
                <div style={{ fontSize: 12, color: "#f4a261", letterSpacing: 2, marginBottom: 16, fontFamily: "monospace" }}>▸ QUEUE DEPTH</div>
                <ResponsiveContainer width="100%" height={180}>
                  <AreaChart data={metrics}>
                    <defs>
                      <linearGradient id="gQ" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#f4a261" stopOpacity={0.3}/><stop offset="95%" stopColor="#f4a261" stopOpacity={0}/></linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#111" />
                    <XAxis dataKey="time" tick={{ fill: "#444", fontSize: 10 }} interval={9} />
                    <YAxis tick={{ fill: "#444", fontSize: 10 }} />
                    <Tooltip content={<CustomTooltip />} />
                    <Area type="monotone" dataKey="queue" name="Queue Depth" stroke="#f4a261" fill="url(#gQ)" strokeWidth={2} dot={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>

              <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 8, padding: 20 }}>
                <div style={{ fontSize: 12, color: "#4cc9f0", letterSpacing: 2, marginBottom: 16, fontFamily: "monospace" }}>▸ SESSION SUMMARY</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 10, fontFamily: "monospace" }}>
                  {[
                    ["Total Submitted",  state.tasks.length, "#4cc9f0"],
                    ["Completed",        stats.completed,    "#2ecc71"],
                    ["Failed / Timeout", stats.failed,       "#ff4d6d"],
                    ["In Queue",         stats.queueSize,    "#f4a261"],
                    ["Currently Running",stats.activeThreads,"#2ecc71"],
                    ["Cancelled",        state.tasks.filter(t => t.status === TASK_STATUS.CANCELLED).length, "#555"],
                    ["Success Rate",     state.tasks.length ? `${Math.round((stats.completed / state.tasks.length) * 100)}%` : "—", "#2ecc71"],
                    ["Peak Threads",     Math.max(...metrics.map(m => m.threads), CONFIG.MIN_THREADS), "#4cc9f0"],
                  ].map(([label, value, color]) => (
                    <div key={label} style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid #111", paddingBottom: 6 }}>
                      <span style={{ color: "#555", fontSize: 12 }}>{label}</span>
                      <span style={{ color, fontWeight: 700 }}>{value}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 8, padding: 20 }}>
              <div style={{ fontSize: 12, color: "#ff4d6d", letterSpacing: 2, marginBottom: 16, fontFamily: "monospace" }}>▸ STRESS TEST</div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {[
                  { label: "Light Load (50)",   count: 50,   color: "#2ecc71" },
                  { label: "Medium Load (200)", count: 200,  color: "#f4a261" },
                  { label: "Heavy Load (500)",  count: 500,  color: "#ff4d6d" },
                  { label: "Stress (1000)",     count: 1000, color: "#a855f7" },
                ].map(({ label, count, color }) => (
                  <button key={count} onClick={() => engine?.bulkSubmit(count)} disabled={stats.shutdown} style={{
                    padding: "10px 20px", background: `${color}11`, border: `1px solid ${color}44`,
                    color: stats.shutdown ? "#333" : color, borderRadius: 6,
                    cursor: stats.shutdown ? "not-allowed" : "pointer",
                    fontFamily: "monospace", fontSize: 11, letterSpacing: 1,
                  }}>{label}</button>
                ))}
              </div>
              <div style={{ marginTop: 12, fontSize: 11, color: "#444", fontFamily: "monospace" }}>
                ⚡ Tasks use random priority and execution time (0.3s–5s). Watch thread pool scale dynamically.
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
