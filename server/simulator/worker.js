import { parentPort, workerData } from "node:worker_threads";

const workerId = workerData.workerId;
let currentTask = null;
let progressInterval = null;
let completionTimer = null;
let timeoutTimer = null;
let progress = 0;

function cleanupTimers() {
  clearInterval(progressInterval);
  clearTimeout(completionTimer);
  clearTimeout(timeoutTimer);
  progressInterval = null;
  completionTimer = null;
  timeoutTimer = null;
}

function emit(type, payload = {}) {
  parentPort.postMessage({ type, workerId, ...payload });
}

function failCurrent(reason, error) {
  if (!currentTask) return;
  cleanupTimers();
  const taskId = currentTask.id;
  currentTask = null;
  progress = 0;
  emit(reason, {
    taskId,
    progress: 100,
    error,
    completedAt: Date.now(),
  });
  emit("ready");
}

function runTask(task) {
  currentTask = task;
  progress = 0;
  emit("taskStarted", {
    taskId: task.id,
    startedAt: Date.now(),
  });

  const tickMs = Math.max(80, Math.min(250, Math.floor(task.executionTime / 8)));

  progressInterval = setInterval(() => {
    if (!currentTask) return;
    const elapsed = Date.now() - currentTask.startedAt;
    progress = Math.min(97, Math.floor((elapsed / currentTask.executionTime) * 100));
    emit("progress", {
      taskId: currentTask.id,
      progress,
    });
  }, tickMs);

  completionTimer = setTimeout(() => {
    if (!currentTask) return;
    const shouldFail = Math.random() < (task.failureRate ?? 0);
    if (shouldFail) {
      failCurrent("taskFailed", "Simulated execution fault");
      return;
    }

    cleanupTimers();
    const taskId = currentTask.id;
    currentTask = null;
    progress = 100;
    emit("taskCompleted", {
      taskId,
      progress,
      completedAt: Date.now(),
    });
    emit("ready");
  }, task.executionTime);

  if (task.timeoutMs > 0) {
    timeoutTimer = setTimeout(() => {
      failCurrent("taskTimedOut", `Timed out after ${task.timeoutMs}ms`);
    }, task.timeoutMs);
  }
}

parentPort.on("message", (message) => {
  if (message.type === "runTask") {
    runTask({
      ...message.task,
      startedAt: Date.now(),
    });
    return;
  }

  if (message.type === "cancelTask" && currentTask?.id === message.taskId) {
    failCurrent("taskCancelled", "Cancelled by operator");
    return;
  }

  if (message.type === "shutdown") {
    if (!currentTask) {
      cleanupTimers();
      emit("exited");
      process.exit(0);
      return;
    }

    const poll = setInterval(() => {
      if (!currentTask) {
        clearInterval(poll);
        cleanupTimers();
        emit("exited");
        process.exit(0);
      }
    }, 50);
  }
});

emit("ready");
