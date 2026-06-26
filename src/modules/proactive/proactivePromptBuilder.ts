import { getPersonaMainText } from "../context";
import { getProactiveEventConfig } from "./proactiveEventTypes";
import type { ProactiveContext, ProactivePrompt } from "./proactiveTypes";

export class ProactivePromptBuilder {
  public buildPrompt(context: ProactiveContext): ProactivePrompt {
    const config = getProactiveEventConfig(context.event_type);

    return {
      systemInstruction: [
        "You are Sama Mentor.",
        "Generate a proactive mentor message for the founder.",
        "Be direct, concise, specific, high-agency, and action-oriented.",
        "Do not write generic motivation.",
        "Do not be fake-friendly.",
        "Use the provided context. Do not invent facts.",
        "End with one hard question or one concrete next move.",
        `Keep the message under ${config.maxResponseWords} words.`
      ].join("\n"),
      messages: [
        {
          role: "user",
          content: [
            `Event type: ${config.eventType}`,
            `Purpose: ${config.purpose}`,
            `Response behavior:\n${config.responseBehavior.map((item) => `- ${item}`).join("\n")}`,
            `Required context:\n${config.requiredContext.map((item) => `- ${item}`).join("\n")}`,
            formatMemories("Current founder state", context.current_founder_state),
            formatCommitments("Active commitments", context.active_commitments),
            formatCommitments("Overdue commitments", context.overdue_commitments),
            formatCommitments("Due soon commitments", context.due_soon_commitments),
            formatCommitments("Missed commitments", context.missed_commitments),
            formatMemories("Cosmic Q context", context.cosmicq_context),
            formatDecisions("Recent decisions", context.recent_decisions),
            formatDecisions("Open decisions", context.open_decisions),
            formatMemories("Founder patterns and blindspots", context.founder_patterns),
            formatRecentConversation(context),
            formatPersona(context),
            "Write the proactive message now. Return only the message."
          ].join("\n\n")
        }
      ]
    };
  }
}

function formatMemories(title: string, memories: ProactiveContext["current_founder_state"]): string {
  if (memories.length === 0) {
    return `${title}: none`;
  }

  return [
    `${title}:`,
    ...memories.map((memory) => `- [${memory.memoryType}] ${memory.title}: ${memory.content}`)
  ].join("\n");
}

function formatCommitments(title: string, commitments: ProactiveContext["active_commitments"]): string {
  if (commitments.length === 0) {
    return `${title}: none`;
  }

  return [
    `${title}:`,
    ...commitments.map((commitment) =>
      `- ${commitment.title}${commitment.description ? `: ${commitment.description}` : ""} (status ${commitment.status}${commitment.dueAt ? `, due ${commitment.dueAt.toISOString()}` : ""})`
    )
  ].join("\n");
}

function formatDecisions(title: string, decisions: ProactiveContext["recent_decisions"]): string {
  if (decisions.length === 0) {
    return `${title}: none`;
  }

  return [
    `${title}:`,
    ...decisions.map((decision) => `- ${decision.title}: ${decision.decision} (status ${decision.status})`)
  ].join("\n");
}

function formatRecentConversation(context: ProactiveContext): string {
  if (context.recent_conversation_messages.length === 0) {
    return "Recent conversation: none";
  }

  return [
    "Recent conversation:",
    ...context.recent_conversation_messages.map((message) => `- ${message.role}: ${message.content}`)
  ].join("\n");
}

function formatPersona(context: ProactiveContext): string {
  if (context.persona_files.length === 0) {
    return "Sama persona context: none";
  }

  return [
    "Sama persona context:",
    ...context.persona_files.map((file) => `- ${file.title} (${file.slug}): ${getPersonaMainText(file).slice(0, 1200)}`)
  ].join("\n");
}
