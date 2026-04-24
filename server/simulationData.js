const scenarios = [
  {
    id: "fcfs-lab",
    title: "FCFS with I/O burst",
    policy: "First Come First Serve",
    quantum: null,
    description: "Demonstrates non-preemptive scheduling with one process moving to waiting after an I/O request.",
    processes: [
      {
        id: "P1",
        name: "Compiler",
        arrivalTime: 0,
        priority: 2,
        segments: [
          { type: "cpu", duration: 3 },
          { type: "io", duration: 2 },
          { type: "cpu", duration: 2 },
        ],
      },
      {
        id: "P2",
        name: "Browser",
        arrivalTime: 1,
        priority: 3,
        segments: [{ type: "cpu", duration: 4 }],
      },
      {
        id: "P3",
        name: "Updater",
        arrivalTime: 2,
        priority: 1,
        segments: [{ type: "cpu", duration: 3 }],
      },
    ],
  },
  {
    id: "round-robin",
    title: "Round Robin shared CPU",
    policy: "Round Robin",
    quantum: 2,
    description: "Shows how preemption and time quantum produce more context switches but better fairness.",
    processes: [
      {
        id: "P1",
        name: "Editor",
        arrivalTime: 0,
        priority: 2,
        segments: [{ type: "cpu", duration: 5 }],
      },
      {
        id: "P2",
        name: "Renderer",
        arrivalTime: 1,
        priority: 1,
        segments: [
          { type: "cpu", duration: 2 },
          { type: "io", duration: 2 },
          { type: "cpu", duration: 3 },
        ],
      },
      {
        id: "P3",
        name: "Terminal",
        arrivalTime: 2,
        priority: 3,
        segments: [{ type: "cpu", duration: 4 }],
      },
    ],
  },
  {
    id: "priority-batch",
    title: "Priority scheduling under contention",
    policy: "Priority Scheduling",
    quantum: null,
    description: "Illustrates how high-priority tasks get CPU access first while low-priority jobs wait longer.",
    processes: [
      {
        id: "P1",
        name: "System Daemon",
        arrivalTime: 0,
        priority: 1,
        segments: [{ type: "cpu", duration: 4 }],
      },
      {
        id: "P2",
        name: "Student App",
        arrivalTime: 1,
        priority: 3,
        segments: [{ type: "cpu", duration: 5 }],
      },
      {
        id: "P3",
        name: "Backup Task",
        arrivalTime: 2,
        priority: 2,
        segments: [
          { type: "cpu", duration: 2 },
          { type: "io", duration: 2 },
          { type: "cpu", duration: 2 },
        ],
      },
    ],
  },
];

function cloneQueue(items) {
  return items.map((item) => item.id);
}

function buildSnapshot(time, processes, readyQueue, waitingQueue, running, contextSwitches, decision, event, resources) {
  const snapshotProcesses = processes.map((process) => {
    const totalCpuTime = process.segments
      .filter((segment) => segment.type === "cpu")
      .reduce((sum, segment) => sum + segment.duration, 0);

    return {
      id: process.id,
      name: process.name,
      state: process.state,
      priority: process.priority,
      arrivalTime: process.arrivalTime,
      totalCpuTime,
      completedCpuTime: process.completedCpuTime,
      waitingTime: process.waitingTime,
      turnaroundTime: process.turnaroundTime,
    };
  });

  return {
    time,
    runningProcessId: running?.id ?? null,
    contextSwitches,
    readyQueue: cloneQueue(readyQueue),
    waitingQueue: cloneQueue(waitingQueue),
    terminated: snapshotProcesses.filter((process) => process.state === "terminated").map((process) => process.id),
    resources,
    processes: snapshotProcesses,
    decision,
    event,
  };
}

