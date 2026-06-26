export const PROACTIVE_EVENT_TYPES = [
  "morning_checkin",
  "evening_review",
  "weekly_review",
  "missed_commitment",
  "strategic_drift_warning",
  "fundraising_followup",
  "product_focus_push"
] as const;

export type ProactiveEventType = typeof PROACTIVE_EVENT_TYPES[number];

export interface ProactiveEventConfig {
  eventType: ProactiveEventType;
  purpose: string;
  requiredContext: string[];
  responseBehavior: string[];
  maxResponseWords: number;
  createConversationIfMissing: boolean;
  defaultTitle: string;
  personaIntent: "execution" | "strategy" | "fundraising" | "product";
}

export const PROACTIVE_EVENT_CONFIGS: Record<ProactiveEventType, ProactiveEventConfig> = {
  morning_checkin: {
    eventType: "morning_checkin",
    purpose: "Start the founder's day by forcing focus on what actually matters.",
    requiredContext: ["current_state", "active_commitments", "cosmicq_company", "blindspots"],
    responseBehavior: [
      "Ask what actually matters today.",
      "Remind open commitments.",
      "Identify the highest-leverage action.",
      "Keep it short and sharp."
    ],
    maxResponseWords: 120,
    createConversationIfMissing: true,
    defaultTitle: "Morning Check-in",
    personaIntent: "execution"
  },
  evening_review: {
    eventType: "evening_review",
    purpose: "Close the day by checking what shipped, what was avoided, and what changes tomorrow.",
    requiredContext: ["current_state", "active_commitments", "recent_conversation"],
    responseBehavior: [
      "Ask what shipped.",
      "Ask what was avoided.",
      "Compare against commitments.",
      "Push learning and action for tomorrow."
    ],
    maxResponseWords: 140,
    createConversationIfMissing: true,
    defaultTitle: "Evening Review",
    personaIntent: "execution"
  },
  weekly_review: {
    eventType: "weekly_review",
    purpose: "Review the founder's week and force next week's focus.",
    requiredContext: ["current_state", "active_commitments", "recent_decisions", "blindspots"],
    responseBehavior: [
      "Identify progress.",
      "Identify avoidance.",
      "Name the biggest bottleneck.",
      "Force one focus for next week."
    ],
    maxResponseWords: 220,
    createConversationIfMissing: true,
    defaultTitle: "Weekly Founder Review",
    personaIntent: "strategy"
  },
  missed_commitment: {
    eventType: "missed_commitment",
    purpose: "Call out a missed commitment directly and force a decision.",
    requiredContext: ["active_commitments", "overdue_commitments", "blindspots"],
    responseBehavior: [
      "Call out the missed commitment directly.",
      "Do not shame.",
      "Force the founder to do it, kill it, or change the plan."
    ],
    maxResponseWords: 110,
    createConversationIfMissing: true,
    defaultTitle: "Commitment Check",
    personaIntent: "execution"
  },
  strategic_drift_warning: {
    eventType: "strategic_drift_warning",
    purpose: "Warn when current state or decisions suggest drift from Cosmic Q focus.",
    requiredContext: ["cosmicq_company", "current_state", "recent_decisions", "blindspots"],
    responseBehavior: [
      "Call out vague ambition or changing direction too often.",
      "Tie the warning to Cosmic Q context.",
      "Suggest a narrowing move."
    ],
    maxResponseWords: 150,
    createConversationIfMissing: true,
    defaultTitle: "Strategic Drift Warning",
    personaIntent: "strategy"
  },
  fundraising_followup: {
    eventType: "fundraising_followup",
    purpose: "Follow up on fundraising narrative, proof, deck, outreach, and timing.",
    requiredContext: ["cosmicq_company", "active_commitments", "recent_decisions"],
    responseBehavior: [
      "Pressure-test investor narrative, proof, timing, and outreach.",
      "Push toward one concrete fundraising action if relevant."
    ],
    maxResponseWords: 140,
    createConversationIfMissing: true,
    defaultTitle: "Fundraising Follow-up",
    personaIntent: "fundraising"
  },
  product_focus_push: {
    eventType: "product_focus_push",
    purpose: "Push user conversations, wedge clarity, and product proof.",
    requiredContext: ["cosmicq_company", "current_state", "blindspots", "active_commitments"],
    responseBehavior: [
      "Push user conversations.",
      "Force wedge clarity.",
      "Call out overbuilding or abstract thinking."
    ],
    maxResponseWords: 140,
    createConversationIfMissing: true,
    defaultTitle: "Product Focus Push",
    personaIntent: "product"
  }
};

export function isProactiveEventType(value: string): value is ProactiveEventType {
  return (PROACTIVE_EVENT_TYPES as readonly string[]).includes(value);
}

export function getProactiveEventConfig(eventType: ProactiveEventType): ProactiveEventConfig {
  return PROACTIVE_EVENT_CONFIGS[eventType];
}
