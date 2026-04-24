export const THREAD_STATES = {
  RUNNING: "RUNNING",
  WAITING: "WAITING",
  IDLE: "IDLE",
  TERMINATED: "TERMINATED",
};

export const TASK_STATUS = {
  QUEUED: "QUEUED",
  ASSIGNED: "ASSIGNED",
  RUNNING: "RUNNING",
  COMPLETED: "COMPLETED",
  FAILED: "FAILED",
  CANCELLED: "CANCELLED",
  TIMED_OUT: "TIMED_OUT",
  RETRYING: "RETRYING",
};

export const PRIORITY_WEIGHT = {
  high: 3,
  medium: 2,
  low: 1,
};

export const PRIORITY_ORDER = ["high", "medium", "low"];
