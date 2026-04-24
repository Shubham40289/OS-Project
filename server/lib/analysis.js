import marketData from "../data/marketData.json" with { type: "json" };

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

const personaAdjustments = {
  conservative: {
    scoreBias: -4,
    buyThreshold: 74,
    waitThreshold: 58,
    riskWeight: 1.25,
    premiumTolerance: 0.99,
  },
  aggressive: {
    scoreBias: 4,
    buyThreshold: 64,
    waitThreshold: 48,
    riskWeight: 0.9,
    premiumTolerance: 1.03,
  },
  "rental-focused": {
    scoreBias: 1,
    buyThreshold: 69,
    waitThreshold: 53,
    riskWeight: 1.05,
    premiumTolerance: 1.0,
  },
};

const emotionalKeywords = [
  "love",
  "dream",
  "perfect",
  "obsessed",
  "must have",
  "forever",
  "feels right",
  "won't last",
  "once in a lifetime",
  "everyone wants",
  "fomo",
];

function titleCase(value = "") {
  return value
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

function estimateSqft(price, propertyType) {
  const defaults = {
    Condo: 960,
    Townhouse: 1380,
    "Single Family": 1880,
    Duplex: 2200,
  };

  const assumed = defaults[propertyType] ?? 1450;
  const priceAdjusted = clamp(price / 345, 825, 2900);
  return Math.round((assumed * 0.58 + priceAdjusted * 0.42) / 25) * 25;
}

function getMarketSnapshot(city, area, propertyType) {
  const cleanCity = titleCase(city);
  const cleanArea = titleCase(area);
  const cleanType = titleCase(propertyType);

  const directMatch = marketData.find(
    (entry) =>
      entry.city === cleanCity &&
      entry.area === cleanArea &&
      entry.propertyType === cleanType,
  );

  if (directMatch) {
    return directMatch;
  }

  const cityTypeMatch = marketData.find(
    (entry) => entry.city === cleanCity && entry.propertyType === cleanType,
  );

  if (cityTypeMatch) {
    return cityTypeMatch;
  }

  const cityMatch = marketData.find((entry) => entry.city === cleanCity);
  return cityMatch ?? marketData[0];
}

function amortizedPayment(principal, annualRate, years) {
  const monthlyRate = annualRate / 12;
  const months = years * 12;

  if (monthlyRate === 0) {
    return principal / months;
  }

  return (
    (principal * monthlyRate * (1 + monthlyRate) ** months) /
    ((1 + monthlyRate) ** months - 1)
  );
}

function makeDecision(score, persona) {
  const settings = personaAdjustments[persona] ?? personaAdjustments.conservative;

  if (score >= settings.buyThreshold) {
    return "BUY";
  }

  if (score >= settings.waitThreshold) {
    return "WAIT";
  }

  return "AVOID";
}

function scenarioText(name, delta) {
  if (name === "Rate shock") {
    return `If rates rise by 2%, leveraged ROI moves ${delta}.`;
  }

  if (name === "Price reset") {
    return `If the market drops 10%, your year-one return moves ${delta}.`;
  }

  if (name === "Rent softness") {
    return `If rent slips 8%, the cash engine moves ${delta}.`;
  }

  return `If vacancy hits 10%, the downside moves ${delta}.`;
}

function toneFromScore(score) {
  if (score >= 68) return "good";
  if (score >= 48) return "warn";
  return "bad";
}

function detectBias(notes) {
  const cleanNotes = (notes ?? "").trim();

  if (!cleanNotes) {
    return {
      level: "Low",
      summary: "No emotional bias detected from the investor notes.",
      warnings: [],
    };
  }

  const matches = emotionalKeywords.filter((keyword) =>
    cleanNotes.toLowerCase().includes(keyword),
  );

  const level = matches.length >= 3 ? "High" : matches.length >= 1 ? "Medium" : "Low";

  const warnings =
    level === "Low"
      ? []
      : [
          "Your notes contain emotional language that can justify overpaying.",
          "This deal should survive a spreadsheet before it earns conviction.",
          "If you would still buy it after a 10% price drop scenario, the thesis is more honest.",
        ];

  return {
    level,
    summary:
      level === "Low"
        ? "Your notes read rationally."
        : `Bias detector flagged ${matches.join(", ")} as emotion-heavy signals.`,
    warnings,
  };
}

function buildNegotiationPlan({ price, marketValue, decision, priceGapPct, snapshot }) {
  const marketValueDiscount = priceGapPct >= 0 ? 0.05 : 0.08;
  const targetBuyPrice = Math.min(price, Math.round(marketValue * (1 - marketValueDiscount)));
  const stretchBuyPrice = Math.min(
    Math.max(targetBuyPrice, price),
    Math.round(marketValue * 0.98),
  );
  const walkAwayPrice = Math.max(
    price,
    Math.round(marketValue * (decision === "BUY" ? 1.02 : 0.99)),
  );
  const askCut = Math.max(0, price - targetBuyPrice);

  return {
    targetBuyPrice,
    stretchBuyPrice,
    walkAwayPrice,
    savingsVsAsk: askCut,
    strategy: [
      `Anchor on modeled value around ${Math.round(marketValue).toLocaleString("en-US")} and cite rent-to-price compression.`,
      `Use ${snapshot.riskFlags[0]} as a concession lever when pushing for credits or a lower basis.`,
      decision === "BUY"
        ? "Buy only if the seller gives you enough basis to protect the upside."
        : "Do not negotiate against yourself. If the seller resists, leave the deal alone.",
    ],
  };
}

function buildTimingView({ dealScore, priceGapPct, snapshot, decision }) {
  if (decision === "BUY" && priceGapPct >= 3 && snapshot.marketHeat < 90) {
    return {
      stance: "Buy now",
      rationale: "You have enough margin of safety today. Waiting risks missing the price, not improving it.",
    };
  }

  if (decision === "WAIT") {
    return {
      stance: "Wait for basis",
      rationale: "The idea is credible, but the entry price does not yet force action. Let the seller or the market move first.",
    };
  }

  return {
    stance: "Wait or walk",
    rationale: "Timing does not rescue a weak basis. A better market entry will not fix a structurally mediocre deal.",
  };
}

function buildRegretView({ decision, priceGapPct, growthOutlook, bias }) {
  if (decision === "BUY") {
    return {
      verdict: "You are more likely to regret missing this than buying it, provided you protect the entry price.",
      risk: bias.level === "High" ? "Emotion is the main regret risk, not the math." : "Execution and overpaying are the main regret risks.",
    };
  }

  if (decision === "WAIT") {
    return {
      verdict: "Five-year regret depends on whether the basis improves. Patience is cheaper than overpaying.",
      risk:
        priceGapPct < 0
          ? "If values keep climbing above a weak entry, delay may sting less than buying badly."
          : `If ${growthOutlook}% growth persists, waiting too long could cost you upside.`,
    };
  }

  return {
    verdict: "You will regret forcing this deal more than passing on it.",
    risk: "Weak margin of safety creates long, expensive regret.",
  };
}

function pickAlternative(currentSnapshot, persona) {
  const ranked = [...marketData]
    .map((entry) => {
      const inferredPrice =
        entry.avgPricePerSqft *
        (entry.propertyType === "Condo"
          ? 950
          : entry.propertyType === "Townhouse"
            ? 1350
            : entry.propertyType === "Duplex"
              ? 2200
              : 1850);
      const rentalYield = ((entry.avgRent * 12) / inferredPrice) * 100;
      const score =
        entry.growthOutlook * 5 +
        entry.marketHeat * 0.2 +
        entry.liquidity * 0.18 +
        rentalYield * (persona === "rental-focused" ? 6 : 4) -
        entry.vacancyRisk * 5;

      return { ...entry, score: Math.round(score) };
    })
    .filter((entry) => !(entry.city === currentSnapshot.city && entry.area === currentSnapshot.area))
    .sort((left, right) => right.score - left.score);

  const best = ranked[0];

  return best
    ? {
        location: `${best.area}, ${best.city}`,
        propertyType: best.propertyType,
        why: best.narrative,
      }
    : null;
}

export function analyzeProperty(input) {
  const {
    city,
    area,
    price,
    expectedRent,
    propertyType,
    persona = "conservative",
    notes = "",
  } = input;

  const numericPrice = Number(price);
  const numericRent = Number(expectedRent);
  const cleanType = titleCase(propertyType);
  const snapshot = getMarketSnapshot(city, area, cleanType);
  const sqft = estimateSqft(numericPrice, cleanType);
  const marketValue = sqft * snapshot.avgPricePerSqft;
  const priceGapPct = ((marketValue - numericPrice) / marketValue) * 100;
  const annualRent = numericRent * 12;
  const rentVsMarketPct = ((numericRent - snapshot.avgRent) / snapshot.avgRent) * 100;
  const rentalYield = (annualRent / numericPrice) * 100;
  const hoaAndMaintenance = cleanType === "Condo" ? 6400 : cleanType === "Duplex" ? 5400 : 4200;
  const taxesAndInsurance = numericPrice * (snapshot.city === "Miami" ? 0.017 : 0.014);
  const managementAndVacancy = annualRent * 0.12;
  const annualCosts = hoaAndMaintenance + taxesAndInsurance + managementAndVacancy;
  const appreciationRate = snapshot.growthOutlook / 100;
  const annualAppreciation = numericPrice * appreciationRate;
  const netOperatingIncome = annualRent - annualCosts;
  const capRate = (netOperatingIncome / numericPrice) * 100;
  const annualReturn = netOperatingIncome + annualAppreciation;
  const annualReturnPct = (annualReturn / numericPrice) * 100;
  const paybackYears = netOperatingIncome > 0 ? numericPrice / netOperatingIncome : null;

  const loanAmount = numericPrice * 0.7;
  const downPayment = numericPrice * 0.3;
  const baseMortgageRate = 0.068;
  const baseMortgageAnnual = amortizedPayment(loanAmount, baseMortgageRate, 30) * 12;
  const leveragedCashFlow = netOperatingIncome - baseMortgageAnnual;
  const cashOnCashReturn = (leveragedCashFlow / downPayment) * 100;
  const dscr = baseMortgageAnnual > 0 ? netOperatingIncome / baseMortgageAnnual : 0;

  const priceScore = clamp(56 + priceGapPct * 2.7, 0, 100);
  const yieldScore = clamp((rentalYield / 8.2) * 100, 0, 100);
  const growthScore = clamp(snapshot.growthOutlook * 10.4, 0, 100);
  const resilienceScore = clamp(dscr * 52 + snapshot.liquidity * 0.42 - snapshot.vacancyRisk * 5, 0, 100);
  const riskPenalty =
    snapshot.vacancyRisk * 7 +
    (100 - snapshot.liquidity) * 0.36 +
    (snapshot.riskFlags.length - 1) * 5 +
    (priceGapPct < 0 ? Math.abs(priceGapPct) * 0.85 : 0);
  const riskScore = clamp(100 - riskPenalty, 8, 100);

  const personaConfig = personaAdjustments[persona] ?? personaAdjustments.conservative;
  const weightedScore =
    priceScore * 0.3 +
    yieldScore * (persona === "rental-focused" ? 0.32 : 0.22) +
    growthScore * (persona === "aggressive" ? 0.27 : 0.23) +
    resilienceScore * 0.15 +
    riskScore * (persona === "aggressive" ? 0.1 : 0.1 * personaConfig.riskWeight);
  const dealScore = clamp(Math.round(weightedScore + personaConfig.scoreBias), 0, 100);
  const decision = makeDecision(dealScore, persona);
  const bias = detectBias(notes);
  const baseScenarioRoi = annualReturnPct;

  const rawScenarios = [
    {
      name: "Base case",
      assumption: `${snapshot.growthOutlook.toFixed(1)}% annual appreciation with stabilized rent`,
      roi: annualReturnPct,
      cashFlow: leveragedCashFlow,
      summary: "The thesis only works if occupancy stays normal and your operating costs do not drift.",
    },
    {
      name: "Rate shock",
      assumption: "Mortgage rate rises from 6.8% to 8.8%",
      roi:
        ((netOperatingIncome - amortizedPayment(loanAmount, 0.088, 30) * 12 + annualAppreciation) /
          numericPrice) *
        100,
      cashFlow: netOperatingIncome - amortizedPayment(loanAmount, 0.088, 30) * 12,
      summary: "Thin deals break when cheap leverage disappears.",
    },
    {
      name: "Price reset",
      assumption: "Market reprices 10% in year one",
      roi: ((annualReturn - numericPrice * 0.1) / numericPrice) * 100,
      cashFlow: leveragedCashFlow,
      summary: "This is the regret scenario if your timing is wrong.",
    },
    {
      name: "Rent softness",
      assumption: "Rent slips 8% due to supply or weaker tenant demand",
      roi:
        (((annualRent * 0.92 - annualCosts) + annualAppreciation) / numericPrice) *
        100,
      cashFlow: annualRent * 0.92 - annualCosts - baseMortgageAnnual,
      summary: "A healthy deal should survive one bad leasing cycle.",
    },
    {
      name: "Vacancy spike",
      assumption: "Occupancy falls to 90% for a year",
      roi:
        (((annualRent * 0.9 - annualCosts) + annualAppreciation) / numericPrice) *
        100,
      cashFlow: annualRent * 0.9 - annualCosts - baseMortgageAnnual,
      summary: "This tests how quickly cash flow turns from patience into pain.",
    },
  ];

  const scenarios = rawScenarios.map((scenario) => {
    const delta = Number((scenario.roi - baseScenarioRoi).toFixed(1));
    const formattedDelta = `${delta >= 0 ? "+" : ""}${delta.toFixed(1)} pts`;

    return {
      ...scenario,
      roi: Number(scenario.roi.toFixed(1)),
      cashFlow: Math.round(scenario.cashFlow),
      deltaFromBase: delta,
      impact: scenarioText(scenario.name, formattedDelta),
    };
  });

  const yearForecast = Array.from({ length: 5 }, (_, index) => {
    const year = index + 1;
    const baseValue = numericPrice * (1 + appreciationRate) ** year;
    const cumulativeCashFlow = leveragedCashFlow * year;

    return {
      year: `Y${year}`,
      bear: Math.round(baseValue * 0.87),
      base: Math.round(baseValue),
      bull: Math.round(baseValue * 1.13),
      cumulativeCashFlow: Math.round(cumulativeCashFlow),
    };
  });

  const risks = [
    {
      name: "Pricing risk",
      level: priceGapPct < -7 ? "High" : priceGapPct < -2 ? "Medium" : "Low",
      detail:
        priceGapPct >= 0
          ? `You are buying ${priceGapPct.toFixed(1)}% below modeled market value.`
          : `You are paying ${Math.abs(priceGapPct).toFixed(1)}% above modeled market value.`,
    },
    {
      name: "Income fragility",
      level: dscr < 1.15 ? "High" : dscr < 1.3 ? "Medium" : "Low",
      detail: `Debt coverage ratio is ${dscr.toFixed(2)}x. Anything near 1.0x leaves little room for mistakes.`,
    },
    {
      name: "Local market risk",
      level: snapshot.vacancyRisk > 5 ? "High" : snapshot.vacancyRisk > 4 ? "Medium" : "Low",
      detail: `${snapshot.riskFlags.join(", ")}.`,
    },
    {
      name: "Behavioral risk",
      level: bias.level,
      detail:
        bias.level === "Low"
          ? "Investor notes look rational."
          : "The narrative may be getting stronger than the numbers.",
    },
  ];

  const negotiation = buildNegotiationPlan({
    price: numericPrice,
    marketValue,
    decision,
    priceGapPct,
    snapshot,
  });
  const timing = buildTimingView({ dealScore, priceGapPct, snapshot, decision });
  const regret = buildRegretView({
    decision,
    priceGapPct,
    growthOutlook: snapshot.growthOutlook,
    bias,
  });
  const alternative = pickAlternative(snapshot, persona);

  const summary = {
    location: `${titleCase(area)}, ${titleCase(city)}`,
    propertyType: cleanType,
    askPrice: numericPrice,
    estimatedMarketValue: Math.round(marketValue),
    marketNarrative: snapshot.narrative,
    priceGapPct: Number(priceGapPct.toFixed(1)),
    rentVsMarketPct: Number(rentVsMarketPct.toFixed(1)),
    rentalYield: Number(rentalYield.toFixed(1)),
    annualReturnPct: Number(annualReturnPct.toFixed(1)),
    cashOnCashReturn: Number(cashOnCashReturn.toFixed(1)),
    paybackYears: paybackYears ? Number(paybackYears.toFixed(1)) : null,
    capRate: Number(capRate.toFixed(1)),
    dscr: Number(dscr.toFixed(2)),
    growthOutlook: snapshot.growthOutlook,
    liquidity: snapshot.liquidity,
    marketHeat: snapshot.marketHeat,
    riskFlags: snapshot.riskFlags,
    risks,
    scenarios,
    yearForecast,
    decision,
    dealScore,
    bias,
    timing,
    regret,
    negotiation,
    alternative,
  };

  return {
    input: {
      city: titleCase(city),
      area: titleCase(area),
      propertyType: cleanType,
      price: numericPrice,
      expectedRent: numericRent,
      persona,
      notes,
    },
    scoreBreakdown: [
      {
        label: "Price vs market",
        score: Math.round(priceScore),
        tone: toneFromScore(priceScore),
        detail: priceGapPct >= 0 ? "Below model" : "Above model",
      },
      {
        label: "Rental yield",
        score: Math.round(yieldScore),
        tone: toneFromScore(yieldScore),
        detail: `${rentalYield.toFixed(1)}% gross yield`,
      },
      {
        label: "Growth potential",
        score: Math.round(growthScore),
        tone: toneFromScore(growthScore),
        detail: `${snapshot.growthOutlook.toFixed(1)}% outlook`,
      },
      {
        label: "Financing resilience",
        score: Math.round(resilienceScore),
        tone: toneFromScore(resilienceScore),
        detail: `DSCR ${dscr.toFixed(2)}x`,
      },
      {
        label: "Risk control",
        score: Math.round(riskScore),
        tone: toneFromScore(riskScore),
        detail: `${bias.level} bias / ${snapshot.vacancyRisk.toFixed(1)} vacancy risk`,
      },
    ],
    metrics: {
      dealScore,
      decision,
      rentalYield: summary.rentalYield,
      annualReturnPct: summary.annualReturnPct,
      cashOnCashReturn: summary.cashOnCashReturn,
      paybackYears: summary.paybackYears,
      marketValue: summary.estimatedMarketValue,
      priceGapPct: summary.priceGapPct,
      capRate: summary.capRate,
      dscr: summary.dscr,
      rentVsMarketPct: summary.rentVsMarketPct,
    },
    summary,
  };
}
