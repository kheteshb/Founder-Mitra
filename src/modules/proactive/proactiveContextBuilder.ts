import {
  listCommitments
} from "../../db/repositories/commitments";
import type { Commitment } from "../../db/repositories/commitments";
import { listMessagesForConversation } from "../../db/repositories/conversations";
import type { Message } from "../../db/repositories/conversations";
import { listDecisions } from "../../db/repositories/decisions";
import type { Decision } from "../../db/repositories/decisions";
import { listActiveMemory } from "../../db/repositories/memory";
import type { Memory } from "../../db/repositories/memory";
import type { Queryable } from "../../db/repositories/types";
import { PersonaContextSelector, type IntentClassification } from "../context";
import type { ProactiveEventType } from "./proactiveEventTypes";
import { getProactiveEventConfig } from "./proactiveEventTypes";
import type { ProactiveContext, ProactiveContextSummary } from "./proactiveTypes";

export interface ProactiveContextRepository {
  listActiveMemory(db: Queryable): Promise<Memory[]>;
  listCommitments(db: Queryable): Promise<Commitment[]>;
  listDecisions(db: Queryable): Promise<Decision[]>;
  listMessagesForConversation(db: Queryable, conversationId: string): Promise<Message[]>;
}

export interface ProactiveContextBuilderOptions {
  db: Queryable;
  repository?: ProactiveContextRepository;
  personaSelector?: Pick<PersonaContextSelector, "selectPersonaFiles">;
  now?: Date;
}

const defaultRepository: ProactiveContextRepository = {
  listActiveMemory,
  listCommitments,
  listDecisions,
  listMessagesForConversation
};

export class ProactiveContextBuilder {
  private readonly db: Queryable;

  private readonly repository: ProactiveContextRepository;

  private readonly personaSelector: Pick<PersonaContextSelector, "selectPersonaFiles">;

  private readonly now: Date;

  public constructor(options: ProactiveContextBuilderOptions) {
    this.db = options.db;
    this.repository = options.repository ?? defaultRepository;
    this.personaSelector = options.personaSelector ?? new PersonaContextSelector(options.db);
    this.now = options.now ?? new Date();
  }

  public async buildContext(input: {
    event_type: ProactiveEventType;
    conversation_id?: string;
  }): Promise<ProactiveContext> {
    const [activeMemory, commitments, decisions, recentMessages, personaSelection] = await Promise.all([
      this.repository.listActiveMemory(this.db),
      this.repository.listCommitments(this.db),
      this.repository.listDecisions(this.db),
      input.conversation_id
        ? this.repository.listMessagesForConversation(this.db, input.conversation_id)
        : Promise.resolve([]),
      this.personaSelector.selectPersonaFiles(buildIntentForEvent(input.event_type))
    ]);
    const activeCommitments = commitments.filter((commitment) => commitment.status === "open").slice(0, 10);
    const overdueCommitments = activeCommitments.filter((commitment) => isOverdue(commitment, this.now));
    const dueSoonCommitments = activeCommitments.filter((commitment) => isDueSoon(commitment, this.now));
    const missedCommitments = commitments.filter((commitment) => commitment.status === "missed").slice(0, 10);
    const context: Omit<ProactiveContext, "summary"> = {
      event_type: input.event_type,
      current_founder_state: activeMemory.filter((memory) => memory.memoryType === "current_state").slice(0, 6),
      active_commitments: activeCommitments,
      overdue_commitments: overdueCommitments,
      due_soon_commitments: dueSoonCommitments,
      missed_commitments: missedCommitments,
      cosmicq_context: activeMemory.filter((memory) => memory.memoryType === "cosmicq_company").slice(0, 8),
      recent_decisions: decisions.slice(0, 8),
      open_decisions: decisions.filter((decision) => decision.status === "open").slice(0, 8),
      founder_patterns: activeMemory
        .filter((memory) => memory.memoryType === "blindspot" || memory.memoryType === "founder_character")
        .slice(0, 8),
      recent_conversation_messages: recentMessages.slice(-16),
      persona_files: [
        ...personaSelection.foundational_persona_files,
        ...personaSelection.relevant_persona_files
      ]
    };

    return {
      ...context,
      summary: buildContextSummary(context)
    };
  }
}

export function buildIntentForEvent(eventType: ProactiveEventType): IntentClassification {
  const config = getProactiveEventConfig(eventType);

  return {
    primary_intent: config.personaIntent,
    secondary_intents: eventType === "product_focus_push"
      ? ["focus"]
      : eventType === "fundraising_followup"
        ? ["execution"]
        : [],
    confidence_score: 1,
    reason: `Proactive ${eventType} maps to ${config.personaIntent}.`,
    retrieval_hints: [eventType, config.personaIntent]
  };
}

function buildContextSummary(context: Omit<ProactiveContext, "summary">): ProactiveContextSummary {
  return {
    current_state_count: context.current_founder_state.length,
    active_commitment_count: context.active_commitments.length,
    overdue_commitment_count: context.overdue_commitments.length,
    due_soon_commitment_count: context.due_soon_commitments.length,
    missed_commitment_count: context.missed_commitments.length,
    cosmicq_memory_count: context.cosmicq_context.length,
    recent_decision_count: context.recent_decisions.length,
    open_decision_count: context.open_decisions.length,
    blindspot_count: context.founder_patterns.filter((memory) => memory.memoryType === "blindspot").length,
    recent_message_count: context.recent_conversation_messages.length,
    persona_file_slugs: context.persona_files.map((file) => file.slug)
  };
}

function isOverdue(commitment: Commitment, now: Date): boolean {
  return Boolean(commitment.dueAt && commitment.dueAt.getTime() < now.getTime());
}

function isDueSoon(commitment: Commitment, now: Date): boolean {
  if (!commitment.dueAt) {
    return false;
  }

  const twoDaysFromNow = now.getTime() + 2 * 24 * 60 * 60 * 1000;
  const dueAt = commitment.dueAt.getTime();
  return dueAt >= now.getTime() && dueAt <= twoDaysFromNow;
}
