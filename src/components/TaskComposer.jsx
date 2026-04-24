import { useState } from "react";

const initialTask = {
  name: "",
  priority: "medium",
  executionTime: 1600,
  timeoutMs: 3500,
  maxRetries: 1,
  failureRate: 0.08,
};

export default function TaskComposer({ onSubmit, disabled }) {
  const [task, setTask] = useState(initialTask);

  function update(field, value) {
    setTask((current) => ({ ...current, [field]: value }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    await onSubmit(task);
    setTask((current) => ({ ...initialTask, priority: current.priority }));
  }

  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Task Intake</p>
          <h2>Submit a scheduled workload</h2>
        </div>
      </div>

      <form className="task-form" onSubmit={handleSubmit}>
        <label>
          <span>Task name</span>
          <input
            value={task.name}
            onChange={(event) => update("name", event.target.value)}
            placeholder="Image transcoding"
            disabled={disabled}
          />
        </label>

        <div className="form-row">
          <label>
            <span>Priority</span>
            <select value={task.priority} onChange={(event) => update("priority", event.target.value)} disabled={disabled}>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </label>

          <label>
            <span>Execution time (ms)</span>
            <input
              type="number"
              min="200"
              max="15000"
              step="100"
              value={task.executionTime}
              onChange={(event) => update("executionTime", Number(event.target.value))}
              disabled={disabled}
            />
          </label>
        </div>

        <div className="form-row">
          <label>
            <span>Timeout (ms)</span>
            <input
              type="number"
              min="0"
              max="20000"
              step="100"
              value={task.timeoutMs}
              onChange={(event) => update("timeoutMs", Number(event.target.value))}
              disabled={disabled}
            />
          </label>

          <label>
            <span>Max retries</span>
            <input
              type="number"
              min="0"
              max="4"
              value={task.maxRetries}
              onChange={(event) => update("maxRetries", Number(event.target.value))}
              disabled={disabled}
            />
          </label>
        </div>

        <label>
          <span>Failure rate</span>
          <input
            type="range"
            min="0"
            max="0.5"
            step="0.01"
            value={task.failureRate}
            onChange={(event) => update("failureRate", Number(event.target.value))}
            disabled={disabled}
          />
          <small>{Math.round(task.failureRate * 100)}% simulated fault chance per run</small>
        </label>

        <button className="primary-button" type="submit" disabled={disabled}>
          Enqueue task
        </button>
      </form>
    </section>
  );
}
