import { useEffect, useMemo, useRef, useState } from "react";

type ResourceUsage = {
  cpu: number;
  memory: number;
  io: number;
};

type SnapshotProcess = {
  id: string;
  name: string;
  state: string;
  priority: number;
  arrivalTime: number;
  totalCpuTime: number;
  completedCpuTime: number;
  waitingTime: number;
  turnaroundTime: number | null;
};

type Snapshot = {
  time: number;
  runningProcessId: string | null;
  contextSwitches: number;
  readyQueue: string[];
  waitingQueue: string[];
  terminated: string[];
  resources: ResourceUsage;
  processes: SnapshotProcess[];
  decision: string;
  event: string;
};

type Scenario = {
  id: string;
  title: string;
  policy: string;
  quantum: number | null;
  description: string;
  processes: Array<{
    id: string;
    name: string;
    arrivalTime: number;
    priority: number;
    segments: Array<{ type: "cpu" | "io"; duration: number }>;
  }>;
  summary: {
    totalTime: number;
    contextSwitches: number;
    avgWaitingTime: number;
    avgTurnaroundTime: number;
    cpuUtilization: number;
  };
  snapshots: Snapshot[];
};

type ProjectPayload = {
  title: string;
  subtitle: string;
  stack: string[];
  objectives: string[];
};

const stateOrder = ["created", "ready", "running", "waiting", "terminated"];

function formatPercent(value: number) {
  return `${value.toFixed(1)}%`;
}

function getStateTone(state: string) {
  switch (state) {
    case "running":
      return "lime";
    case "ready":
      return "blue";
    case "waiting":
      return "amber";
    case "terminated":
      return "rose";
    default:
      return "slate";
  }
}

