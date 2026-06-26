import { listOpenCommitments } from "../../db/repositories/commitments";
import type { Commitment } from "../../db/repositories/commitments";
import { listDecisions } from "../../db/repositories/decisions";
import type { Decision } from "../../db/repositories/decisions";
import type { Memory } from "../../db/repositories/memory";
import type { MemoryDocumentType } from "../../db/repositories/memoryDocuments";
import type { Queryable } from "../../db/repositories/types";
import { MemoryService, type MemoryRepository, type MemoryType } from "../memory";
import {
  MemoryDocumentService,
  type MemoryDocumentRepository
} from "../memoryDocuments";
import type { ContextMemory, MemorySelectionResult } from "./contextTypes";
import { mapCommitment, mapDecision, mapMemory, mapMemoryDocument } from "./contextTypes";
import type { Intent, IntentClassification } from "./intentTypes";

export interface MemoryContextRepository {
  listOpenCommitments(db: Queryable): Promise<Commitment[]>;
  listDecisions(db: Queryable): Promise<Decision[]>;
}

const defaultRepository: MemoryContextRepository = {
  listOpenCommitments,
  listDecisions
};

export interface MemoryContextSelectorOptions {
  db: Queryable;
  memoryRepository?: MemoryRepository;
  memoryDocumentRepository?: MemoryDocumentRepository;
  repository?: MemoryContextRepository;
  includeMemoryDocuments?: boolean;
  ownerId?: string;
}

export class MemoryContextSelector {
  private readonly db: Queryable;

  private readonly memoryService: MemoryService;

  private readonly memoryDocumentService?: MemoryDocumentService;

  private readonly repository: MemoryContextRepository;

  private readonly includeMemoryDocuments: boolean;

  private readonly ownerId?: string;

  public constructor(options: MemoryContextSelectorOptions) {
    this.db = options.db;
    this.memoryService = new MemoryService({ db: options.db, repository: options.memoryRepository });
    this.includeMemoryDocuments = options.includeMemoryDocuments ?? !options.memoryRepository;
    this.memoryDocumentService = this.includeMemoryDocuments
      ? new MemoryDocumentService({ db: options.db, repository: options.memoryDocumentRepository })
      : undefined;
    this.repository = options.repository ?? defaultRepository;
    this.ownerId = options.ownerId;
  }

  public async selectMemory(input: {
    userMessage: string;
    intent: IntentClassification;
    memoryLimit?: number;
    cosmicQLimit?: number;
    commitmentsLimit?: number;
    decisionsLimit?: number;
  }): Promise<MemorySelectionResult> {
    const memoryDocuments = this.memoryDocumentService
      ? await this.selectMemoryDocuments(input.intent, input.userMessage)
      : [];
    const allActive = memoryDocuments.length > 0 ? [] : await this.memoryService.listActiveMemory();
    const desiredTypes = getMemoryTypesForIntent(input.intent.primary_intent);
    const relevant = allActive
      .filter((memory) => desiredTypes.includes(memory.memoryType as MemoryType))
      .filter((memory) => memory.memoryType !== "cosmicq_company")
      .sort((left, right) => compareMemory(left, right, desiredTypes, input.userMessage))
      .slice(0, input.memoryLimit ?? 12)
      .map(mapMemory);
    const cosmicqContext = allActive
      .filter((memory) => memory.memoryType === "cosmicq_company")
      .sort(compareCosmicQMemory)
      .slice(0, input.cosmicQLimit ?? 8)
      .map(mapMemory);
    const commitments = (await this.repository.listOpenCommitments(this.db))
      .slice(0, input.commitmentsLimit ?? 8)
      .map(mapCommitment);
    const decisions = (await this.repository.listDecisions(this.db))
      .slice(0, input.decisionsLimit ?? 8)
      .map(mapDecision);

    return {
      memory_documents: memoryDocuments,
      relevant_user_memories: relevant,
      cosmicq_context: cosmicqContext,
      active_commitments: commitments,
      recent_decisions: decisions
    };
  }

  private async selectMemoryDocuments(intent: IntentClassification, userMessage: string) {
    const allActive = await this.memoryDocumentService?.getAllActiveMemoryDocuments(this.ownerId) ?? [];
    const desiredTypes = getMemoryDocumentTypesForIntent(intent, userMessage);
    const selected = desiredTypes
      .map((type) => allActive.find((document) => document.memoryType === type))
      .filter((document): document is NonNullable<typeof document> => Boolean(document));

    return selected.map(mapMemoryDocument);
  }
}

