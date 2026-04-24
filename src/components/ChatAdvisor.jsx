import { useState } from "react";

const promptSuggestions = [
  "Should I buy this property?",
  "Should I buy now or wait 12 months?",
  "What is the smartest negotiation strategy here?",
  "What would make you avoid this deal entirely?",
];

function stanceTone(stance) {
  if (stance === "BUY") return "text-emerald-200";
  if (stance === "WAIT") return "text-amber-200";
  return "text-rose-200";
}

export default function ChatAdvisor({ analysis }) {
  const [question, setQuestion] = useState(promptSuggestions[0]);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleAsk(event) {
    event.preventDefault();

    if (!analysis || !question.trim()) {
      return;
    }

    const userMessage = { role: "user", text: question.trim() };
    const nextHistory = [...messages, userMessage];
    setMessages(nextHistory);
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: question.trim(),
          analysis,
          history: nextHistory,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Advisor failed");
      }

      setMessages((current) => [
        ...current,
        {
          role: "assistant",
          text: data.answer,
          bullets: data.bullets,
          alternative: data.alternative,
          stance: data.stance,
        },
      ]);
      setQuestion("");
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="glass-panel p-5">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-slate">AI chat advisor</p>
          <h3 className="font-display text-2xl">Ask the uncomfortable question</h3>
        </div>
        <div className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate">
          Investor mode
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {promptSuggestions.map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            onClick={() => setQuestion(suggestion)}
            className="rounded-full border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate transition hover:border-white/30 hover:text-white"
          >
            {suggestion}
          </button>
        ))}
      </div>

      <div className="mb-4 max-h-[28rem] space-y-3 overflow-y-auto rounded-2xl border border-white/10 bg-black/20 p-4">
        {messages.length === 0 && (
          <div className="text-sm leading-6 text-slate">
            Ask for buy/wait timing, negotiation tactics, regret risk, or the one assumption most likely to break
            the deal.
          </div>
        )}

        {messages.map((message, index) => (
          <article
            key={`${message.role}-${index}`}
            className={`rounded-2xl p-4 ${
              message.role === "user" ? "ml-8 bg-white/8" : "mr-8 bg-emerald-500/10"
            }`}
          >
            <div className="mb-2 flex items-center justify-between gap-3">
              <p className="text-xs uppercase tracking-[0.26em] text-slate">{message.role}</p>
              {message.stance ? <span className={`text-xs font-semibold ${stanceTone(message.stance)}`}>{message.stance}</span> : null}
            </div>
            <p className="text-sm leading-6 text-white">{message.text}</p>
            {message.bullets?.length ? (
              <ul className="mt-3 space-y-2 text-sm text-slate">
                {message.bullets.map((bullet) => (
                  <li key={bullet}>• {bullet}</li>
                ))}
              </ul>
            ) : null}
            {message.alternative ? (
              <p className="mt-3 text-sm text-amber-200">Alternative: {message.alternative}</p>
            ) : null}
          </article>
        ))}
      </div>

      <form onSubmit={handleAsk} className="space-y-3">
        <textarea
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          rows={3}
          className="w-full rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white outline-none transition focus:border-emerald-300/70"
          placeholder="Should I buy this property?"
        />
        {error ? <p className="text-sm text-rose-300">{error}</p> : null}
        <button
          type="submit"
          disabled={loading || !analysis}
          className="rounded-full bg-white px-5 py-3 text-sm font-semibold text-ink transition hover:bg-emerald-200 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "Thinking like an investor..." : "Ask advisor"}
        </button>
      </form>
    </section>
  );
}
