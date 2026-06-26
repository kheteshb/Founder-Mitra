import type { Memory } from "../../db/repositories/memory";
import type { ModelMessage } from "../models";
import { MEMORY_TYPES } from "./memoryTypes";

export interface BuildMemoryExtractionPromptInput {
  conversationId?: string;
  messages: ModelMessage[];
  existingRelevantMemories?: Memory[];
}

export function buildMemoryExtractionPrompt(input: BuildMemoryExtractionPromptInput): string {
  return [
    "Extract only useful long-term memory for Sama Mentor.",
    "Return strict JSON only. No markdown. No commentary.",
    "",
    "Allowed memory_type values:",
    MEMORY_TYPES.map((type) => `- ${type}`).join("\n"),
    "",
    "Rules:",
    "- Store durable, useful memory only.",
    "- Store explicit commitments.",
    "- Store important decisions.",
    "- Store Cosmic Q facts.",
    "- Store founder patterns only when meaningful and likely useful later.",
    "- Store personal/founder character only when likely useful later.",
    "- Treat assistant messages as context, not as user facts by default.",
    "- Do not store mentor advice as user memory unless the user explicitly accepted it, committed to it, or made a decision.",
    "- Prefer updating active current_state memory over creating many current_state records.",
    "- Prefer updating existing cosmicq_company memory when it describes the same company topic.",
    "- Do not store trivial temporary emotions unless important.",
    "- Do not store random chat noise.",
    "- Do not store generic statements.",
    "- Do not store duplicates; use suggested_action update when an existing memory covers the same thing.",
    "- Prefer updating existing memory over duplicate creation.",
    "- Mark uncertain memory as needs_review.",
    "- Separate facts from guesses.",
    "- Assign confidence from 0 to 1.",
    "- Explain why the memory matters.",
    "- Keep title and content concise.",
    "",
    "Return exactly this JSON shape:",
    '{"candidates":[{"memory_type":"cosmicq_company","title":"...","content":"...","importance_score":7,"confidence_score":0.8,"status":"active","should_store":true,"reason":"...","suggested_action":"create","possible_duplicate_memory_id":"optional"}]}',
    "",
    input.conversationId ? `conversation_id: ${input.conversationId}` : "conversation_id: none",
    "",
    "Existing relevant memories:",
    formatExistingMemories(input.existingRelevantMemories ?? []),
    "",
    "Conversation messages:",
    input.messages.map((message) => `${message.role}: ${message.content}`).join("\n")
  ].join("\n");
}

function formatExistingMemories(memories: Memory[]): string {
  if (memories.length === 0) {
    return "none";
  }

  return memories
    .map((memory) => `- ${memory.id} | ${memory.memoryType} | ${memory.title}: ${memory.content}`)
    .join("\n");
}
