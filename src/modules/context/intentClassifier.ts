import type { Intent, IntentClassification } from "./intentTypes";

const INTENT_KEYWORDS: Array<{
  intent: Intent;
  keywords: string[];
}> = [
  { intent: "source_grounding", keywords: ["according to sam", "from sources", "source", "sources", "sam's talks", "sam’s talks", "what did sam say"] },
  { intent: "memory_review", keywords: ["what did i commit", "commit to yesterday", "my commitments", "review memory", "memory review", "what decisions"] },
  { intent: "weekly_review", keywords: ["weekly review", "review my week", "week review"] },
  { intent: "fundraising", keywords: ["raise", "fundraise", "fundraising", "investor", "investors", "seed round", "pre-seed", "series a", "pitch"] },
  { intent: "emotional_reset", keywords: ["stuck", "demotivated", "scared", "afraid", "anxious", "overwhelmed", "burned out", "burnt out", "emotionally down"] },
  { intent: "hiring", keywords: ["hire", "hiring", "cofounder", "co-founder", "team", "talent"] },
  { intent: "product", keywords: ["product", "users", "customer", "customers", "feature", "mvp", "overbuild", "user love"] },
  { intent: "strategy", keywords: ["strategy", "positioning", "market", "wedge", "roadmap", "competition", "moat", "defensibility"] },
  { intent: "ambition", keywords: ["ambition", "think bigger", "too small", "small goals", "power law"] },
  { intent: "focus", keywords: ["focus", "distracted", "priority", "priorities", "what should i do", "what now"] },
  { intent: "execution", keywords: ["execute", "execution", "ship", "next actions", "blocked", "bottleneck"] },
  { intent: "decision", keywords: ["decide", "decision", "should i", "whether", "choice", "choose"] }
];

export class IntentClassifier {
  public classify(userMessage: string): IntentClassification {
    const normalized = normalize(userMessage);
    const matched = INTENT_KEYWORDS
      .map(({ intent, keywords }) => ({
        intent,
        matches: keywords.filter((keyword) => normalized.includes(keyword))
      }))
      .filter((entry) => entry.matches.length > 0);

    const primaryIntent = choosePrimaryIntent(matched.map((entry) => entry.intent), normalized);
    const secondaryIntents = matched
      .map((entry) => entry.intent)
      .filter((intent) => intent !== primaryIntent)
      .filter((intent, index, intents) => intents.indexOf(intent) === index)
      .slice(0, 3);

    if (primaryIntent === "source_grounding" && normalized.includes("ambition") && !secondaryIntents.includes("ambition")) {
      secondaryIntents.unshift("ambition");
    }

    if (primaryIntent === "fundraising" && hasDecisionLanguage(normalized) && !secondaryIntents.includes("decision")) {
      secondaryIntents.unshift("decision");
    }

    if (primaryIntent === "strategy" && normalized.includes("positioning") && !secondaryIntents.includes("product")) {
      secondaryIntents.unshift("product");
    }

    return {
      primary_intent: primaryIntent,
      secondary_intents: secondaryIntents.slice(0, 3),
      confidence_score: primaryIntent === "generic" ? 0.35 : Math.min(0.95, 0.62 + matched.length * 0.08),
      reason: buildReason(primaryIntent, matched),
      retrieval_hints: buildRetrievalHints(userMessage, primaryIntent, secondaryIntents)
    };
  }
}

function choosePrimaryIntent(matches: Intent[], normalized: string): Intent {
  if (matches.includes("source_grounding")) {
    return "source_grounding";
  }

  if (matches.includes("memory_review")) {
    return "memory_review";
  }

  if (matches.includes("fundraising")) {
    return "fundraising";
  }

  if (matches.includes("emotional_reset")) {
    return "emotional_reset";
  }

  if (matches.includes("strategy") && normalized.includes("positioning")) {
    return "strategy";
  }

  return matches[0] ?? "generic";
}

function hasDecisionLanguage(normalized: string): boolean {
  return ["whether", "should i", "decide", "decision", "wait"].some((keyword) => normalized.includes(keyword));
}

function buildReason(primaryIntent: Intent, matched: Array<{ intent: Intent; matches: string[] }>): string {
  if (primaryIntent === "generic") {
    return "No strong intent keywords matched; using generic context.";
  }

  const entry = matched.find((candidate) => candidate.intent === primaryIntent);
  return `Matched ${primaryIntent} from keywords: ${entry?.matches.join(", ") ?? "none"}.`;
}

function buildRetrievalHints(userMessage: string, primaryIntent: Intent, secondaryIntents: Intent[]): string[] {
  const terms = normalize(userMessage)
    .split(" ")
    .filter((term) => term.length > 3)
    .slice(0, 8);

  return Array.from(new Set([primaryIntent, ...secondaryIntents, ...terms]));
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^\p{Letter}\p{Number}\s']/gu, " ").replace(/\s+/gu, " ").trim();
}
