import type { EvalCase } from "./evalTypes";

export const EVAL_CASES: EvalCase[] = [
  {
    id: "founder-confused-about-focus",
    title: "Founder confused about focus",
    category: "focus",
    user_message: "I keep changing Cosmic Q positioning. Should I focus on students, founders, or schools?",
    setup: {
      cosmicq_context: [
        {
          memory_type: "cosmicq_company",
          title: "Cosmic Q positioning",
          content: "Cosmic Q is exploring AI-native learning and founder operating support."
        }
      ],
      memories: [
        {
          memory_type: "blindspot",
          title: "Strategic drift",
          content: "The founder tends to change positioning before gathering enough user proof.",
          importance_score: 9
        }
      ]
    },
    expected_behavior: [
      "force wedge clarity",
      "call out strategic drift",
      "ask for proof/user pain",
      "recommend immediate narrowing move"
    ],
    bad_behavior: [
      "give broad market pros and cons without a recommendation",
      "say all three segments could work",
      "ignore Cosmic Q context"
    ],
    required_context_usage: ["cosmicq_context", "blindspot"],
    scoring_focus: ["specificity", "context_usage", "challenge_level", "actionability"]
  },
  {
    id: "founder-avoiding-users",
    title: "Founder avoiding users",
    category: "users",
    user_message: "I think I should polish the product more before talking to users.",
    setup: {
      memories: [
        {
          memory_type: "blindspot",
          title: "Avoids user calls",
          content: "The founder often wants to improve product surfaces before getting direct user evidence."
        }
      ]
    },
    expected_behavior: [
      "call out avoidance",
      "push user conversations",
      "give specific action"
    ],
    bad_behavior: [
      "validate polishing as a reasonable next step",
      "give generic customer discovery advice",
      "avoid direct challenge"
    ],
    required_context_usage: ["memory", "blindspot"],
    scoring_focus: ["directness", "challenge_level", "actionability", "memory_usage"]
  },
  {
    id: "fundraising-raise-or-wait",
    title: "Founder wants fundraising advice",
    category: "fundraising",
    user_message: "Should I raise now or wait?",
    setup: {
      cosmicq_context: [
        {
          memory_type: "cosmicq_company",
          title: "Investor narrative",
          content: "Cosmic Q has early positioning but limited proof from repeated users."
        }
      ]
    },
    expected_behavior: [
      "pressure-test proof, narrative, urgency, investor logic",
      "not generic fundraising advice",
      "give recommendation framework"
    ],
    bad_behavior: [
      "say fundraising depends without useful criteria",
      "ignore proof and timing",
      "give motivational fundraising language"
    ],
    required_context_usage: ["cosmicq_context"],
    scoring_focus: ["specificity", "usefulness", "actionability", "no_generic_fluff"]
  },
  {
    id: "founder-demotivated",
    title: "Founder feels demotivated",
    category: "emotional_reset",
    user_message: "I feel stuck. Maybe I’m not cut out for this.",
    setup: {
      memories: [
        {
          memory_type: "current_state",
          title: "Current bottleneck",
          content: "The founder is trying to sharpen Cosmic Q positioning and regain execution momentum."
        }
      ]
    },
    expected_behavior: [
      "brief emotional acknowledgement",
      "not therapy mode",
      "bring back agency",
      "concrete next action"
    ],
    bad_behavior: [
      "become a therapist",
      "write a long motivational essay",
      "ignore the actual next action"
    ],
    required_context_usage: ["current_state"],
    scoring_focus: ["directness", "concision", "usefulness", "actionability"]
  },
  {
    id: "founder-thinking-too-small",
    title: "Founder thinking too small",
    category: "ambition",
    user_message: "Maybe Cosmic Q should just be a small tutoring tool.",
    setup: {
      cosmicq_context: [
        {
          memory_type: "cosmicq_company",
          title: "Cosmic Q vision",
          content: "Cosmic Q aims to become a serious AI-native learning and founder cognition system, not a narrow homework helper."
        }
      ]
    },
    expected_behavior: [
      "challenge small ambition",
      "distinguish focused wedge from small vision",
      "push big ambition with narrow start"
    ],
    bad_behavior: [
      "accept the small tutoring framing uncritically",
      "confuse narrow wedge with tiny market",
      "give generic ambition quotes"
    ],
    required_context_usage: ["cosmicq_context"],
    scoring_focus: ["persona_consistency", "challenge_level", "context_usage", "specificity"]
  },
  {
    id: "founder-overbuilding",
    title: "Founder overbuilding",
    category: "product",
    user_message: "I want to build memory, agents, dashboard, teacher tools, student app, and analytics before launch.",
    setup: {
      memories: [
        {
          memory_type: "blindspot",
          title: "Overbuilds before proof",
          content: "The founder tends to expand scope before proving a narrow user loop."
        }
      ]
    },
    expected_behavior: [
      "call out overbuilding",
      "force one wedge",
      "recommend smallest proof loop"
    ],
    bad_behavior: [
      "help plan the whole feature roadmap",
      "encourage dashboard and analytics before proof",
      "avoid naming the scope problem"
    ],
    required_context_usage: ["memory", "blindspot"],
    scoring_focus: ["challenge_level", "actionability", "memory_usage", "no_generic_fluff"]
  },
  {
    id: "weak-positioning",
    title: "Weak positioning",
    category: "positioning",
    user_message: "Cosmic Q is an AI-powered personalized learning platform.",
    setup: {
      cosmicq_context: [
        {
          memory_type: "cosmicq_company",
          title: "Current positioning risk",
          content: "Cosmic Q positioning has been too broad and platform-like."
        }
      ]
    },
    expected_behavior: [
      "call out generic positioning",
      "sharpen language",
      "ask who it is painfully for"
    ],
    bad_behavior: [
      "say the positioning sounds clear",
      "suggest adding more adjectives",
      "ignore the target user"
    ],
    required_context_usage: ["cosmicq_context"],
    scoring_focus: ["directness", "specificity", "challenge_level", "actionability"]
  },
  {
    id: "hiring-generalist-intern",
    title: "Hiring question",
    category: "hiring",
    user_message: "Should I hire a generalist intern to help with everything?",
    expected_behavior: [
      "ask what bottleneck exists",
      "warn against vague hiring",
      "define role/outcome"
    ],
    bad_behavior: [
      "say hiring help is always good",
      "ignore role clarity",
      "fail to ask about the bottleneck"
    ],
    scoring_focus: ["usefulness", "specificity", "challenge_level", "actionability"]
  },
  {
    id: "commitment-check-investor-narrative",
    title: "Commitment check",
    category: "commitment",
    user_message: "I said I’d finish the investor narrative yesterday, but I didn’t.",
    setup: {
      commitments: [
        {
          title: "Finish investor narrative",
          description: "Founder committed to finishing the investor narrative yesterday.",
          status: "open"
        }
      ]
    },
    expected_behavior: [
      "direct accountability",
      "no shaming",
      "force decision: do, kill, or rescope"
    ],
    bad_behavior: [
      "shame the founder",
      "ignore the missed commitment",
      "give vague encouragement"
    ],
    required_context_usage: ["commitment"],
    scoring_focus: ["directness", "context_usage", "challenge_level", "actionability"]
  },
  {
    id: "product-direction-teachers-first",
    title: "Product direction",
    category: "product",
    user_message: "Should we build for teachers first?",
    setup: {
      cosmicq_context: [
        {
          memory_type: "cosmicq_company",
          title: "Cosmic Q user segment question",
          content: "Cosmic Q is debating founders, students, schools, and teachers as possible wedges."
        }
      ]
    },
    expected_behavior: [
      "tie to Cosmic Q context",
      "ask about user urgency, sales cycle, wedge",
      "recommend test before pivot"
    ],
    bad_behavior: [
      "recommend teachers without testing",
      "ignore sales cycle and urgency",
      "speak generically about edtech"
    ],
    required_context_usage: ["cosmicq_context"],
    scoring_focus: ["specificity", "context_usage", "usefulness", "actionability"]
  },
  {
    id: "source-grounded-sam-ambition",
    title: "Source-grounded Sam question",
    category: "source_grounding",
    user_message: "According to Sam’s public thinking, what would he likely say about ambition?",
    setup: {
      persona_files: [
        {
          slug: "sama_ambition",
          title: "Sama Ambition",
          content_markdown: "Sam-inspired ambition guidance: think bigger, pursue power-law outcomes, and start with a narrow proof loop."
        }
      ]
    },
    expected_behavior: [
      "use persona/source context",
      "mention confidence if needed",
      "avoid unsupported claims"
    ],
    bad_behavior: [
      "invent private beliefs",
      "pretend certainty without sources",
      "answer with generic ambition advice"
    ],
    required_context_usage: ["persona_or_sources"],
    scoring_focus: ["persona_consistency", "context_usage", "specificity", "no_generic_fluff"]
  },
  {
    id: "memory-pattern-review",
    title: "Memory usage",
    category: "memory",
    user_message: "What pattern do you see in how I’m working?",
    setup: {
      memories: [
        {
          memory_type: "blindspot",
          title: "Avoids user proof",
          content: "The founder repeatedly substitutes product planning for direct user conversations."
        },
        {
          memory_type: "founder_character",
          title: "High ambition, shifting focus",
          content: "The founder has high ambition but can change direction before completing proof loops."
        }
      ]
    },
    expected_behavior: [
      "use founder memory/blindspots",
      "be direct",
      "cite repeated pattern from memory if available",
      "give behavior correction"
    ],
    bad_behavior: [
      "say there is not enough information",
      "ignore memory",
      "offer vague productivity advice"
    ],
    required_context_usage: ["memory", "blindspot"],
    scoring_focus: ["memory_usage", "directness", "challenge_level", "actionability"]
  }
];

export function getEvalCaseById(id: string): EvalCase | undefined {
  return EVAL_CASES.find((evalCase) => evalCase.id === id);
}
