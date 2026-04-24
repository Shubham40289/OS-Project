function stateTone(state) {
  if (state === "RUNNING") return "running";
  if (state === "WAITING") return "waiting";
  if (state === "TERMINATED") return "terminated";
  return "idle";
}

export default function ThreadActivityGrid({ threads }) {
  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Thread Activity</p>
          <h2>Worker lifecycle monitor</h2>
        </div>
      </div>

      <div className="thread-grid">
        {threads.map((thread) => (
          <article key={thread.id} className={`thread-card ${stateTone(thread.state)}`}>
            <div className="thread-card-head">
              <strong>{thread.id}</strong>
              <span>{thread.state}</span>
            </div>
            <p>{thread.currentTaskName || "Awaiting dispatch"}</p>
            <div className="progress-bar">
              <span style={{ width: `${thread.progress}%` }} />
            </div>
            <div className="thread-meta">
              <span>Task</span>
              <strong>{thread.currentTaskId || "None"}</strong>
            </div>
            <div className="thread-meta">
              <span>Reserved</span>
              <strong>{thread.reservedTasks}</strong>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
