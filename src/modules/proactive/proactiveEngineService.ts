import { getDatabasePool } from "../../db/client";
import {
  addMessage,
  createConversation,
  type AddMessageInput,
  type Conversation,
  type CreateConversationInput,
  type Message
} from "../../db/repositories/conversations";
import type { Queryable } from "../../db/repositories/types";
import { createModelProvider, EmptyModelResponseError, type ModelProvider } from "../models";
import { getProactiveEventConfig, isProactiveEventType } from "./proactiveEventTypes";
import type { ProactiveEventType } from "./proactiveEventTypes";
import { ProactiveContextBuilder } from "./proactiveContextBuilder";
import { ProactivePromptBuilder } from "./proactivePromptBuilder";
import type {
  GenerateProactiveMessageInput,
  GenerateProactiveMessageOutput,
  ProactiveContext
} from "./proactiveTypes";
import { ProactiveValidationError } from "./proactiveTypes";

export interface ProactiveConversationRepository {
  createConversation(db: Queryable, input?: CreateConversationInput): Promise<Conversation>;
  addMessage(db: Queryable, input: AddMessageInput): Promise<Message>;
}

export interface ProactiveEngineServiceOptions {
  db: Queryable;
  modelProvider: ModelProvider;
  contextBuilder?: Pick<ProactiveContextBuilder, "buildContext">;
  promptBuilder?: ProactivePromptBuilder;
  repository?: ProactiveConversationRepository;
  now?: () => Date;
}

const defaultRepository: ProactiveConversationRepository = {
  createConversation,
  addMessage
};

export class ProactiveEngineService {
  private readonly db: Queryable;

  private readonly modelProvider: ModelProvider;

  private readonly contextBuilder: Pick<ProactiveContextBuilder, "buildContext">;

  private readonly promptBuilder: ProactivePromptBuilder;

  private readonly repository: ProactiveConversationRepository;

  private readonly now: () => Date;

  public constructor(options: ProactiveEngineServiceOptions) {
    this.db = options.db;
    this.modelProvider = options.modelProvider;
    this.contextBuilder = options.contextBuilder ?? new ProactiveContextBuilder({ db: options.db });
    this.promptBuilder = options.promptBuilder ?? new ProactivePromptBuilder();
    this.repository = options.repository ?? defaultRepository;
    this.now = options.now ?? (() => new Date());
  }

  public async generateProactiveMessage(
    input: GenerateProactiveMessageInput
  ): Promise<GenerateProactiveMessageOutput> {
    const eventType = validateEventType(input.event_type);
    const config = getProactiveEventConfig(eventType);
    const dryRun = Boolean(input.dryRun);
    const context = await this.contextBuilder.buildContext({
      event_type: eventType,
      conversation_id: input.conversation_id
    });
    const prompt = this.promptBuilder.buildPrompt(context);
    const modelOutput = await this.modelProvider.generateText({
      systemInstruction: prompt.systemInstruction,
      messages: prompt.messages,
      temperature: 0.35,
      maxOutputTokens: Math.max(120, config.maxResponseWords * 2),
      metadata: {
        runtime: "sama_mentor_proactive",
        event_type: eventType
      }
    });
    const message = modelOutput.text.trim();

    if (!message) {
      throw new EmptyModelResponseError("Proactive mentor generation returned an empty response.");
    }

    if (dryRun) {
      return {
        event_type: eventType,
        conversation_id: input.conversation_id,
        message,
        context_summary: context.summary,
        debug_info: input.debug ? buildDebugInfo(context, prompt, modelOutput.usage) : undefined,
        dryRun: true
      };
    }

    const conversationId = input.conversation_id ?? (await this.createProactiveConversation(eventType)).id;
    const assistantMessage = await this.repository.addMessage(this.db, {
      conversationId,
      role: "assistant",
      content: message,
      metadataJson: {
        proactive: true,
        event_type: eventType,
        generated_at: this.now().toISOString(),
        context_summary: context.summary,
        ...(input.metadataJson ?? {})
      }
    });

    return {
      event_type: eventType,
      conversation_id: conversationId,
      assistant_message_id: assistantMessage.id,
      message,
      context_summary: context.summary,
      debug_info: input.debug ? buildDebugInfo(context, prompt, modelOutput.usage) : undefined,
      dryRun: false
    };
  }

  private async createProactiveConversation(eventType: ProactiveEventType): Promise<Conversation> {
    const config = getProactiveEventConfig(eventType);

    if (!config.createConversationIfMissing) {
      throw new ProactiveValidationError(`Conversation is required for proactive event "${eventType}".`);
    }

    return this.repository.createConversation(this.db, {
      title: config.defaultTitle,
      metadataJson: {
        proactive: true,
        event_type: eventType
      }
    });
  }
}

export function createDefaultProactiveEngine(): ProactiveEngineService {
  const db = getDatabasePool();
  return new ProactiveEngineService({
    db,
    modelProvider: createModelProvider(),
    contextBuilder: new ProactiveContextBuilder({ db })
  });
}

function validateEventType(eventType: string): ProactiveEventType {
  if (isProactiveEventType(eventType)) {
    return eventType;
  }

  throw new ProactiveValidationError(`Unsupported proactive event type "${eventType}".`);
}

function buildDebugInfo(context: ProactiveContext, prompt: ReturnType<ProactivePromptBuilder["buildPrompt"]>, usage: unknown): unknown {
  return {
    context,
    prompt,
    model_usage: usage
  };
}
