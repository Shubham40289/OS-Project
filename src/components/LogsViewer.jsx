export default function LogsViewer({ logs }) {
  return (
    <section className="panel">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Runtime Logs</p>
          <h2>Execution, scheduling, and fault traces</h2>
        </div>
      </div>

      <div className="logs-list">
        {logs.map((entry) => (
          <article key={entry.id} className={`log-row log-${entry.level}`}>
            <div>
              <span>{entry.timestamp}</span>
              <strong>{entry.level.toUpperCase()}</strong>
            </div>
            <p>{entry.message}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
