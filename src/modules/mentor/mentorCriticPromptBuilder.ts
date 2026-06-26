import { getPersonaMainText } from "../context";
import { buildContextSummary } from "./mentorTypes";
import type { MentorCriticInput } from "./mentorCriticTypes";

export interface MentorCriticPrompt {
  systemInstruction: string;
  messages: Array<{
    role: "user" | "assistant" | "system";
    content: string;
  }>;
}

export const MENTOR_CRITIC_SCHEMA = {
  type: "object",
  properties: {
    pass: { type: "boolean" },
    issues: {
      type: "array",
      items: { type: "string" }
    },
    suggested_revision: {
      type: "string",
      nullable: true
    },
    scores: {
      type: "object",
      properties: {
        persona_consistency: { type: "number" },
        specificity: { type: "number" },
        usefulness: { type: "number" },
        actionability: { type: "number" },
        concision: { type: "number" },
        grounding: { type: "number" }
      },
      required: [
        "persona_consistency",
        "specificity",
        "usefulness",
        "actionability",
        "concision",
        "grounding"
      ]
    },
    reason: { type: "string" }
  },
  required: ["pass", "issues", "scores", "reason"]
} as const;

export class MentorCriticPromptBuilder {
  public buildPrompt(input: MentorCriticInput): MentorCriticPrompt {
    const contextSummary = buildContextSummary(input.context_bundle);
    const personaContext = [
      ...input.context_bundle.foundational_persona_files,
      ...input.context_bundle.relevant_persona_files
    ]
      .map((file) => `- ${file.title} (${file.slug}): ${getPersonaMainText(file).slice(0, 1200)}`)
      .join("\n");
    const memoryDocumentContext = (input.context_bundle.memory_documents ?? [])
      .map((document) => `- ${document.title} (${document.slug}, ${document.memory_type}): ${document.main_text.slice(0, 1200)}`)
      .join("\n");

    return {
      systemInstruction: [
        "You are the Sama Mentor critic/verifier.",
        "Evaluate whether the draft response is good enough to send to the founder.",
        "Be strict but practical. Do not rewrite unless the draft fails.",
        "Return strict JSON only. No markdown. No commentary outside JSON.",
        "Score each dimension from 1 to 10.",
        "Pass only when the response is persona-consistent, specific, useful, actionable, concise, and grounded.",
        "Fail drafts that invent company strategy, ideal-customer profile, go-to-market plan, customer segment, pricing, metrics, fundraising status, product direction, or wedge when the user did not provide enough context or ask for that work.",
        "Fail checklist-style drafts in conversational modes. If the response rules say no bullets, no numbered lists, one question, or max 120 words, treat violations as critical.",
        "Fail drafts that insert unsupported vertical-specific examples instead of answering the user's actual message.",
        "Mark critical issues clearly in the issues array if the draft is misleading, generic, unsupported, or fails to answer the user."
      ].join("\n"),
      messages: [
        {
          role: "user",
          content: [
            `User message:\n${input.user_message}`,
            `Intent:\n${JSON.stringify(input.intent, null, 2)}`,
            `Context summary:\n${JSON.stringify(contextSummary, null, 2)}`,
            `Persona/context rules:\n${personaContext || "No persona files selected."}`,
            `Living memory documents:\n${memoryDocumentContext || "No living memory documents selected."}`,
            `Response rules:\n${input.context_bundle.response_rules.map((rule) => `- ${rule}`).join("\n")}`,
            `Source chunks present: ${input.context_bundle.relevant_source_chunks.length}`,
            `Draft response:\n${input.draft_response}`,
            [
              "Evaluate the draft on:",
              "- Persona consistency: direct, high-agency, challenges weak thinking, aligned with selected persona files.",
              "- Specificity: uses user/Cosmic Q context when relevant and avoids generic founder advice.",
              "- Usefulness: helps the founder make progress and clarifies the decision/problem.",
              "- Actionability: suggests a concrete next move and reduces ambiguity.",
              "- Concision: avoids rambling and over-explaining.",
              "- Grounding: avoids unsupported claims, invented business details, and respects source chunks when present."
            ].join("\n")
          ].join("\n\n")
        }
      ]
    };
  }
}
