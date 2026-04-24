import { PRIORITY_ORDER, PRIORITY_WEIGHT } from "./constants.js";
import { now } from "./utils.js";

export class TaskQueue {
  constructor() {
    this.buckets = {
      high: [],
      medium: [],
      low: [],
    };
    this.lastServedIndex = 0;
  }

  enqueue(task) {
    this.buckets[task.priority].push(task);
  }

  dequeue() {
    const available = PRIORITY_ORDER.filter((priority) => this.buckets[priority].length > 0);
    if (!available.length) return null;

    const aged = available.map((priority, offset) => {
      const task = this.buckets[priority][0];
      const waitingMs = now() - task.createdAt;
      const ageBoost = Math.floor(waitingMs / 3000);
      const roundRobinBias =
        (PRIORITY_ORDER.length + offset - this.lastServedIndex) % PRIORITY_ORDER.length === 0 ? 0.25 : 0;

      return {
        priority,
        score: PRIORITY_WEIGHT[priority] + ageBoost + roundRobinBias,
      };
    });

    aged.sort((a, b) => b.score - a.score);
    const winner = aged[0]?.priority;
    if (!winner) return null;

    this.lastServedIndex = PRIORITY_ORDER.indexOf(winner);
    return this.buckets[winner].shift() ?? null;
  }

  remove(taskId) {
    for (const priority of PRIORITY_ORDER) {
      const index = this.buckets[priority].findIndex((task) => task.id === taskId);
      if (index >= 0) {
        return this.buckets[priority].splice(index, 1)[0];
      }
    }

    return null;
  }

  size() {
    return PRIORITY_ORDER.reduce((total, priority) => total + this.buckets[priority].length, 0);
  }

  snapshot() {
    return PRIORITY_ORDER.reduce((acc, priority) => {
      acc[priority] = this.buckets[priority].length;
      return acc;
    }, {});
  }
}
