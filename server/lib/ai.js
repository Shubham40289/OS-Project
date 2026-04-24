import OpenAI from "openai";

const fallbackReasons = {
  BUY: "Buyable if you can enforce discipline on price and financing.",
  WAIT: "Interesting asset, weak urgency. Let the basis improve or let the market prove you wrong.",
  AVOID: "The downside is too easy to imagine and the upside needs too much optimism.",
};

function parseJson(text) {
  const cleaned = text.trim().replace(/^```json\s*/i, "").replace(/```$/i, "");
  return JSON.parse(cleaned);
}

function buildFallbackDecision(analysis) {
  const { summary, metrics } = analysis;

  return {
    verdict: metrics.decision,
    confidence: metrics.dealScore >= 78 ? "high" : metrics.dealScore >= 60 ? "medium" : "guarded",
    headline: fallbackReasons[metrics.decision],
    reasoning: [
      `Deal score is ${metrics.dealScore}/100 with ${summary.rentalYield}% gross yield and ${summary.capRate}% cap rate.`,
      summary.priceGapPct >= 0
        ? `Entry sits ${summary.priceGapPct}% below modeled market value, which gives the thesis room to survive mistakes.`
        : `Entry sits ${Math.abs(summary.priceGapPct)}% above modeled market value, which makes the timing and financing burden heavier.`,
      `Market timing engine says "${summary.timing.stance}" because ${summary.timing.rationale.toLowerCase()}`,
    ],
    pros: [
      summary.priceGapPct >= 0 ? "Basis has some protection." : "Location demand may still support long-term occupancy.",
      `Cash-on-cash return is modeled at ${summary.cashOnCashReturn}%.`,
      summary.marketNarrative,
    ],
    cons: [
      ...summary.riskFlags,
      `Behavioral risk is ${summary.bias.level.toLowerCase()}.`,
      "This is a decision engine, not a replacement for inspections, title work, or local comps.",
    ],
    brutalTruth:
      metrics.decision === "BUY"
        ? "A good deal can still become bad if you pay retail and finance it lazily."
        : metrics.decision === "WAIT"
          ? "You do not get paid for being interested. You get paid for being right on basis."
          : "Passing is not weakness. Forced conviction is how mediocre deals become expensive lessons.",
    questionsToAskSeller: [
      "Why is the seller exiting now?",
      "What rent comps support the underwriting?",
      "Which repairs or deferred maintenance are being hidden in plain sight?",
    ],
    hiddenUpside:
      summary.alternative
        ? `This asset only works if you beat the ask. Otherwise ${summary.alternative.location} may offer cleaner economics.`
        : "Hidden upside depends on negotiating below modeled value.",
  };
}

async function callOpenAI({ instructions, payload }) {
  const apiKey = process.env.OPENAI_API_KEY;

  if (!apiKey) {
    throw new Error("OPENAI_API_KEY missing");
  }

  const client = new OpenAI({ apiKey });
  const response = await client.responses.create({
    model: process.env.OPENAI_MODEL || "gpt-5-mini",
    reasoning: { effort: "medium" },
    text: { format: { type: "text" } },
    instructions,
    input: JSON.stringify(payload),
  });

  return response.output_text;
}

export async function generateInvestmentDecision(analysis) {
  try {
    const text = await callOpenAI({
      instructions: [
        "You are a brutally honest real estate investment advisor.",
        "Return strict JSON with keys verdict, confidence, headline, reasoning, pros, cons, brutalTruth, questionsToAskSeller, hiddenUpside.",
        "verdict must be BUY, WAIT, or AVOID.",
        "confidence must be one of high, medium, guarded.",
        "reasoning, pros, cons, and questionsToAskSeller must be arrays of concise strings.",
        "Tone: direct, clinical, investor-grade, no hype.",
      ].join(" "),
      payload: analysis,
    });

    return parseJson(text);
  } catch {
    return buildFallbackDecision(analysis);
  }
}

export async function generateChatResponse({ question, analysis, history = [] }) {
  const fallback = {
    stance: analysis.metrics.decision,
    answer:
      analysis.metrics.decision === "BUY"
        ? "Yes, but only if you can buy below the emotional price and stay disciplined on leverage."
        : analysis.metrics.decision === "WAIT"
          ? "Not yet. The thesis is real, but the margin of safety is not compelling enough today."
          : "No. Capital preservation is the smarter move here.",
    bullets: [
      `Decision engine says ${analysis.metrics.decision} with a ${analysis.metrics.dealScore}/100 score.`,
      `The main weakness is ${analysis.summary.risks[0].name.toLowerCase()}.`,
      `The best next move is ${analysis.summary.timing.stance.toLowerCase()}.`,
    ],
    alternative: analysis.summary.alternative
      ? `Consider ${analysis.summary.alternative.location} for a cleaner risk/reward profile.`
      : "Look for a similar asset with a lower basis or stronger yield.",
  };

  try {
    const text = await callOpenAI({
      instructions: [
        "You are an expert real estate investor giving direct advice to another investor.",
        "Return strict JSON with keys stance, answer, bullets, alternative.",
        "stance must be BUY, WAIT, or AVOID.",
        "bullets must be an array of exactly 3 short strings.",
        "Tone: blunt, useful, non-salesy.",
      ].join(" "),
      payload: {
        question,
        analysis,
        history,
      },
    });

    return parseJson(text);
  } catch {
    return fallback;
  }
}
