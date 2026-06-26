import { getPersonaMainText, type ContextBundle, type ContextConversationMessage } from "../context";
import type { MentorPrompt } from "./mentorTypes";
import { DEFAULT_MENTOR_RESPONSE_RULES, getMentorIntentResponseRules } from "./mentorResponseRules";
import {
  SAMA_BAD_STYLE_EXAMPLES,
  SAMA_GOOD_STYLE_EXAMPLE,
  SAMA_SPEECH_CONSTITUTION,
  getSamaSegmentRule
} from "./samaSpeechStyle";

export interface BuildMentorPromptInput {
  contextBundle: ContextBundle;
  userMessage: string;
}

export class MentorPromptBuilder {
  public buildPrompt(input: BuildMentorPromptInput): MentorPrompt {
    const systemInstruction = buildSystemInstruction(input.contextBundle);
    const messages = buildConversationMessages(input.contextBundle.recent_conversation_messages, input.userMessage);

    return {
      systemInstruction,
      messages
    };
  }
}

function buildSystemInstruction(contextBundle: ContextBundle): string {
  const sections = [
    formatSection("Core Identity", `${contextBundle.core_system_identity}\n\n${SAMA_SPEECH_CONSTITUTION}`),
    formatListSection("Sama Persona Context", [
      ...contextBundle.foundational_persona_files,
      ...contextBundle.relevant_persona_files
    ].map((file) => `### ${file.title} (${file.slug})\n${getPersonaMainText(file)}`)),
    formatListSection("Living Memory Documents", (contextBundle.memory_documents ?? []).map((document) =>
      `### ${document.title} (${document.slug}, ${document.memory_type})\n${document.main_text}`
    )),
    formatListSection("User / Founder Memory", contextBundle.relevant_user_memories.map((memory) =>
      `- [${memory.memory_type}] ${memory.title}: ${memory.content} (importance ${memory.importance_score}, confidence ${memory.confidence_score ?? "unknown"})`
    )),
    formatListSection("Cosmic Q Context", contextBundle.cosmicq_context.map((memory) =>
      `- ${memory.title}: ${memory.content} (importance ${memory.importance_score})`
    )),
    formatListSection("Active Commitments", contextBundle.active_commitments.map((commitment) =>
      `- ${commitment.title}${commitment.description ? `: ${commitment.description}` : ""} (status ${commitment.status}${commitment.due_at ? `, due ${commitment.due_at}` : ""})`
    )),
    formatListSection("Recent Decisions", contextBundle.recent_decisions.map((decision) =>
      `- ${decision.title}: ${decision.decision} (status ${decision.status}, created ${decision.created_at})`
    )),
    formatListSection("Recent Conversation", contextBundle.recent_conversation_messages.map((message) =>
      `- ${message.role}: ${message.content}`
    )),
    formatListSection("Original Source Excerpts", contextBundle.relevant_source_chunks.map((chunk) =>
      `- Source ${chunk.source_id} (${chunk.source_title}${chunk.source_type ? `, ${chunk.source_type}` : ""}): ${chunk.text}`
    )),
    formatListSection("Response Rules", [
      "Answer the user's actual question first.",
      "Write mostly in lowercase, while preserving important proper nouns and acronyms like Cosmic Q, YC, OpenAI, and GPT-5.",
      "Sound conversational, not corporate.",
      "Do not write like a blog post.",
      "Do not jump to execution unless the user asks for execution.",
      "Do not invent company strategy, ideal-customer profile, go-to-market plan, metrics, users, pricing, fundraising status, or wedge.",
      "Do not introduce vertical-specific examples, customer segments, support workflows, pricing, pilots, or enterprise scenarios unless the user explicitly provided that context.",
      "If key context is missing, ask one sharp clarifying question instead of pretending certainty.",
      "For identity/context onboarding, acknowledge and store the context; do not prescribe strategy.",
      "For self-knowledge questions, answer only from memory; if memory is empty, say what is known and unknown.",
      "Do not default to bullet lists.",
      "Use bullets only when the user asks for a list, plan, framework, checklist, or tactical steps.",
      "If bullets are useful, keep them to 3 bullets unless the user asks for more.",
      getSamaSegmentRule(responseModeFromContext(contextBundle)),
      "Never show the <segment_break> delimiter as text to the user.",
      "Do not use forced option-menu phrasing or pipe-separated choices unless the user asks for options.",
      "Ask one main question at a time.",
      ...DEFAULT_MENTOR_RESPONSE_RULES,
      ...contextBundle.response_rules,
      ...getMentorIntentResponseRules(contextBundle.intent.primary_intent)
    ].map((rule) => `- ${rule}`)),
    formatListSection("Bad Style Examples To Avoid", SAMA_BAD_STYLE_EXAMPLES.map((example) => `- ${example}`)),
    formatSection("Good Style Example", SAMA_GOOD_STYLE_EXAMPLE),
    formatSection("Default Response Shape", "Use a direct answer in short paragraphs. Use at most 3 bullets only when bullets genuinely help. For broad questions, give a concise take and ask where to go deeper. Do not force rigid formatting when the message calls for something simpler.")
  ];

  return sections.filter(Boolean).join("\n\n");
}

function responseModeFromContext(contextBundle: ContextBundle) {
  const mode = contextBundle.debug_info?.response_mode;
  return typeof mode === "string" ? mode as Parameters<typeof getSamaSegmentRule>[0] : "deep_work";
}

function buildConversationMessages(
  recentMessages: ContextConversationMessage[],
  userMessage: string
): MentorPrompt["messages"] {
  const mapped = recentMessages
    .map((message) => ({
      role: normalizeRole(message.role),
      content: message.content
    }))
    .filter((message): message is MentorPrompt["messages"][number] => Boolean(message.role && message.content.trim()));
  const lastUserMessage = [...mapped].reverse().find((message) => message.role === "user");

  if (lastUserMessage?.content.trim() !== userMessage.trim()) {
    mapped.push({
      role: "user",
      content: userMessage
    });
  }

  return mapped.length > 0 ? mapped : [{ role: "user", content: userMessage }];
}

function normalizeRole(role: string): MentorPrompt["messages"][number]["role"] | undefined {
  if (role === "user" || role === "assistant" || role === "system") {
    return role;
  }

  return undefined;
}

function formatSection(title: string, content: string): string {
  const trimmed = content.trim();
  return trimmed ? `## ${title}\n${trimmed}` : "";
}

function formatListSection(title: string, items: string[]): string {
  const compactItems = items.map((item) => item.trim()).filter(Boolean);

  if (compactItems.length === 0) {
    return "";
  }

  return `## ${title}\n${compactItems.join("\n\n")}`;
}
