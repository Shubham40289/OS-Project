import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

function QueueBreakdown({ overview }) {
  const data = [
    { name: "High", value: overview.queueBreakdown.high },
    { name: "Medium", value: overview.queueBreakdown.medium },
    { name: "Low", value: overview.queueBreakdown.low },
  ];

  return (
    <div className="chart-card">
      <div className="chart-header">
        <h3>Priority pressure</h3>
        <span>Queue composition</span>
      </div>
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data}>
          <CartesianGrid stroke="rgba(148, 163, 184, 0.12)" vertical={false} />
          <XAxis dataKey="name" stroke="#94a3b8" />
          <YAxis stroke="#94a3b8" allowDecimals={false} />
          <Tooltip />
          <Bar dataKey="value" fill="#f59e0b" radius={[8, 8, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function OverviewCharts({ overview, history, performanceRuns }) {
  const benchmarkData = performanceRuns
    .slice()
    .reverse()
    .map((run) => ({
      name: run.count,
      Sequential: run.baselineSequentialMs,
      Concurrent: run.actualConcurrentMs ?? 0,
    }));

  return (
    <section className="chart-grid">
      <div className="panel chart-card wide">
        <div className="chart-header">
          <h3>Throughput vs queue growth</h3>
          <span>1-second rolling system samples</span>
        </div>
        <ResponsiveContainer width="100%" height={280}>
          <LineChart data={history}>
            <CartesianGrid stroke="rgba(148, 163, 184, 0.12)" vertical={false} />
            <XAxis dataKey="timestamp" stroke="#94a3b8" />
            <YAxis yAxisId="left" stroke="#94a3b8" allowDecimals={false} />
            <YAxis yAxisId="right" orientation="right" stroke="#94a3b8" allowDecimals={false} />
            <Tooltip />
            <Line yAxisId="left" type="monotone" dataKey="throughput" stroke="#2dd4bf" strokeWidth={3} dot={false} />
            <Line yAxisId="right" type="monotone" dataKey="queueSize" stroke="#f59e0b" strokeWidth={3} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="panel chart-card">
        <div className="chart-header">
          <h3>Thread utilization</h3>
          <span>Pool saturation trend</span>
        </div>
        <ResponsiveContainer width="100%" height={280}>
          <AreaChart data={history}>
            <defs>
              <linearGradient id="utilizationFill" x1="0" x2="0" y1="0" y2="1">
                <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.6} />
                <stop offset="95%" stopColor="#38bdf8" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="rgba(148, 163, 184, 0.12)" vertical={false} />
            <XAxis dataKey="timestamp" stroke="#94a3b8" />
            <YAxis stroke="#94a3b8" unit="%" />
            <Tooltip />
            <Area type="monotone" dataKey="utilization" stroke="#38bdf8" fill="url(#utilizationFill)" strokeWidth={3} />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="panel chart-card">
        <QueueBreakdown overview={overview} />
      </div>

      <div className="panel chart-card">
        <div className="chart-header">
          <h3>Benchmark comparison</h3>
          <span>Burst test sequential vs pooled execution</span>
        </div>
        <ResponsiveContainer width="100%" height={220}>
          <BarChart data={benchmarkData}>
            <CartesianGrid stroke="rgba(148, 163, 184, 0.12)" vertical={false} />
            <XAxis dataKey="name" stroke="#94a3b8" />
            <YAxis stroke="#94a3b8" />
            <Tooltip />
            <Bar dataKey="Sequential" fill="#64748b" radius={[8, 8, 0, 0]} />
            <Bar dataKey="Concurrent" fill="#22c55e" radius={[8, 8, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
