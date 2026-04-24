function canCancel(status) {
  return ["QUEUED", "ASSIGNED", "RUNNING", "RETRYING"].includes(status);
}

export default function TaskTable({ tasks, onCancel }) {
  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Task Ledger</p>
          <h2>Queue, execution, retry, and completion states</h2>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Task</th>
              <th>Priority</th>
              <th>Status</th>
              <th>Thread</th>
              <th>Execution</th>
              <th>Attempt</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((task) => (
              <tr key={task.id}>
                <td>
                  <strong>{task.name}</strong>
                  <span>{task.id}</span>
                </td>
                <td>{task.priority}</td>
                <td>{task.status}</td>
                <td>{task.threadId || "--"}</td>
                <td>{task.executionTime}ms</td>
                <td>
                  {task.attempt}/{task.maxRetries + 1}
                </td>
                <td>
                  <button
                    className="ghost-button"
                    type="button"
                    onClick={() => onCancel(task.id)}
                    disabled={!canCancel(task.status)}
                  >
                    Cancel
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
