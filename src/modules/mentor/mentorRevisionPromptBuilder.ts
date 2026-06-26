import { getPersonaMainText } from "../context";
import { buildContextSummary } from "./mentorTypes";
import type { MentorRevisionInput } from "./mentorCriticTypes";
import type { MentorPrompt } from "./mentorTypes";
import {
  SAMA_BAD_STYLE_EXAMPLES,
  SAMA_GOOD_STYLE_EXAMPLE,
  SAMA_SPEECH_CONSTITUTION
} from "./samaSpeechStyle";

export class MentorRevisionPromptBuilder {
  public buildPrompt(input: MentorRevisionInput): MentorPrompt {
    const contextBundle = input.context_bundle;
    const personaContext = [
      ...contextBundle.foundational_persona_files,
      ...contextBundle.relevant_persona_files
    ]
      .map((file) => `### ${file.title} (${file.slug})\n${getPersonaMainText(file)}`)
      .join("\n\n");
    const memoryDocumentContext = (contextBundle.memory_documents ?? [])
      .map((document) => `### ${document.title} (${document.slug}, ${document.memory_type})\n${document.main_text}`)
      .join("\n\n");
    const memoryContext = [
      ...contextBundle.relevant_user_memories.map((memory) => `- [${memory.memory_type}] ${memory.title}: ${memory.content}`),
      ...contextBundle.cosmicq_context.map((memory) => `- [cosmicq_company] ${memory.title}: ${memory.content}`)
    ].join("\n");
    const sourceChunks = contextBundle.relevant_source_chunks
      .map((chunk) => `- Source ${chunk.source_id} (${chunk.source_title}): ${chunk.text}`)
      .join("\n");

    return {
      systemInstruction: [
        contextBundle.core_system_identity,
        SAMA_SPEECH_CONSTITUTION,
        "Revise the draft mentor response once.",
        "Fix the critic issues without becoming verbose.",
        "Keep the answer direct, specific, useful, actionable, concise, and grounded.",
        "Write mostly in lowercase, while preserving important proper nouns and acronyms.",
        "Sound conversational, not corporate.",
        "Do not write like a blog post.",
        "Do not default to bullet lists.",
        "If the critic mentions bullet-heavy formatting or conversational style, use no more than 3 total bullet lines in the entire answer.",
        "For normal advice, prefer short paragraphs and one sharp follow-up question.",
        "Remove unsupported business inventions instead of replacing them with another invented wedge, customer segment, GTM plan, pricing, metric, or roadmap.",
        "If context is missing, ask one sharp clarifying question.",
        "Do not mention the critic or this revision process.",
        "Return only the improved final answer.",
        "",
        "Bad style examples to avoid:",
        ...SAMA_BAD_STYLE_EXAMPLES,
        "",
        SAMA_GOOD_STYLE_EXAMPLE
      ].join("\n"),
      messages: [
        {
          role: "user",
          content: [
            `Original user message:\n${input.user_message}`,
            `Intent:\n${JSON.stringify(input.intent, null, 2)}`,
            `Context summary:\n${JSON.stringify(buildContextSummary(contextBundle), null, 2)}`,
            `Persona context:\n${personaContext || "No persona files selected."}`,
            `Living memory documents:\n${memoryDocumentContext || "No living memory documents selected."}`,
            `Memory and Cosmic Q context:\n${memoryContext || "No selected memory."}`,
            `Active commitments:\n${contextBundle.active_commitments.map((commitment) => `- ${commitment.title}: ${commitment.description ?? ""}`).join("\n") || "None."}`,
            `Recent decisions:\n${contextBundle.recent_decisions.map((decision) => `- ${decision.title}: ${decision.decision}`).join("\n") || "None."}`,
            `Source chunks:\n${sourceChunks || "None."}`,
            `Original draft response:\n${input.draft_response}`,
            `Critic issues:\n${input.critic_result.issues.map((issue) => `- ${issue}`).join("\n") || "No specific issues listed."}`,
            `Suggested revision direction:\n${input.critic_result.suggested_revision ?? "No suggested revision provided."}`,
            "Write the improved final answer now."
          ].join("\n\n")
        }
      ]
    };
  }
}
