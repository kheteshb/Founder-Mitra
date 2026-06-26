import type { MemoryDocument } from "../../db/repositories/memoryDocuments";
import type { MemoryDocumentUpdateModelInputMessage } from "./memoryDocumentTypes";

export interface BuildMemoryDocumentUpdatePromptInput {
  conversationId?: string;
  latestMessages: MemoryDocumentUpdateModelInputMessage[];
  currentMemoryDocuments: Array<Pick<MemoryDocument, "memoryType" | "title" | "slug" | "mainText">>;
}

export function buildMemoryDocumentUpdatePrompt(input: BuildMemoryDocumentUpdatePromptInput): string {
  return [
    "# Task",
    "You are the conservative memory update agent for Sama Mentor.",
    "Read the latest conversation exchange and the current four living memory documents.",
    "Decide which documents need a markdown rewrite.",
    "",
    "# Rules",
    "- Return strict JSON only. No markdown fences. No commentary outside JSON.",
    "- Be conservative. Do not store random small talk.",
    "- Do not rewrite identity from one weak signal.",
    "- Preserve existing useful content and section headings.",
    "- Do not preserve stale tactical menus, constrained-choice phrasing, or option lists separated by pipes.",
    "- Do not preserve stale ideal-customer profile, go-to-market, customer segment, pricing, metrics, fundraising, hiring, roadmap, or product-wedge assumptions unless the latest exchange explicitly confirms them.",
    "- If old current_working content contains forced option menus or speculative tactical plans, remove or soften them during the rewrite.",
    "- Update current_working aggressively for active priorities, commitments, bottlenecks, advice, and open loops.",
    "- Update cosmicq_progress for product, positioning, users, strategy, fundraising, roadmap, risks, and company progress.",
    "- Update founder_persona for durable founder traits, repeated patterns, ambition, execution, judgment, and blindspots.",
    "- Update personal_persona only for durable personal thinking, communication, habit, energy, or emotional patterns.",
    "- If the user explicitly says their name, store it in personal_persona.",
    "- If the user explicitly describes Cosmic Q's vision, product, mission, or current company context, store that in cosmicq_progress.",
    "- If the user says they want Sama Mentor's help executing or building, store the active working relationship in current_working.",
    "- Do not infer ideal-customer profile, customer segment, pricing, go-to-market, fundraising status, roadmap, revenue, metrics, or product direction unless the user explicitly says it.",
    "- Do not turn identity/context onboarding into strategy advice.",
    "- Remove stale current working items when the latest exchange makes them obsolete.",
    "- Store Sama advice in current_working only when it changes active execution.",
    "- If nothing useful changed, return status no_change and should_update false for every update.",
    "",
    "# Output Schema",
    JSON.stringify({
      status: "updated | no_change",
      updates: [{
        memory_type: "personal_persona | founder_persona | cosmicq_progress | current_working",
        should_update: true,
        updated_markdown: "# Full rewritten markdown document",
        change_summary: "Concise explanation of what changed",
        confidence_score: 0.8
      }],
      global_summary: "Overall memory update summary"
    }, null, 2),
    "",
    "# Conversation",
    input.conversationId ? `conversation_id: ${input.conversationId}` : "conversation_id: unknown",
    formatMessages(input.latestMessages),
    "",
    "# Current Memory Documents",
    ...input.currentMemoryDocuments.map(formatMemoryDocumentForPrompt)
  ].join("\n");
}

function formatMessages(messages: MemoryDocumentUpdateModelInputMessage[]): string {
  if (messages.length === 0) {
    return "- No messages provided.";
  }

  return messages.map((message) => [
    `## Message ${message.id ?? "unknown"}`,
    `role: ${message.role}`,
    message.created_at ? `created_at: ${formatDateValue(message.created_at)}` : undefined,
    "content:",
    message.content
  ].filter(Boolean).join("\n")).join("\n\n");
}

function formatMemoryDocumentForPrompt(document: Pick<MemoryDocument, "memoryType" | "title" | "slug" | "mainText">): string {
  return [
    `## ${document.title}`,
    `memory_type: ${document.memoryType}`,
    `slug: ${document.slug}`,
    "current_markdown:",
    document.mainText
  ].join("\n");
}

function formatDateValue(value: string | Date): string {
  return value instanceof Date ? value.toISOString() : value;
}
