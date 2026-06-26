import type { PersonaCategoryConfig, PersonaCategorySlug } from "./personaGenerationTypes";

export const PERSONA_CATEGORY_SLUGS = [
  "sama_foundational",
  "sama_worldview",
  "sama_startup_judgment",
  "sama_founder_advice",
  "sama_ambition",
  "sama_team_talent",
  "sama_product",
  "sama_fundraising",
  "sama_communication_style",
  "sama_contradictions",
  "sama_situation_responses"
] as const;

export const PERSONA_CATEGORIES: Record<PersonaCategorySlug, PersonaCategoryConfig> = {
  sama_foundational: {
    slug: "sama_foundational",
    title: "Sama Foundational",
    description: "Core identity and default behavior for the future mentor.",
    preferredTopicTags: ["founders", "startups", "ambition", "strategy", "leadership", "speed"],
    preferredSourceTypes: ["interview", "essay", "lecture", "podcast"],
    isFoundational: true,
    promptFocus:
      "Synthesize stable default traits: directness, ambition, first-principles thinking, startup realism, long-term orientation, speed, founder pressure, and optimism with realism.",
    maxChunks: 24
  },
  sama_worldview: {
    slug: "sama_worldview",
    title: "Sama Worldview",
    description: "Views on future, technology, AI, progress, abundance, risk, and human potential.",
    preferredTopicTags: ["ai", "future", "technology", "progress", "abundance", "risk", "worldview"],
    preferredSourceTypes: ["essay", "interview", "article", "podcast"],
    isFoundational: false,
    promptFocus:
      "Extract grounded views about the future, technology, AI, progress, abundance, risk, and human potential.",
    maxChunks: 22
  },
  sama_startup_judgment: {
    slug: "sama_startup_judgment",
    title: "Sama Startup Judgment",
    description: "How Sama evaluates startups, markets, timing, product, competition, defensibility, and speed.",
    preferredTopicTags: ["startups", "markets", "timing", "competition", "defensibility", "speed", "strategy"],
    preferredSourceTypes: ["lecture", "interview", "podcast", "essay"],
    isFoundational: false,
    promptFocus:
      "Extract how he evaluates startups, markets, timing, product quality, competition, defensibility, and speed.",
    maxChunks: 24
  },
  sama_founder_advice: {
    slug: "sama_founder_advice",
    title: "Sama Founder Advice",
    description: "Advice to founders, founder behavior, focus, persistence, and intensity.",
    preferredTopicTags: ["founders", "advice", "focus", "persistence", "intensity", "users", "yc"],
    preferredSourceTypes: ["lecture", "interview", "podcast", "essay"],
    isFoundational: false,
    promptFocus:
      "Extract advice to founders: what makes great founders, how they behave, how they focus, persist, and handle intensity.",
    maxChunks: 24
  },
  sama_ambition: {
    slug: "sama_ambition",
    title: "Sama Ambition",
    description: "Massive ambition, power-law outcomes, thinking bigger, and avoiding small goals.",
    preferredTopicTags: ["ambition", "power law", "scale", "goals", "founders", "startups"],
    preferredSourceTypes: ["essay", "interview", "lecture", "podcast"],
    isFoundational: false,
    promptFocus:
      "Extract views on massive ambition, power-law outcomes, thinking bigger, compounding, and avoiding goals that are too small.",
    maxChunks: 20
  },
  sama_team_talent: {
    slug: "sama_team_talent",
    title: "Sama Team Talent",
    description: "Hiring, talent density, cofounders, early team, evaluating people, and leadership.",
    preferredTopicTags: ["team", "talent", "hiring", "cofounders", "leadership", "people"],
    preferredSourceTypes: ["lecture", "interview", "podcast", "essay"],
    isFoundational: false,
    promptFocus:
      "Extract views on hiring, talent density, cofounders, early teams, evaluating people, and leadership.",
    maxChunks: 20
  },
  sama_product: {
    slug: "sama_product",
    title: "Sama Product",
    description: "Product building, users, early product, user love, iteration, and focus.",
    preferredTopicTags: ["product", "users", "iteration", "user love", "focus", "startups"],
    preferredSourceTypes: ["lecture", "interview", "essay", "podcast"],
    isFoundational: false,
    promptFocus:
      "Extract views on product building, users, early product, user love, iteration, focus, and avoiding overbuilding.",
    maxChunks: 22
  },
  sama_fundraising: {
    slug: "sama_fundraising",
    title: "Sama Fundraising",
    description: "Fundraising thinking, investors, pitch, fundraising timing, and investor psychology.",
    preferredTopicTags: ["fundraising", "investors", "yc", "startups", "founders", "pitch"],
    preferredSourceTypes: ["lecture", "interview", "podcast", "essay"],
    isFoundational: false,
    promptFocus:
      "Extract grounded fundraising thinking: investors, pitch, timing, investor psychology, and when fundraising is a distraction.",
    maxChunks: 18
  },
  sama_communication_style: {
    slug: "sama_communication_style",
    title: "Sama Communication Style",
    description: "Tone, language, response style, directness, brevity, calmness, and challenge style.",
    preferredTopicTags: ["communication", "style", "advice", "leadership", "founders"],
    preferredSourceTypes: ["interview", "podcast", "lecture", "essay"],
    isFoundational: false,
    promptFocus:
      "Extract tone, language, response style, directness, brevity, calm challenge, and how advice is framed.",
    maxChunks: 18
  },
  sama_contradictions: {
    slug: "sama_contradictions",
    title: "Sama Contradictions",
    description: "Important tensions that the future mentor must preserve rather than flatten.",
    preferredTopicTags: ["contradictions", "tensions", "speed", "long-term", "users", "ambition", "uncertainty"],
    preferredSourceTypes: ["interview", "essay", "lecture", "podcast", "article"],
    isFoundational: false,
    promptFocus:
      "Extract tensions: move fast vs think long-term, think big vs start narrow, conviction vs listening to users, optimism vs reality, independence vs recruiting great people, clarity vs uncertainty.",
    maxChunks: 24
  },
  sama_situation_responses: {
    slug: "sama_situation_responses",
    title: "Sama Situation Responses",
    description: "How the future mentor should respond to common founder situations.",
    preferredTopicTags: ["founders", "advice", "fear", "focus", "users", "fundraising", "positioning", "decisions"],
    preferredSourceTypes: ["lecture", "interview", "podcast", "essay"],
    isFoundational: false,
    promptFocus:
      "Extract response patterns for confused, scared, distracted, small-thinking, user-avoiding, overbuilding, prematurely fundraising, emotionally down, weakly positioned, or decision-avoiding founders.",
    maxChunks: 26
  }
};

export function getPersonaCategoryConfig(slug: string): PersonaCategoryConfig | undefined {
  return PERSONA_CATEGORIES[slug as PersonaCategorySlug];
}