export function getMemoryTypesForIntent(intent: Intent): MemoryType[] {
  const always: MemoryType[] = ["current_state", "founder_character", "cosmicq_company"];

  switch (intent) {
    case "fundraising":
      return uniqueMemoryTypes([...always, "decision", "commitment"]);
    case "product":
    case "strategy":
      return uniqueMemoryTypes(["cosmicq_company", "current_state", "decision", "blindspot"]);
    case "emotional_reset":
      return uniqueMemoryTypes(["personal_character", "founder_character", "blindspot", "current_state"]);
    case "execution":
    case "focus":
      return uniqueMemoryTypes(["current_state", "commitment", "blindspot", "founder_character"]);
    case "memory_review":
      return uniqueMemoryTypes(["commitment", "decision", "current_state", ...always]);
    default:
      return uniqueMemoryTypes(always);
  }
}

function compareMemory(left: Memory, right: Memory, desiredTypes: MemoryType[], query: string): number {
  const leftTypeScore = typeScore(left, desiredTypes);
  const rightTypeScore = typeScore(right, desiredTypes);

  if (rightTypeScore !== leftTypeScore) {
    return rightTypeScore - leftTypeScore;
  }

  const leftTextScore = textMatchScore(left, query);
  const rightTextScore = textMatchScore(right, query);

  if (rightTextScore !== leftTextScore) {
    return rightTextScore - leftTextScore;
  }

  if (right.importanceScore !== left.importanceScore) {
    return right.importanceScore - left.importanceScore;
  }

  return right.updatedAt.getTime() - left.updatedAt.getTime();
}

function compareCosmicQMemory(left: Memory, right: Memory): number {
  const leftPriority = cosmicQPriority(left);
  const rightPriority = cosmicQPriority(right);

  if (rightPriority !== leftPriority) {
    return rightPriority - leftPriority;
  }

  if (right.importanceScore !== left.importanceScore) {
    return right.importanceScore - left.importanceScore;
  }

  return right.updatedAt.getTime() - left.updatedAt.getTime();
}

function typeScore(memory: Memory, desiredTypes: MemoryType[]): number {
  const index = desiredTypes.indexOf(memory.memoryType as MemoryType);
  return index === -1 ? 0 : desiredTypes.length - index;
}

function textMatchScore(memory: Memory, query: string): number {
  const queryTerms = query.toLowerCase().split(/\s+/u).filter((term) => term.length > 3);
  const haystack = `${memory.title} ${memory.content}`.toLowerCase();
  return queryTerms.filter((term) => haystack.includes(term)).length;
}

function cosmicQPriority(memory: Memory): number {
  const text = `${memory.title} ${memory.content}`.toLowerCase();
  const priorityTerms = ["vision", "product", "users", "market", "positioning", "investors", "team", "strategy", "risk"];
  return priorityTerms.filter((term) => text.includes(term)).length;
}

function uniqueMemoryTypes(types: MemoryType[]): MemoryType[] {
  return types.filter((type, index) => types.indexOf(type) === index);
}

export function getMemoryDocumentTypesForIntent(
  intent: Pick<IntentClassification, "primary_intent" | "secondary_intents">,
  userMessage = ""
): MemoryDocumentType[] {
  const primary = intent.primary_intent;
  const secondary = intent.secondary_intents;
  const text = userMessage.toLowerCase();
  const asksAboutSelf = /\b(myself|about me|do you know me|what do you know about me|who am i|what am i building|how i work|my pattern|my communication|my preference|i usually)\b/u.test(text);
  const asksAboutCosmicQ = /\b(cosmic q|cosmicq|what do you know about cosmic q|company|positioning|product|users|customer|market|progress|roadmap|strategy|founder of|building cosmic q)\b/u.test(text);

  switch (primary) {
    case "fundraising":
      return uniqueMemoryDocumentTypes(["current_working", "founder_persona", "cosmicq_progress"]);
    case "product":
    case "strategy":
      return uniqueMemoryDocumentTypes(["current_working", "cosmicq_progress", "founder_persona"]);
    case "execution":
    case "focus":
      return uniqueMemoryDocumentTypes(["current_working", "founder_persona"]);
    case "emotional_reset":
      return uniqueMemoryDocumentTypes(["current_working", "personal_persona", "founder_persona"]);
    case "memory_review":
      return uniqueMemoryDocumentTypes(["current_working", "founder_persona", "cosmicq_progress", "personal_persona"]);
    default:
      if (asksAboutSelf || secondary.includes("emotional_reset")) {
        return uniqueMemoryDocumentTypes(["current_working", "personal_persona", "founder_persona"]);
      }

      if (asksAboutCosmicQ) {
        return uniqueMemoryDocumentTypes(["current_working", "cosmicq_progress", "founder_persona"]);
      }

      return uniqueMemoryDocumentTypes(["current_working", "founder_persona", "cosmicq_progress"]);
  }
}

function uniqueMemoryDocumentTypes(types: MemoryDocumentType[]): MemoryDocumentType[] {
  return types.filter((type, index) => types.indexOf(type) === index);
}
