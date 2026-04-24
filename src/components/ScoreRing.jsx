export default function ScoreRing({ score, decision }) {
  const circumference = 2 * Math.PI * 54;
  const progress = circumference - (score / 100) * circumference;
  const color =
    decision === "BUY" ? "#8bffb7" : decision === "WAIT" ? "#facc15" : "#fb7185";

  return (
    <div className="relative flex h-40 w-40 items-center justify-center">
      <svg viewBox="0 0 140 140" className="h-full w-full -rotate-90">
        <circle cx="70" cy="70" r="54" stroke="rgba(255,255,255,0.12)" strokeWidth="12" fill="none" />
        <circle
          cx="70"
          cy="70"
          r="54"
          stroke={color}
          strokeWidth="12"
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={progress}
        />
      </svg>
      <div className="absolute text-center">
        <div className="font-display text-4xl font-bold">{score}</div>
        <div className="text-xs uppercase tracking-[0.28em] text-slate">Deal Score</div>
      </div>
    </div>
  );
}
