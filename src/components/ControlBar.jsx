import { useState } from "react";

export default function ControlBar({
  overview,
  taskSummary,
  latestRun,
  onRunPerformanceTest,
  onGracefulShutdown,
  busy,
}) {
  const [count, setCount] = useState(500);

  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Operations</p>
          <h2>Stress, drain, and inspect the pool</h2>
        </div>
      </div>

      <div className="control-stack">
        <div className="info-strip">
          <div>
            <span>Utilization</span>
            <strong>{overview.threadUtilization}%</strong>
          </div>
          <div>
            <span>Running tasks</span>
            <strong>{taskSummary.running}</strong>
          </div>
          <div>
            <span>Queued or retrying</span>
            <strong>{taskSummary.queued}</strong>
          </div>
          <div>
            <span>Total retries</span>
            <strong>{overview.retries}</strong>
          </div>
        </div>

        <div className="performance-box">
          <label>
            <span>Performance test size</span>
            <input
              type="number"
              min="100"
              max="1000"
              step="50"
              value={count}
              onChange={(event) => setCount(Number(event.target.value))}
              disabled={busy}
            />
          </label>
          <button className="primary-button" type="button" onClick={() => onRunPerformanceTest(count)} disabled={busy}>
            Simulate burst workload
          </button>
        </div>

        <div className="run-summary">
          <div>
            <span>Latest benchmark</span>
            <strong>{latestRun ? `${latestRun.count} tasks` : "None yet"}</strong>
          </div>
          <div>
            <span>Sequential baseline</span>
            <strong>{latestRun ? `${latestRun.baselineSequentialMs}ms` : "--"}</strong>
          </div>
          <div>
            <span>Concurrent elapsed</span>
            <strong>{latestRun?.actualConcurrentMs ? `${latestRun.actualConcurrentMs}ms` : "Running..."}</strong>
          </div>
          <div>
            <span>Observed speedup</span>
            <strong>{latestRun?.speedup ? `${latestRun.speedup}x` : "--"}</strong>
          </div>
        </div>

        <button className="danger-button" type="button" onClick={onGracefulShutdown}>
          Trigger graceful shutdown
        </button>
      </div>
    </section>
  );
}