function simulateScenario(scenario) {
  const processes = scenario.processes.map((process) => ({
    ...process,
    state: "created",
    segmentIndex: 0,
    segmentRemaining: process.segments[0].duration,
    completedCpuTime: 0,
    waitingTime: 0,
    turnaroundTime: null,
    timeSliceRemaining: scenario.quantum ?? Number.POSITIVE_INFINITY,
  }));

  const readyQueue = [];
  const waitingQueue = [];
  const snapshots = [];
  let time = 0;
  let contextSwitches = 0;
  let running = null;
  let completed = 0;
  let cpuBusyTicks = 0;

  const selectNext = () => {
    if (readyQueue.length === 0) return null;

    if (scenario.policy === "Priority Scheduling") {
      readyQueue.sort((left, right) => left.priority - right.priority || left.arrivalTime - right.arrivalTime);
    }

    return readyQueue.shift() ?? null;
  };

  while (completed < processes.length && time < 100) {
    let decision = "Scheduler is monitoring queues.";
    let event = "No lifecycle event registered yet.";

    processes
      .filter((process) => process.arrivalTime === time)
      .forEach((process) => {
        process.state = "ready";
        readyQueue.push(process);
        event = `${process.name} arrived and moved from created to ready.`;
      });

    for (let index = waitingQueue.length - 1; index >= 0; index -= 1) {
      const process = waitingQueue[index];
      process.segmentRemaining -= 1;
      if (process.segmentRemaining <= 0) {
        process.segmentIndex += 1;
        process.segmentRemaining = process.segments[process.segmentIndex].duration;
        process.state = "ready";
        waitingQueue.splice(index, 1);
        readyQueue.push(process);
        event = `${process.name} completed I/O and re-entered the ready queue.`;
      }
    }

    readyQueue.forEach((process) => {
      process.waitingTime += 1;
    });

    if (!running) {
      const next = selectNext();
      if (next) {
        if (snapshots.length > 0) contextSwitches += 1;
        running = next;
        running.state = "running";
        running.timeSliceRemaining = scenario.quantum ?? Number.POSITIVE_INFINITY;
        decision = `${scenario.policy} selected ${running.name} for CPU execution.`;
      }
    }

    if (running) {
      running.segmentRemaining -= 1;
      running.completedCpuTime += 1;
      running.timeSliceRemaining -= 1;
      cpuBusyTicks += 1;
      event = `${running.name} is executing on the CPU.`;

      if (running.segmentRemaining <= 0) {
        const nextSegment = running.segments[running.segmentIndex + 1];

        if (!nextSegment) {
          running.state = "terminated";
          running.turnaroundTime = time + 1 - running.arrivalTime;
          event = `${running.name} completed execution and moved to terminated.`;
          completed += 1;
          running = null;
        } else if (nextSegment.type === "io") {
          running.segmentIndex += 1;
          running.segmentRemaining = nextSegment.duration;
          running.state = "waiting";
          waitingQueue.push(running);
          event = `${running.name} requested I/O and moved to waiting.`;
          running = null;
        }
      } else if (scenario.policy === "Round Robin" && running.timeSliceRemaining <= 0 && readyQueue.length > 0) {
        running.state = "ready";
        readyQueue.push(running);
        event = `${running.name} was preempted after quantum expiry and returned to ready.`;
        running = null;
      }
    } else if (readyQueue.length === 0 && waitingQueue.length === 0) {
      decision = "CPU is idle because no process is ready.";
      event = "The scheduler is waiting for the next process arrival.";
    }

    const memoryBase = 32 + readyQueue.length * 8 + waitingQueue.length * 6 + (running ? 18 : 0);
    const resources = {
      cpu: running ? 88 : 12,
      memory: Math.min(92, memoryBase),
      io: waitingQueue.length === 0 ? 18 : Math.min(95, 28 + waitingQueue.length * 24),
    };

    snapshots.push(buildSnapshot(time, processes, readyQueue, waitingQueue, running, contextSwitches, decision, event, resources));
    time += 1;
  }

  const totalWaiting = processes.reduce((sum, process) => sum + process.waitingTime, 0);
  const totalTurnaround = processes.reduce((sum, process) => sum + (process.turnaroundTime ?? 0), 0);

  return {
    ...scenario,
    summary: {
      totalTime: snapshots.length,
      contextSwitches,
      avgWaitingTime: Number((totalWaiting / processes.length).toFixed(2)),
      avgTurnaroundTime: Number((totalTurnaround / processes.length).toFixed(2)),
      cpuUtilization: Number(((cpuBusyTicks / Math.max(snapshots.length, 1)) * 100).toFixed(2)),
    },
    snapshots,
  };
}

export function getScenarioCatalog() {
  return scenarios.map(simulateScenario);
}
