export default function StatCard({ label, value, detail, accent = "cyan" }) {
  return (
    <article className={`panel stat-card accent-${accent}`}>
      <span className="label">{label}</span>
      <strong className="value">{value}</strong>
      <p className="detail">{detail}</p>
    </article>
  );
}