export default function App() {
  const [project, setProject] = useState<ProjectPayload | null>(null);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [scenarioId, setScenarioId] = useState("");
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(900);
  const [error, setError] = useState("");
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    let mounted = true;

    async function load() {
      try {
        const [projectResponse, scenariosResponse] = await Promise.all([
          fetch("/api/project"),
          fetch("/api/scenarios"),
        ]);

        if (!projectResponse.ok || !scenariosResponse.ok) {
          throw new Error("Failed to load simulator data from the Express server.");
        }

        const projectData = (await projectResponse.json()) as ProjectPayload;
        const scenarioData = (await scenariosResponse.json()) as { scenarios: Scenario[] };

        if (!mounted) return;

        setProject(projectData);
        setScenarios(scenarioData.scenarios);
        setScenarioId(scenarioData.scenarios[0]?.id ?? "");
      } catch (loadError) {
        if (!mounted) return;
        setError(loadError instanceof Error ? loadError.message : "Unable to load project data.");
      }
    }

    load();

    return () => {
      mounted = false;
    };
  }, []);

  const scenario = useMemo(
    () => scenarios.find((item) => item.id === scenarioId) ?? scenarios[0] ?? null,
    [scenarioId, scenarios],
  );

  const snapshot = scenario?.snapshots[Math.min(frame, Math.max((scenario?.snapshots.length ?? 1) - 1, 0))] ?? null;

  useEffect(() => {
    setFrame(0);
    setPlaying(true);
  }, [scenarioId]);

  useEffect(() => {
    if (!playing || !scenario || scenario.snapshots.length <= 1) return undefined;

    timerRef.current = window.setInterval(() => {
      setFrame((current) => {
        if (current >= scenario.snapshots.length - 1) {
          window.clearInterval(timerRef.current ?? undefined);
          return current;
        }
        return current + 1;
      });
    }, speed);

    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [playing, scenario, speed]);

  const groupedStates = useMemo(() => {
    const initial = Object.fromEntries(stateOrder.map((state) => [state, [] as SnapshotProcess[]])) as Record<
      string,
      SnapshotProcess[]
    >;

    if (!snapshot) return initial;

    snapshot.processes.forEach((process) => {
      const key = stateOrder.includes(process.state) ? process.state : "created";
      initial[key].push(process);
    });

    return initial;
  }, [snapshot]);

  const progress = scenario ? ((frame + 1) / scenario.snapshots.length) * 100 : 0;
  const latestEvent = snapshot?.event ?? "Loading lifecycle...";

  return (
    <div className="app-shell">
      <div className="screen-glow screen-glow-left" />
      <div className="screen-glow screen-glow-right" />

      <main className="page">
        <header className="hero panel">
          <div className="hero-copy">
            <p className="eyebrow">Harry OS</p>
            <h1>Process Lifecycle Visualization Tool</h1>
            <p className="lead">
              An interactive operating system project that demonstrates how processes move through creation, ready,
              running, waiting, and terminated states while the scheduler makes decisions in real time.
            </p>

            {project ? (
              <div className="pill-row">
                {project.stack.map((item) => (
                  <span className="pill" key={item}>
                    {item}
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <div className="hero-side panel inset-panel">
            <span className="mini-label">Project Focus</span>
            <h2>{project?.subtitle ?? "Operating system scheduling and state transitions"}</h2>
            <ul className="plain-list">
              {(project?.objectives ?? []).map((objective) => (
                <li key={objective}>{objective}</li>
              ))}
            </ul>
          </div>
        </header>

        {error ? <section className="panel error-banner">{error}</section> : null}

        <section className="overview-grid">
          <article className="panel stat-card">
            <span className="mini-label">Scheduling Policy</span>
            <strong>{scenario?.policy ?? "--"}</strong>
            <p>{scenario?.description ?? "Waiting for scenario data."}</p>
          </article>
          <article className="panel stat-card">
            <span className="mini-label">Context Switches</span>
            <strong>{snapshot?.contextSwitches ?? 0}</strong>
            <p>Counts every scheduler handoff between CPU owners.</p>
          </article>
          <article className="panel stat-card">
            <span className="mini-label">CPU Utilization</span>
            <strong>{scenario ? formatPercent(scenario.summary.cpuUtilization) : "0.0%"}</strong>
            <p>Shows how effectively CPU time is used across the simulation.</p>
          </article>
          <article className="panel stat-card">
            <span className="mini-label">Average Waiting</span>
            <strong>{scenario?.summary.avgWaitingTime ?? 0} ticks</strong>
            <p>Represents time spent in the ready queue before execution.</p>
          </article>
        </section>

        <section className="control-grid">
          <article className="panel control-panel">
            <div className="section-head">
              <div>
                <span className="mini-label">Controls</span>
                <h2>Playback and scheduler configuration</h2>
              </div>
            </div>

            <div className="control-form">
              <label>
                <span>Scenario</span>
                <select value={scenarioId} onChange={(event) => setScenarioId(event.target.value)}>
                  {scenarios.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>Animation speed</span>
                <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
                  <option value={1300}>Slow</option>
                  <option value={900}>Normal</option>
                  <option value={500}>Fast</option>
                </select>
              </label>
            </div>

            <div className="button-row">
              <button type="button" onClick={() => setPlaying((current) => !current)}>
                {playing ? "Pause" : "Play"}
              </button>
              <button type="button" onClick={() => setFrame((current) => Math.max(current - 1, 0))}>
                Step Back
              </button>
              <button
                type="button"
                onClick={() => setFrame((current) => Math.min(current + 1, Math.max((scenario?.snapshots.length ?? 1) - 1, 0)))}
              >
                Step Forward
              </button>
              <button
                type="button"
                onClick={() => {
                  setFrame(0);
                  setPlaying(true);
                }}
              >
                Restart
              </button>
            </div>

            <div className="progress-wrap">
              <div className="progress-bar">
                <span style={{ width: `${progress}%` }} />
              </div>
              <div className="legend-row">
                <span>Tick {snapshot?.time ?? 0}</span>
                <span>
                  {frame + 1}/{scenario?.snapshots.length ?? 0} frames
                </span>
              </div>
            </div>
          </article>

          <article className="panel decision-panel">
            <span className="mini-label">Latest Scheduler Decision</span>
            <h2>{snapshot?.decision ?? "Initializing scheduler..."}</h2>
            <p>{latestEvent}</p>

            <div className="queue-strip">
              <div>
                <span>Ready Queue</span>
                <strong>{snapshot?.readyQueue.join(" -> ") || "Empty"}</strong>
              </div>
              <div>
                <span>Waiting Queue</span>
                <strong>{snapshot?.waitingQueue.join(" -> ") || "Empty"}</strong>
              </div>
              <div>
                <span>CPU Owner</span>
                <strong>{snapshot?.runningProcessId ?? "Idle"}</strong>
              </div>
            </div>
          </article>
        </section>

        <section className="panel">
          <div className="section-head">
            <div>
              <span className="mini-label">Lifecycle Board</span>
              <h2>State transitions across the operating system</h2>
            </div>
          </div>

          <div className="state-grid">
            {stateOrder.map((state) => (
              <article className="state-column" key={state}>
                <header>
                  <span className={`state-dot tone-${getStateTone(state)}`} />
                  <h3>{state.toUpperCase()}</h3>
                  <strong>{groupedStates[state].length}</strong>
                </header>
                <div className="state-stack">
                  {groupedStates[state].map((process) => (
                    <div className="process-card" key={process.id}>
                      <div className="process-top">
                        <strong>{process.name}</strong>
                        <span>P{process.priority}</span>
                      </div>
                      <p>{process.completedCpuTime}/{process.totalCpuTime} CPU ticks completed</p>
                      <small>Arrival {process.arrivalTime} | Waiting {process.waitingTime}</small>
                    </div>
                  ))}
                  {groupedStates[state].length === 0 ? <p className="empty-card">No processes in this state.</p> : null}
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="resource-grid">
          <article className="panel">
            <div className="section-head">
              <div>
                <span className="mini-label">Resource Usage</span>
                <h2>CPU, memory, and I/O pressure</h2>
              </div>
            </div>

            <div className="meter-stack">
              {[
                { label: "CPU", value: snapshot?.resources.cpu ?? 0, tone: "lime" },
                { label: "Memory", value: snapshot?.resources.memory ?? 0, tone: "blue" },
                { label: "I/O", value: snapshot?.resources.io ?? 0, tone: "amber" },
              ].map((resource) => (
                <div className="meter" key={resource.label}>
                  <div className="meter-head">
                    <span>{resource.label}</span>
                    <strong>{resource.value}%</strong>
                  </div>
                  <div className="meter-track">
                    <span className={`meter-fill tone-${resource.tone}`} style={{ width: `${resource.value}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </article>

          <article className="panel">
            <div className="section-head">
              <div>
                <span className="mini-label">Scenario Summary</span>
                <h2>Submission-ready explanation points</h2>
              </div>
            </div>

            <div className="summary-list">
              <div>
                <span>Total execution time</span>
                <strong>{scenario?.summary.totalTime ?? 0} ticks</strong>
              </div>
              <div>
                <span>Average turnaround time</span>
                <strong>{scenario?.summary.avgTurnaroundTime ?? 0} ticks</strong>
              </div>
              <div>
                <span>Quantum</span>
                <strong>{scenario?.quantum ?? "Not used"}</strong>
              </div>
              <div>
                <span>Terminated processes</span>
                <strong>{snapshot?.terminated.length ?? 0}</strong>
              </div>
            </div>
          </article>
        </section>

        <section className="panel">
          <div className="section-head">
            <div>
              <span className="mini-label">Process Table</span>
              <h2>Current scheduler snapshot</h2>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Process</th>
                  <th>State</th>
                  <th>Arrival</th>
                  <th>Priority</th>
                  <th>CPU Progress</th>
                  <th>Waiting Time</th>
                  <th>Turnaround</th>
                </tr>
              </thead>
              <tbody>
                {(snapshot?.processes ?? []).map((process) => (
                  <tr key={process.id}>
                    <td>{process.name}</td>
                    <td>
                      <span className={`badge tone-${getStateTone(process.state)}`}>{process.state}</span>
                    </td>
                    <td>{process.arrivalTime}</td>
                    <td>{process.priority}</td>
                    <td>
                      {process.completedCpuTime}/{process.totalCpuTime}
                    </td>
                    <td>{process.waitingTime}</td>
                    <td>{process.turnaroundTime ?? "--"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
