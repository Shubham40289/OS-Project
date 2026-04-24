export class Logger {
  constructor(limit = 400) {
    this.limit = limit;
    this.entries = [];
  }

  push(level, message, meta = {}) {
    const entry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      level,
      message,
      meta,
      timestamp: new Date().toISOString(),
    };

    this.entries.unshift(entry);
    if (this.entries.length > this.limit) {
      this.entries.length = this.limit;
    }

    return entry;
  }

  list() {
    return this.entries;
  }
}
