import { getDatabasePool } from "../../db/client";
import {
  addMessage,
  createConversation,
  listMessagesForConversation,
  updateMessageMetadata,
  type AddMessageInput,
  type Conversation,
  type CreateConversationInput,
  type Message
} from "../../db/repositories/conversations";
import type { JsonObject, Queryable } from "../../db/repositories/types";
import {
  EmptyModelResponseError,
  StructuredOutputParseError,
  createModelProvider,
  type GenerateTextInput,
  type GenerateTextOutput,
  type ModelProvider
} from "../models";
import { approximateWordCount, ContextEngine, mapConversationMessage, type BuildContextInput, type ContextBundle, type ContextConversationMessage } from "../context";
import { MemoryExtractionService, type MemoryProcessingReport } from "../memory";
import {
  MemoryDocumentUpdateService,
  type MemoryDocumentUpdateResult
} from "../memoryDocuments";
import {
  ConversationGovernor,
  type ConversationGovernorResult
} from "./conversationGovernor";
import { EscalationGate } from "./escalationGate";
import { FastSamaRuntime, maxTokensForFastMode } from "./fastSamaRuntime";
import { FastSamaPromptBuilder } from "./fastSamaPromptBuilder";
import { MentorCriticService } from "./mentorCriticService";
import type { MentorCriticDebugInfo, MentorCriticResult } from "./mentorCriticTypes";
import { MentorPromptBuilder } from "./mentorPromptBuilder";
import { MentorRevisionPromptBuilder } from "./mentorRevisionPromptBuilder";
import {
  ResponseConstraintGate,
  shouldApplyResponseConstraints,
  type ResponseConstraintGateResult
} from "./responseConstraintGate";
import { ResponseModeResolver } from "./responseModeResolver";
import type { EscalationDecision, ResponseModeClassification } from "./responseModeTypes";
import {
  buildContextSummary,
  MentorValidationError,
  type HandleUserMessageInput,
  type HandleUserMessageOutput,
  type HandleUserMessageStreamInput,
  type RuntimeTraceStep
} from "./mentorTypes";

export interface MentorConversationRepository {
  createConversation(db: Queryable, input?: CreateConversationInput): Promise<Conversation>;
  addMessage(db: Queryable, input: AddMessageInput): Promise<Message>;
  updateMessageMetadata(db: Queryable, messageId: string, metadataJson: Record<string, unknown>): Promise<Message | null>;
  listMessagesForConversation(db: Queryable, conversationId: string): Promise<Message[]>;
}

export interface MentorRuntimeServiceOptions {
  db: Queryable;
  modelProvider: ModelProvider;
  contextEngine?: Pick<ContextEngine, "buildContext">;
  promptBuilder?: MentorPromptBuilder;
  responseModeResolver?: ResponseModeResolver;
  escalationGate?: EscalationGate;
  fastSamaRuntime?: FastSamaRuntime;
  criticService?: Pick<MentorCriticService, "evaluateResponse">;
  revisionPromptBuilder?: MentorRevisionPromptBuilder;
  memoryProcessingService?: Pick<MemoryExtractionService, "processConversationForMemory">;
  memoryDocumentUpdateService?: Pick<MemoryDocumentUpdateService, "processConversationForMemoryDocuments">;
  conversationGovernor?: ConversationGovernor;
  responseConstraintGate?: ResponseConstraintGate;
  repository?: MentorConversationRepository;
  runCritic?: boolean;
  memoryWriteback?: boolean;
}

const defaultRepository: MentorConversationRepository = {
  createConversation,
  addMessage,
  updateMessageMetadata,
  listMessagesForConversation
};

export class MentorRuntimeService {
  private readonly db: Queryable;

  private readonly modelProvider: ModelProvider;

  private readonly contextEngine: Pick<ContextEngine, "buildContext">;

  private readonly promptBuilder: MentorPromptBuilder;

  private readonly responseModeResolver: ResponseModeResolver;

  private readonly escalationGate: EscalationGate;

  private readonly fastSamaRuntime: FastSamaRuntime;

  private readonly fastPromptBuilder: FastSamaPromptBuilder;

  private readonly criticService: Pick<MentorCriticService, "evaluateResponse">;

  private readonly revisionPromptBuilder: MentorRevisionPromptBuilder;

  private readonly memoryProcessingService: Pick<MemoryExtractionService, "processConversationForMemory">;

  private readonly memoryDocumentUpdateService?: Pick<MemoryDocumentUpdateService, "processConversationForMemoryDocuments">;

  private readonly conversationGovernor: ConversationGovernor;

  private readonly responseConstraintGate: ResponseConstraintGate;

  private readonly repository: MentorConversationRepository;

  private readonly defaultRunCritic: boolean;

  private readonly defaultMemoryWriteback: boolean;

  public constructor(options: MentorRuntimeServiceOptions) {
    this.db = options.db;
    this.modelProvider = options.modelProvider;
    this.contextEngine = options.contextEngine ?? new ContextEngine({ db: options.db });
    this.promptBuilder = options.promptBuilder ?? new MentorPromptBuilder();
    this.responseModeResolver = options.responseModeResolver ?? new ResponseModeResolver();
    this.escalationGate = options.escalationGate ?? new EscalationGate();
    this.fastSamaRuntime = options.fastSamaRuntime ?? new FastSamaRuntime(options.modelProvider);
    this.fastPromptBuilder = new FastSamaPromptBuilder();
    this.criticService = options.criticService ?? new MentorCriticService({ modelProvider: options.modelProvider });
    this.revisionPromptBuilder = options.revisionPromptBuilder ?? new MentorRevisionPromptBuilder();
    this.memoryProcessingService = options.memoryProcessingService ?? new MemoryExtractionService({
      db: options.db,
      modelProvider: options.modelProvider
    });
    this.memoryDocumentUpdateService = options.memoryDocumentUpdateService ?? (options.memoryProcessingService
      ? undefined
      : new MemoryDocumentUpdateService({
          db: options.db,
          modelProvider: options.modelProvider
        }));
    this.conversationGovernor = options.conversationGovernor ?? new ConversationGovernor();
    this.responseConstraintGate = options.responseConstraintGate ?? new ResponseConstraintGate();
    this.repository = options.repository ?? defaultRepository;
    this.defaultRunCritic = options.runCritic ?? true;
    this.defaultMemoryWriteback = options.memoryWriteback ?? true;
  }

  public async handleUserMessage(input: HandleUserMessageInput): Promise<HandleUserMessageOutput> {
    const runtimeTrace: RuntimeTraceStep[] = [];
    const message = normalizeMessage(input.message);
    const conversation = input.conversation_id ? undefined : await this.createConversation(message);
    const conversationId = input.conversation_id ?? conversation?.id ?? "";
    runtimeTrace.push({
      step: "conversation_create_or_load",
      status: "ok",
      conversation_id: conversationId,
      created: !input.conversation_id
    });
    const userMessage = await this.repository.addMessage(this.db, {
      conversationId,
      role: "user",
      content: message
    });
    runtimeTrace.push({
      step: "save_user_message",
      status: "ok",
      message_id: userMessage.id
    });
    const responseMode = this.responseModeResolver.resolve(message);
    runtimeTrace.push({
      step: "response_mode_resolver",
      status: "ok",
      response_mode: responseMode.response_mode,
      primary_intent: responseMode.intent.primary_intent,
      secondary_intents: responseMode.intent.secondary_intents,
      current_working_memory_acted_on: responseMode.current_working_memory_should_act,
      current_working_memory_action_reason: responseMode.current_working_memory_action_reason
    });
    const escalation = this.escalationGate.decide(responseMode);
    runtimeTrace.push({
      step: "escalation_gate",
      status: "ok",
      answer_fast: escalation.answer_fast,
      deep_context_required: escalation.deep_context_required,
      reason: escalation.reason
    });

    if (escalation.answer_fast) {
      return await this.handleFastPath({
        input,
        message,
        conversationId,
        userMessage,
        responseMode,
        escalation,
        runtimeTrace
      });
    }

    const contextBundle = await this.contextEngine.buildContext({
      user_message: message,
      conversation_id: conversationId,
      debug: input.debug,
      include_sources: responseMode.response_mode === "source_grounded"
    } satisfies BuildContextInput);
    const groundedContextBundle = applyResponseModeRules(contextBundle, responseMode);
    runtimeTrace.push({
      step: "intent_classification",
      status: "ok",
      primary_intent: groundedContextBundle.intent.primary_intent,
      secondary_intents: groundedContextBundle.intent.secondary_intents
    });
    runtimeTrace.push({
      step: "context_build",
      status: "ok",
      foundational_count: groundedContextBundle.foundational_persona_files.length,
      relevant_persona_count: groundedContextBundle.relevant_persona_files.length,
      source_excerpt_count: groundedContextBundle.relevant_source_chunks.length,
      memory_count: (groundedContextBundle.memory_documents ?? []).length + groundedContextBundle.relevant_user_memories.length + groundedContextBundle.cosmicq_context.length,
      memory_document_count: groundedContextBundle.memory_documents?.length ?? 0
    });
    const prompt = this.promptBuilder.buildPrompt({
      contextBundle: groundedContextBundle,
      userMessage: message
    });
    runtimeTrace.push({
      step: "prompt_build",
      status: "ok",
      approx_words: approximateWordCount(prompt.systemInstruction) + approximateWordCount(prompt.messages)
    });
    const modelOutput = await this.modelProvider.generateText({
      systemInstruction: prompt.systemInstruction,
      messages: prompt.messages,
      temperature: 0.35,
      maxOutputTokens: 1800,
      metadata: {
        conversation_id: conversationId,
        intent: groundedContextBundle.intent.primary_intent,
        response_mode: responseMode.response_mode,
        reasoning_effort: "low",
        runtime: "sama_mentor"
      }
    });
    runtimeTrace.push({
      step: "mentor_model_call",
      status: "ok",
      model_provider: this.modelProvider.name,
      model: extractModelFromUsage(modelOutput.usage)
    });
    const draftResponse = modelOutput.text.trim();

    if (!draftResponse) {
      throw new EmptyModelResponseError("Sama Mentor returned an empty response.");
    }

    const initialConstraintOutcome = await this.runResponseConstraintGate({
      userMessage: message,
      response: draftResponse,
      responseMode,
      allowRegeneration: true
    });
    runtimeTrace.push({
      step: "response_constraint_gate",
      status: initialConstraintOutcome.status,
      issues: initialConstraintOutcome.issues,
      word_count: initialConstraintOutcome.wordCount,
      question_count: initialConstraintOutcome.questionCount,
      bullet_count: initialConstraintOutcome.bulletCount
    });
    const governorOutcome = await this.runConversationGovernor({
      userMessage: message,
      response: initialConstraintOutcome.response,
      responseMode,
      allowRevision: true,
      streaming: false
    });
    runtimeTrace.push({
      step: "conversation_governor",
      status: governorOutcome.status,
      issues: governorOutcome.issues,
      question_count: governorOutcome.questionCount,
      bullet_count: governorOutcome.bulletCount,
      visual_segment_count: governorOutcome.visualSegmentCount
    });

    const criticOutcome = await this.runCriticAndMaybeRevise({
      enabled: this.shouldRunCritic(input.runCritic, responseMode),
      skippedReason: this.criticSkippedReason(input.runCritic, responseMode),
      userMessage: message,
      draftResponse: governorOutcome.response,
      contextBundle: groundedContextBundle,
      draftUsage: modelOutput.usage
    });
    const finalConstraintOutcome = await this.runResponseConstraintGate({
      userMessage: message,
      response: criticOutcome.finalResponse,
      responseMode,
      allowRegeneration: false
    });
    const finalResponse = finalConstraintOutcome.response;
    runtimeTrace.push({
      step: "response_constraint_gate_final",
      status: finalConstraintOutcome.status,
      issues: finalConstraintOutcome.issues,
      word_count: finalConstraintOutcome.wordCount,
      question_count: finalConstraintOutcome.questionCount,
      bullet_count: finalConstraintOutcome.bulletCount
    });
    runtimeTrace.push({
      step: "critic",
      status: criticOutcome.criticStatus,
      error: criticOutcome.criticDebug.critic_error
    });

    let assistantMessage = await this.repository.addMessage(this.db, {
      conversationId,
      role: "assistant",
      content: finalResponse,
      metadataJson: {
        intent: groundedContextBundle.intent.primary_intent,
        response_mode: responseMode.response_mode,
        path: "deep",
        critic_pass: criticOutcome.criticDebug.critic_result?.pass ?? null,
        response_source: criticOutcome.criticDebug.final_response_source,
        conversation_governor: buildGovernorMetadata(governorOutcome),
        response_constraint_gate: buildConstraintGateMetadata(finalConstraintOutcome)
      }
    });
    runtimeTrace.push({
      step: "save_assistant_message",
      status: "ok",
      assistant_message_id: assistantMessage.id
    });
    const memoryWriteback = await this.runMemoryWriteback({
      enabled: this.shouldRunMemoryWriteback(input.memoryWriteback, responseMode),
      conversationId,
      userMessageId: userMessage.id,
      assistantMessageId: assistantMessage.id,
      userMessage: message,
      finalResponse,
      skippedReason: this.memoryWritebackSkippedReason(input.memoryWriteback, responseMode)
    });
    runtimeTrace.push({
      step: "memory_writeback",
      status: memoryWriteback.status,
      candidates_count: memoryWriteback.report?.candidatesCount ?? 0,
      memory_documents_updated: memoryWriteback.documentReport?.memoryTypesUpdated ?? [],
      created_count: memoryWriteback.report?.createdCount ?? 0,
      updated_count: memoryWriteback.report?.updatedCount ?? 0,
      ignored_count: memoryWriteback.report?.ignoredCount ?? 0,
      skipped_reason: memoryWriteback.skippedReason,
      error: memoryWriteback.error?.message
    });
    assistantMessage = await this.repository.updateMessageMetadata(this.db, assistantMessage.id, {
      ...assistantMessage.metadataJson,
      memory_writeback: buildMemoryWritebackMetadata(memoryWriteback),
      memory_document_writeback: buildMemoryDocumentWritebackMetadata(memoryWriteback)
    }) ?? assistantMessage;

    return {
      conversation_id: conversationId,
      message_id: userMessage.id,
      assistant_message_id: assistantMessage.id,
      response: finalResponse,
      intent: groundedContextBundle.intent,
      context_summary: buildContextSummary(groundedContextBundle),
      debug_info: input.debug
        ? buildDebugInfo(
            groundedContextBundle,
            prompt,
            modelOutput.usage,
            criticOutcome.criticDebug,
            memoryWriteback,
            runtimeTrace,
            Boolean(input.showPrompt),
            {
              responseMode,
              escalation,
              fastPathUsed: false,
              deepContextUsed: true,
              governor: governorOutcome,
              responseConstraintGate: finalConstraintOutcome,
              streamingUsed: false
            }
          )
        : undefined
    };
  }

  public async handleUserMessageStream(input: HandleUserMessageStreamInput): Promise<HandleUserMessageOutput> {
    const runtimeTrace: RuntimeTraceStep[] = [];
    const emitTrace = async (step: RuntimeTraceStep): Promise<void> => {
      const labeledStep = withRuntimeTraceLabel(step);
      runtimeTrace.push(labeledStep);
      await input.onRuntimeEvent?.(labeledStep);
    };
    const message = normalizeMessage(input.message);
    const conversation = input.conversation_id ? undefined : await this.createConversation(message);
    const conversationId = input.conversation_id ?? conversation?.id ?? "";
    await emitTrace({
      step: "conversation_create_or_load",
      status: "ok",
      conversation_id: conversationId,
      created: !input.conversation_id
    });
    const userMessage = await this.repository.addMessage(this.db, {
      conversationId,
      role: "user",
      content: message
    });
    await emitTrace({
      step: "save_user_message",
      status: "ok",
      message_id: userMessage.id
    });
    const responseMode = this.responseModeResolver.resolve(message);
    await emitTrace({
      step: "response_mode_resolver",
      status: "ok",
      response_mode: responseMode.response_mode,
      primary_intent: responseMode.intent.primary_intent,
      secondary_intents: responseMode.intent.secondary_intents,
      current_working_memory_acted_on: responseMode.current_working_memory_should_act,
      current_working_memory_action_reason: responseMode.current_working_memory_action_reason
    });
    const escalation = this.escalationGate.decide(responseMode);
    await emitTrace({
      step: "escalation_gate",
      status: "ok",
      answer_fast: escalation.answer_fast,
      deep_context_required: escalation.deep_context_required,
      reason: escalation.reason
    });

    if (escalation.answer_fast) {
      const recentMessages = await this.getRecentConversationMessages(conversationId, 4);
      const contextBundle = buildFastContextBundle(responseMode, recentMessages);
      await emitTrace({
        step: "intent_classification",
        status: "ok",
        primary_intent: responseMode.intent.primary_intent,
        secondary_intents: responseMode.intent.secondary_intents
      });
      await emitTrace({
        step: "context_build",
        status: "skipped_fast_path",
        foundational_count: 0,
        relevant_persona_count: 0,
        source_excerpt_count: 0,
        memory_count: 0,
        memory_document_count: 0
      });
      const prompt = this.fastPromptBuilder.buildPrompt({
        userMessage: message,
        classification: responseMode,
        recentMessages
      });
      await emitTrace({
        step: "prompt_build",
        status: "ok",
        approx_words: approximateWordCount(prompt.systemInstruction) + approximateWordCount(prompt.messages),
        fast_path: true
      });
      const constraintsWouldApply = shouldApplyResponseConstraints(responseMode.response_mode);
      const deferStreamingForConstraints = false;
      await emitTrace({
        step: "generation",
        status: "running",
        model_provider: this.modelProvider.name,
        stream_deferred_for_constraints: deferStreamingForConstraints,
        constraints_post_stream: constraintsWouldApply
      });
      const modelOutput = await this.generateTextMaybeStreaming({
        systemInstruction: prompt.systemInstruction,
        messages: prompt.messages,
        temperature: 0.3,
        maxOutputTokens: maxTokensForFastMode(responseMode.response_mode),
        metadata: {
          conversation_id: conversationId,
          response_mode: responseMode.response_mode,
          reasoning_effort: "minimal",
          runtime: "sama_mentor_fast_stream"
        }
      }, deferStreamingForConstraints ? undefined : input.onToken);
      await emitTrace({
        step: "generation",
        status: "done",
        model_provider: this.modelProvider.name,
        model: extractModelFromUsage(modelOutput.usage),
        timing: extractStreamTimingFromUsage(modelOutput.usage)
      });
      await input.onGenerationComplete?.({ conversation_id: conversationId });
      await emitTrace({
        step: "mentor_model_call",
        status: "ok",
        model_provider: this.modelProvider.name,
        model: extractModelFromUsage(modelOutput.usage),
        streamed: Boolean(input.onToken && this.modelProvider.streamText && !deferStreamingForConstraints),
        stream_deferred_for_constraints: deferStreamingForConstraints
      });
      const draftResponse = modelOutput.text.trim();

      if (!draftResponse) {
        throw new EmptyModelResponseError("Sama Mentor returned an empty response.");
      }

      const initialConstraintOutcome = this.evaluateResponseConstraintGateWithoutMutation({
        userMessage: message,
        response: draftResponse,
        responseMode
      });
      await emitTrace({
        step: "response_constraint_gate",
        status: initialConstraintOutcome.status,
        issues: initialConstraintOutcome.issues,
        word_count: initialConstraintOutcome.wordCount,
        question_count: initialConstraintOutcome.questionCount,
        bullet_count: initialConstraintOutcome.bulletCount
      });
      const governorOutcome = await this.runConversationGovernor({
        userMessage: message,
        response: initialConstraintOutcome.response,
        responseMode,
        allowRevision: false,
        streaming: true
      });
      await emitTrace({
        step: "conversation_governor",
        status: governorOutcome.status,
        issues: governorOutcome.issues,
        question_count: governorOutcome.questionCount,
        bullet_count: governorOutcome.bulletCount,
        visual_segment_count: governorOutcome.visualSegmentCount
      });

      const criticOutcome = await this.runCriticWithoutRevision({
        enabled: false,
        skippedReason: "Critic skipped for streamed response to keep chat interactive.",
        userMessage: message,
        draftResponse: governorOutcome.response,
        contextBundle,
        draftUsage: modelOutput.usage
      });
      const finalConstraintOutcome = this.evaluateResponseConstraintGateWithoutMutation({
        userMessage: message,
        response: criticOutcome.finalResponse,
        responseMode
      });
      const finalResponse = finalConstraintOutcome.response;
      await emitTrace({
        step: "response_constraint_gate_final",
        status: finalConstraintOutcome.status,
        issues: finalConstraintOutcome.issues,
        word_count: finalConstraintOutcome.wordCount,
        question_count: finalConstraintOutcome.questionCount,
        bullet_count: finalConstraintOutcome.bulletCount
      });
      if (deferStreamingForConstraints) {
        await input.onToken?.(finalResponse);
      }
      await emitTrace({
        step: "critic",
        status: criticOutcome.criticStatus,
        skipped_reason: criticOutcome.criticDebug.critic_skipped_reason,
        error: criticOutcome.criticDebug.critic_error
      });
      let assistantMessage = await this.repository.addMessage(this.db, {
        conversationId,
        role: "assistant",
        content: finalResponse,
        metadataJson: {
          intent: responseMode.intent.primary_intent,
          response_mode: responseMode.response_mode,
          path: "fast",
          streamed: true,
          critic_pass: criticOutcome.criticDebug.critic_result?.pass ?? null,
          response_source: criticOutcome.criticDebug.final_response_source,
          conversation_governor: buildGovernorMetadata(governorOutcome),
          response_constraint_gate: buildConstraintGateMetadata(finalConstraintOutcome)
        }
      });
      await emitTrace({
        step: "save_assistant_message",
        status: "ok",
        assistant_message_id: assistantMessage.id
      });
      const memoryWriteback = this.queueStreamingMemoryWriteback({
        enabled: this.shouldRunMemoryWriteback(input.memoryWriteback, responseMode),
        conversationId,
        userMessageId: userMessage.id,
        assistantMessageId: assistantMessage.id,
        userMessage: message,
        finalResponse,
        skippedReason: this.memoryWritebackSkippedReason(input.memoryWriteback, responseMode),
        baseMetadata: assistantMessage.metadataJson
      });
      await emitTrace({
        step: "memory_writeback",
        status: memoryWriteback.status,
        candidates_count: memoryWriteback.report?.candidatesCount ?? 0,
        memory_documents_updated: memoryWriteback.documentReport?.memoryTypesUpdated ?? [],
        created_count: memoryWriteback.report?.createdCount ?? 0,
        updated_count: memoryWriteback.report?.updatedCount ?? 0,
        ignored_count: memoryWriteback.report?.ignoredCount ?? 0,
        skipped_reason: memoryWriteback.skippedReason,
        error: memoryWriteback.error?.message
      });
      return {
        conversation_id: conversationId,
        message_id: userMessage.id,
        assistant_message_id: assistantMessage.id,
        response: finalResponse,
        intent: responseMode.intent,
        context_summary: buildContextSummary(contextBundle),
        debug_info: input.debug
          ? buildDebugInfo(
              contextBundle,
              prompt,
              modelOutput.usage,
              criticOutcome.criticDebug,
              memoryWriteback,
              runtimeTrace,
              Boolean(input.showPrompt),
              {
                responseMode,
                escalation,
                fastPathUsed: true,
                deepContextUsed: false,
                governor: governorOutcome,
                responseConstraintGate: finalConstraintOutcome,
                streamingUsed: true
              }
            )
          : undefined
      };
    }

    await emitTrace({
      step: "context_build",
      status: "running"
    });
    const contextBundle = await this.contextEngine.buildContext({
      user_message: message,
      conversation_id: conversationId,
      debug: input.debug,
      include_sources: responseMode.response_mode === "source_grounded"
    } satisfies BuildContextInput);
    const groundedContextBundle = applyResponseModeRules(contextBundle, responseMode);
    await emitTrace({
      step: "intent_classification",
      status: "ok",
      primary_intent: groundedContextBundle.intent.primary_intent,
      secondary_intents: groundedContextBundle.intent.secondary_intents
    });
    await emitTrace({
      step: "context_build",
      status: "ok",
      foundational_count: groundedContextBundle.foundational_persona_files.length,
      relevant_persona_count: groundedContextBundle.relevant_persona_files.length,
      source_excerpt_count: groundedContextBundle.relevant_source_chunks.length,
      memory_count: (groundedContextBundle.memory_documents ?? []).length + groundedContextBundle.relevant_user_memories.length + groundedContextBundle.cosmicq_context.length,
      memory_document_count: groundedContextBundle.memory_documents?.length ?? 0
    });
    const prompt = this.promptBuilder.buildPrompt({
      contextBundle: groundedContextBundle,
      userMessage: message
    });
    await emitTrace({
      step: "prompt_build",
      status: "ok",
      approx_words: approximateWordCount(prompt.systemInstruction) + approximateWordCount(prompt.messages)
    });
    const constraintsWouldApply = shouldApplyResponseConstraints(responseMode.response_mode);
    const deferStreamingForConstraints = false;
    await emitTrace({
      step: "generation",
      status: "running",
      model_provider: this.modelProvider.name,
      stream_deferred_for_constraints: deferStreamingForConstraints,
      constraints_post_stream: constraintsWouldApply
    });
    const modelOutput = await this.generateTextMaybeStreaming({
      systemInstruction: prompt.systemInstruction,
      messages: prompt.messages,
      temperature: 0.35,
      maxOutputTokens: 1400,
      metadata: {
        conversation_id: conversationId,
        intent: groundedContextBundle.intent.primary_intent,
        response_mode: responseMode.response_mode,
        reasoning_effort: "low",
        runtime: "sama_mentor_stream"
      }
    }, deferStreamingForConstraints ? undefined : input.onToken);
    await emitTrace({
      step: "generation",
      status: "done",
      model_provider: this.modelProvider.name,
      model: extractModelFromUsage(modelOutput.usage),
      timing: extractStreamTimingFromUsage(modelOutput.usage)
    });
    await input.onGenerationComplete?.({ conversation_id: conversationId });
    await emitTrace({
      step: "mentor_model_call",
      status: "ok",
      model_provider: this.modelProvider.name,
      model: extractModelFromUsage(modelOutput.usage),
      streamed: Boolean(input.onToken && this.modelProvider.streamText && !deferStreamingForConstraints),
      stream_deferred_for_constraints: deferStreamingForConstraints
    });
    const draftResponse = modelOutput.text.trim();

    if (!draftResponse) {
      throw new EmptyModelResponseError("Sama Mentor returned an empty response.");
    }

      const initialConstraintOutcome = this.evaluateResponseConstraintGateWithoutMutation({
        userMessage: message,
        response: draftResponse,
        responseMode
      });
    await emitTrace({
      step: "response_constraint_gate",
      status: initialConstraintOutcome.status,
      issues: initialConstraintOutcome.issues,
      word_count: initialConstraintOutcome.wordCount,
      question_count: initialConstraintOutcome.questionCount,
      bullet_count: initialConstraintOutcome.bulletCount
    });
    const governorOutcome = await this.runConversationGovernor({
      userMessage: message,
      response: initialConstraintOutcome.response,
      responseMode,
      allowRevision: false,
      streaming: true
    });
    await emitTrace({
      step: "conversation_governor",
      status: governorOutcome.status,
      issues: governorOutcome.issues,
      question_count: governorOutcome.questionCount,
      bullet_count: governorOutcome.bulletCount,
      visual_segment_count: governorOutcome.visualSegmentCount
    });

    const criticOutcome = await this.runCriticWithoutRevision({
      enabled: false,
      skippedReason: "Critic skipped for streamed response to keep chat interactive.",
      userMessage: message,
      draftResponse: governorOutcome.response,
      contextBundle: groundedContextBundle,
      draftUsage: modelOutput.usage
    });
    const finalConstraintOutcome = this.evaluateResponseConstraintGateWithoutMutation({
      userMessage: message,
      response: criticOutcome.finalResponse,
      responseMode
    });
    const finalResponse = finalConstraintOutcome.response;
    await emitTrace({
      step: "response_constraint_gate_final",
      status: finalConstraintOutcome.status,
      issues: finalConstraintOutcome.issues,
      word_count: finalConstraintOutcome.wordCount,
      question_count: finalConstraintOutcome.questionCount,
      bullet_count: finalConstraintOutcome.bulletCount
    });
    if (deferStreamingForConstraints) {
      await input.onToken?.(finalResponse);
    }
    await emitTrace({
      step: "critic",
      status: criticOutcome.criticStatus,
      error: criticOutcome.criticDebug.critic_error
    });
    let assistantMessage = await this.repository.addMessage(this.db, {
      conversationId,
      role: "assistant",
      content: finalResponse,
      metadataJson: {
        intent: groundedContextBundle.intent.primary_intent,
        response_mode: responseMode.response_mode,
        path: "deep",
        streamed: true,
        critic_pass: criticOutcome.criticDebug.critic_result?.pass ?? null,
        response_source: criticOutcome.criticDebug.final_response_source,
        conversation_governor: buildGovernorMetadata(governorOutcome),
        response_constraint_gate: buildConstraintGateMetadata(finalConstraintOutcome)
      }
    });
    await emitTrace({
      step: "save_assistant_message",
      status: "ok",
      assistant_message_id: assistantMessage.id
    });
    const memoryWriteback = this.queueStreamingMemoryWriteback({
      enabled: this.shouldRunMemoryWriteback(input.memoryWriteback, responseMode),
      conversationId,
      userMessageId: userMessage.id,
      assistantMessageId: assistantMessage.id,
      userMessage: message,
      finalResponse,
      skippedReason: this.memoryWritebackSkippedReason(input.memoryWriteback, responseMode),
      baseMetadata: assistantMessage.metadataJson
    });
    await emitTrace({
      step: "memory_writeback",
      status: memoryWriteback.status,
      candidates_count: memoryWriteback.report?.candidatesCount ?? 0,
      memory_documents_updated: memoryWriteback.documentReport?.memoryTypesUpdated ?? [],
      created_count: memoryWriteback.report?.createdCount ?? 0,
      updated_count: memoryWriteback.report?.updatedCount ?? 0,
      ignored_count: memoryWriteback.report?.ignoredCount ?? 0,
      skipped_reason: memoryWriteback.skippedReason,
      error: memoryWriteback.error?.message
    });
    return {
      conversation_id: conversationId,
      message_id: userMessage.id,
      assistant_message_id: assistantMessage.id,
      response: finalResponse,
      intent: groundedContextBundle.intent,
      context_summary: buildContextSummary(groundedContextBundle),
      debug_info: input.debug
        ? buildDebugInfo(
            groundedContextBundle,
            prompt,
            modelOutput.usage,
            criticOutcome.criticDebug,
            memoryWriteback,
            runtimeTrace,
            Boolean(input.showPrompt),
            {
              responseMode,
              escalation,
              fastPathUsed: false,
              deepContextUsed: true,
              governor: governorOutcome,
              responseConstraintGate: finalConstraintOutcome,
              streamingUsed: true
            }
          )
        : undefined
    };
  }

  private async handleFastPath(input: {
    input: HandleUserMessageInput;
    message: string;
    conversationId: string;
    userMessage: Message;
    responseMode: ResponseModeClassification;
    escalation: EscalationDecision;
    runtimeTrace: RuntimeTraceStep[];
  }): Promise<HandleUserMessageOutput> {
    const recentMessages = await this.getRecentConversationMessages(input.conversationId, 4);
    const contextBundle = buildFastContextBundle(input.responseMode, recentMessages);
    input.runtimeTrace.push({
      step: "intent_classification",
      status: "ok",
      primary_intent: input.responseMode.intent.primary_intent,
      secondary_intents: input.responseMode.intent.secondary_intents
    });
    input.runtimeTrace.push({
      step: "context_build",
      status: "skipped_fast_path",
      foundational_count: 0,
      relevant_persona_count: 0,
      source_excerpt_count: 0,
      memory_count: 0,
      memory_document_count: 0
    });
    const fastOutput = await this.fastSamaRuntime.generate({
      conversationId: input.conversationId,
      userMessage: input.message,
      classification: input.responseMode,
      recentMessages
    });
    input.runtimeTrace.push({
      step: "prompt_build",
      status: "ok",
      approx_words: approximateWordCount(fastOutput.prompt.systemInstruction) + approximateWordCount(fastOutput.prompt.messages),
      fast_path: true
    });
    input.runtimeTrace.push({
      step: "mentor_model_call",
      status: "ok",
      model_provider: this.modelProvider.name,
      model: extractModelFromUsage(fastOutput.modelOutput.usage)
    });
    const draftResponse = fastOutput.modelOutput.text.trim();

    if (!draftResponse) {
      throw new EmptyModelResponseError("Sama Mentor returned an empty response.");
    }

    const initialConstraintOutcome = await this.runResponseConstraintGate({
      userMessage: input.message,
      response: draftResponse,
      responseMode: input.responseMode,
      allowRegeneration: true
    });
    input.runtimeTrace.push({
      step: "response_constraint_gate",
      status: initialConstraintOutcome.status,
      issues: initialConstraintOutcome.issues,
      word_count: initialConstraintOutcome.wordCount,
      question_count: initialConstraintOutcome.questionCount,
      bullet_count: initialConstraintOutcome.bulletCount
    });
    const governorOutcome = await this.runConversationGovernor({
      userMessage: input.message,
      response: initialConstraintOutcome.response,
      responseMode: input.responseMode,
      allowRevision: true,
      streaming: false
    });
    input.runtimeTrace.push({
      step: "conversation_governor",
      status: governorOutcome.status,
      issues: governorOutcome.issues,
      question_count: governorOutcome.questionCount,
      bullet_count: governorOutcome.bulletCount,
      visual_segment_count: governorOutcome.visualSegmentCount
    });

    const criticOutcome = await this.runCriticAndMaybeRevise({
      enabled: this.shouldRunCritic(input.input.runCritic, input.responseMode),
      skippedReason: this.criticSkippedReason(input.input.runCritic, input.responseMode),
      userMessage: input.message,
      draftResponse: governorOutcome.response,
      contextBundle,
      draftUsage: fastOutput.modelOutput.usage
    });
    const finalConstraintOutcome = await this.runResponseConstraintGate({
      userMessage: input.message,
      response: criticOutcome.finalResponse,
      responseMode: input.responseMode,
      allowRegeneration: false
    });
    const finalResponse = finalConstraintOutcome.response;
    input.runtimeTrace.push({
      step: "response_constraint_gate_final",
      status: finalConstraintOutcome.status,
      issues: finalConstraintOutcome.issues,
      word_count: finalConstraintOutcome.wordCount,
      question_count: finalConstraintOutcome.questionCount,
      bullet_count: finalConstraintOutcome.bulletCount
    });
    input.runtimeTrace.push({
      step: "critic",
      status: criticOutcome.criticStatus,
      skipped_reason: criticOutcome.criticDebug.critic_skipped_reason,
      error: criticOutcome.criticDebug.critic_error
    });
    let assistantMessage = await this.repository.addMessage(this.db, {
      conversationId: input.conversationId,
      role: "assistant",
      content: finalResponse,
      metadataJson: {
        intent: input.responseMode.intent.primary_intent,
        response_mode: input.responseMode.response_mode,
        path: "fast",
        critic_pass: criticOutcome.criticDebug.critic_result?.pass ?? null,
        response_source: criticOutcome.criticDebug.final_response_source,
        conversation_governor: buildGovernorMetadata(governorOutcome),
        response_constraint_gate: buildConstraintGateMetadata(finalConstraintOutcome)
      }
    });
    input.runtimeTrace.push({
      step: "save_assistant_message",
      status: "ok",
      assistant_message_id: assistantMessage.id
    });
    const memoryWriteback = await this.runMemoryWriteback({
      enabled: this.shouldRunMemoryWriteback(input.input.memoryWriteback, input.responseMode),
      conversationId: input.conversationId,
      userMessageId: input.userMessage.id,
      assistantMessageId: assistantMessage.id,
      userMessage: input.message,
      finalResponse,
      skippedReason: this.memoryWritebackSkippedReason(input.input.memoryWriteback, input.responseMode)
    });
    input.runtimeTrace.push({
      step: "memory_writeback",
      status: memoryWriteback.status,
      candidates_count: memoryWriteback.report?.candidatesCount ?? 0,
      memory_documents_updated: memoryWriteback.documentReport?.memoryTypesUpdated ?? [],
      created_count: memoryWriteback.report?.createdCount ?? 0,
      updated_count: memoryWriteback.report?.updatedCount ?? 0,
      ignored_count: memoryWriteback.report?.ignoredCount ?? 0,
      skipped_reason: memoryWriteback.skippedReason,
      error: memoryWriteback.error?.message
    });
    assistantMessage = await this.repository.updateMessageMetadata(this.db, assistantMessage.id, {
      ...assistantMessage.metadataJson,
      memory_writeback: buildMemoryWritebackMetadata(memoryWriteback),
      memory_document_writeback: buildMemoryDocumentWritebackMetadata(memoryWriteback)
    }) ?? assistantMessage;

    return {
      conversation_id: input.conversationId,
      message_id: input.userMessage.id,
      assistant_message_id: assistantMessage.id,
      response: finalResponse,
      intent: input.responseMode.intent,
      context_summary: buildContextSummary(contextBundle),
      debug_info: input.input.debug
        ? buildDebugInfo(
            contextBundle,
            fastOutput.prompt,
            fastOutput.modelOutput.usage,
            criticOutcome.criticDebug,
            memoryWriteback,
            input.runtimeTrace,
            Boolean(input.input.showPrompt),
            {
              responseMode: input.responseMode,
              escalation: input.escalation,
              fastPathUsed: true,
              deepContextUsed: false,
              governor: governorOutcome,
              responseConstraintGate: finalConstraintOutcome,
              streamingUsed: false
            }
          )
        : undefined
    };
  }

  private async runMemoryWriteback(input: {
    enabled: boolean;
    conversationId: string;
    userMessageId: string;
    assistantMessageId: string;
    userMessage: string;
    finalResponse: string;
    skippedReason?: string;
  }): Promise<MemoryWritebackOutcome> {
    if (!input.enabled) {
      return { status: "skipped", skipped: true, skippedReason: input.skippedReason };
    }

    try {
      if (this.memoryDocumentUpdateService) {
        const report = await this.memoryDocumentUpdateService.processConversationForMemoryDocuments({
          conversationId: input.conversationId,
          latestMessages: [
            { id: input.userMessageId, role: "user", content: input.userMessage },
            { id: input.assistantMessageId, role: "assistant", content: input.finalResponse }
          ],
          sourceMessageIds: [input.userMessageId, input.assistantMessageId],
          apply: true
        });

        return {
          documentReport: report,
          skipped: false,
          status: memoryDocumentReportStatus(report)
        };
      }

      const report = await this.memoryProcessingService.processConversationForMemory({
        conversationId: input.conversationId,
        sourceMessageId: input.userMessageId,
        messages: [
          { role: "user", content: input.userMessage },
          { role: "assistant", content: input.finalResponse }
        ],
        apply: true
      });

      return {
        report,
        skipped: false,
        status: memoryReportStatus(report)
      };
    } catch (error) {
      return {
        error: summarizeRuntimeError(error),
        warning: error instanceof Error ? error.message : "Memory writeback failed for an unknown reason.",
        skipped: false,
        status: "failed_open"
      };
    }
  }

  private queueStreamingMemoryWriteback(input: {
    enabled: boolean;
    conversationId: string;
    userMessageId: string;
    assistantMessageId: string;
    userMessage: string;
    finalResponse: string;
    skippedReason?: string;
    baseMetadata: JsonObject;
  }): MemoryWritebackOutcome {
    if (!input.enabled) {
      return { status: "skipped", skipped: true, skippedReason: input.skippedReason };
    }

    void this.runMemoryWriteback(input)
      .then(async (memoryWriteback) => {
        await this.repository.updateMessageMetadata(this.db, input.assistantMessageId, {
          ...input.baseMetadata,
          memory_writeback: buildMemoryWritebackMetadata(memoryWriteback),
          memory_document_writeback: buildMemoryDocumentWritebackMetadata(memoryWriteback)
        });
      })
      .catch(async (error) => {
        const failedOpen: MemoryWritebackOutcome = {
          error: summarizeRuntimeError(error),
          warning: error instanceof Error ? error.message : "Memory writeback failed for an unknown reason.",
          skipped: false,
          status: "failed_open"
        };

        await this.repository.updateMessageMetadata(this.db, input.assistantMessageId, {
          ...input.baseMetadata,
          memory_writeback: buildMemoryWritebackMetadata(failedOpen),
          memory_document_writeback: buildMemoryDocumentWritebackMetadata(failedOpen)
        });
      });

    return {
      skipped: false,
      status: "nothing_to_store",
      warning: "Memory writeback is running in the background after the streamed response."
    };
  }

  private async runConversationGovernor(input: {
    userMessage: string;
    response: string;
    responseMode: ResponseModeClassification;
    allowRevision: boolean;
    streaming: boolean;
  }): Promise<ConversationGovernorResult> {
    return await this.conversationGovernor.govern({
      userMessage: input.userMessage,
      response: input.response,
      responseMode: input.responseMode.response_mode,
      modelProvider: this.modelProvider,
      allowRevision: input.allowRevision,
      streaming: input.streaming
    });
  }

  private async runResponseConstraintGate(input: {
    userMessage: string;
    response: string;
    responseMode: ResponseModeClassification;
    allowRegeneration: boolean;
  }): Promise<ResponseConstraintGateResult> {
    return await this.responseConstraintGate.enforce({
      userMessage: input.userMessage,
      response: input.response,
      responseMode: input.responseMode.response_mode,
      modelProvider: this.modelProvider,
      allowRegeneration: input.allowRegeneration
    });
  }

  private evaluateResponseConstraintGateWithoutMutation(input: {
    userMessage: string;
    response: string;
    responseMode: ResponseModeClassification;
  }): ResponseConstraintGateResult {
    const evaluation = this.responseConstraintGate.evaluate({
      userMessage: input.userMessage,
      response: input.response,
      responseMode: input.responseMode.response_mode
    });

    return {
      ...evaluation,
      status: evaluation.pass ? "passed" : "fallback",
      response: input.response,
      regenerated: false
    };
  }

  private async runCriticWithoutRevision(input: {
    enabled: boolean;
    userMessage: string;
    draftResponse: string;
    contextBundle: ContextBundle;
    draftUsage: unknown;
    skippedReason?: string;
  }): Promise<{
    finalResponse: string;
    criticStatus: "passed" | "revised" | "failed_open" | "skipped";
    criticDebug: MentorCriticDebugInfo & { draft_model_usage?: unknown; revision_model_usage?: unknown };
  }> {
    const baseDebug: MentorCriticDebugInfo & { draft_model_usage?: unknown; revision_model_usage?: unknown } = {
      revision_attempted: false,
      final_response_source: "draft",
      draft_model_usage: input.draftUsage
    };

    if (!input.enabled) {
      baseDebug.critic_status = "skipped";
      baseDebug.critic_skipped_reason = input.skippedReason;
      return {
        finalResponse: input.draftResponse,
        criticStatus: "skipped",
        criticDebug: baseDebug
      };
    }

    try {
      const criticResult = await this.criticService.evaluateResponse({
        user_message: input.userMessage,
        draft_response: input.draftResponse,
        context_bundle: input.contextBundle,
        intent: input.contextBundle.intent
      });
      baseDebug.critic_result = criticResult;

      if (criticResult.pass) {
        baseDebug.critic_status = "passed";
        return {
          finalResponse: input.draftResponse,
          criticStatus: "passed",
          criticDebug: baseDebug
        };
      }

      baseDebug.critic_status = "failed_open";
      baseDebug.revision_warning = "Critic failed after streaming; keeping the already-streamed response to avoid changing visible chat text.";
      return {
        finalResponse: input.draftResponse,
        criticStatus: "failed_open",
        criticDebug: baseDebug
      };
    } catch (error) {
      baseDebug.critic_error = summarizeRuntimeError(error);
      baseDebug.critic_status = "failed_open";
      return {
        finalResponse: input.draftResponse,
        criticStatus: "failed_open",
        criticDebug: baseDebug
      };
    }
  }

  private async runCriticAndMaybeRevise(input: {
    enabled: boolean;
    userMessage: string;
    draftResponse: string;
    contextBundle: ContextBundle;
    draftUsage: unknown;
    skippedReason?: string;
  }): Promise<{
    finalResponse: string;
    criticStatus: "passed" | "revised" | "failed_open" | "skipped";
    criticDebug: MentorCriticDebugInfo & { draft_model_usage?: unknown; revision_model_usage?: unknown };
  }> {
    const baseDebug: MentorCriticDebugInfo & { draft_model_usage?: unknown; revision_model_usage?: unknown } = {
      revision_attempted: false,
      final_response_source: "draft",
      draft_model_usage: input.draftUsage
    };

    if (!input.enabled) {
      baseDebug.critic_status = "skipped";
      baseDebug.critic_skipped_reason = input.skippedReason;
      return {
        finalResponse: input.draftResponse,
        criticStatus: "skipped",
        criticDebug: baseDebug
      };
    }

    let criticResult: MentorCriticResult;

    try {
      criticResult = await this.criticService.evaluateResponse({
        user_message: input.userMessage,
        draft_response: input.draftResponse,
        context_bundle: input.contextBundle,
        intent: input.contextBundle.intent
      });
    } catch (error) {
      baseDebug.critic_error = summarizeRuntimeError(error);
      baseDebug.critic_status = "failed_open";
      return {
        finalResponse: input.draftResponse,
        criticStatus: "failed_open",
        criticDebug: baseDebug
      };
    }
    baseDebug.critic_result = criticResult;

    if (criticResult.pass) {
      baseDebug.critic_status = "passed";
      return {
        finalResponse: input.draftResponse,
        criticStatus: "passed",
        criticDebug: baseDebug
      };
    }

    baseDebug.revision_attempted = true;
    const revised = await this.tryReviseOnce({
      userMessage: input.userMessage,
      draftResponse: input.draftResponse,
      contextBundle: input.contextBundle,
      criticResult,
      criticDebug: baseDebug
    });
    return {
      ...revised,
      criticStatus: revised.criticDebug.final_response_source === "revised" ? "revised" : "failed_open"
    };
  }

  private async tryReviseOnce(input: {
    userMessage: string;
    draftResponse: string;
    contextBundle: ContextBundle;
    criticResult: MentorCriticResult;
    criticDebug: MentorCriticDebugInfo & { draft_model_usage?: unknown; revision_model_usage?: unknown };
  }): Promise<{
    finalResponse: string;
    criticDebug: MentorCriticDebugInfo & { draft_model_usage?: unknown; revision_model_usage?: unknown };
  }> {
    try {
      const revisionPrompt = this.revisionPromptBuilder.buildPrompt({
        user_message: input.userMessage,
        draft_response: input.draftResponse,
        context_bundle: input.contextBundle,
        intent: input.contextBundle.intent,
        critic_result: input.criticResult
      });
      const revisionOutput = await this.modelProvider.generateText({
        systemInstruction: revisionPrompt.systemInstruction,
        messages: revisionPrompt.messages,
        temperature: 0.25,
        maxOutputTokens: 1800,
        metadata: {
          runtime: "sama_mentor_revision",
          intent: input.contextBundle.intent.primary_intent,
          reasoning_effort: "low"
        }
      });
      const revisedResponse = revisionOutput.text.trim();
      input.criticDebug.revision_model_usage = revisionOutput.usage;

      if (!revisedResponse) {
        input.criticDebug.final_response_source = "draft_after_revision_failed";
        input.criticDebug.revision_warning = "Revision returned an empty response; using original draft.";
        return {
          finalResponse: input.draftResponse,
          criticDebug: input.criticDebug
        };
      }

      input.criticDebug.final_response_source = "revised";
      return {
        finalResponse: revisedResponse,
        criticDebug: input.criticDebug
      };
    } catch (error) {
      input.criticDebug.final_response_source = "draft_after_revision_failed";
      input.criticDebug.revision_warning = error instanceof Error
        ? `Revision failed: ${error.message}`
        : "Revision failed for an unknown reason.";
      return {
        finalResponse: input.draftResponse,
        criticDebug: input.criticDebug
      };
    }
  }

  private async getRecentConversationMessages(conversationId: string, limit: number): Promise<ContextConversationMessage[]> {
    const messages = await this.repository.listMessagesForConversation(this.db, conversationId);
    return messages.slice(-limit).map(mapConversationMessage);
  }

  private async generateTextMaybeStreaming(
    input: GenerateTextInput,
    onToken?: (text: string) => void | Promise<void>
  ): Promise<GenerateTextOutput> {
    if (!onToken || !this.modelProvider.streamText) {
      return await this.modelProvider.generateText(input);
    }

    let text = "";
    let latestRaw: unknown;
    const streamStartedAt = new Date();
    let firstTokenAt: Date | undefined;

    for await (const chunk of this.modelProvider.streamText(input)) {
      firstTokenAt ??= new Date();
      text += chunk.text;
      latestRaw = chunk.raw;
      await onToken(chunk.text);
    }
    const finalAt = new Date();

    if (!text.trim()) {
      throw new EmptyModelResponseError("Sama Mentor returned an empty streamed response.");
    }

    return {
      text,
      raw: latestRaw,
      usage: {
        provider: this.modelProvider.name,
        model: extractModelFromStreamRaw(latestRaw) ?? input.model ?? "stream",
        streamed: true,
        stream_started_at: streamStartedAt.toISOString(),
        first_token_at: firstTokenAt?.toISOString(),
        final_at: finalAt.toISOString(),
        first_token_latency_ms: firstTokenAt ? firstTokenAt.getTime() - streamStartedAt.getTime() : undefined,
        total_stream_ms: finalAt.getTime() - streamStartedAt.getTime()
      }
    };
  }

  private shouldRunCritic(requested: boolean | undefined, responseMode: ResponseModeClassification): boolean {
    return (requested ?? this.defaultRunCritic) && responseMode.critic_default;
  }

  private criticSkippedReason(requested: boolean | undefined, responseMode: ResponseModeClassification): string | undefined {
    if (this.shouldRunCritic(requested, responseMode)) {
      return undefined;
    }

    return requested === false
      ? "Critic disabled by request."
      : `Critic skipped by ${responseMode.response_mode} response-mode policy.`;
  }

  private shouldRunMemoryWriteback(requested: boolean | undefined, responseMode: ResponseModeClassification): boolean {
    return (requested ?? this.defaultMemoryWriteback) && responseMode.memory_writeback_default;
  }

  private memoryWritebackSkippedReason(requested: boolean | undefined, responseMode: ResponseModeClassification): string | undefined {
    if (this.shouldRunMemoryWriteback(requested, responseMode)) {
      return undefined;
    }

    return requested === false
      ? "Memory writeback disabled by request."
      : `Memory writeback skipped by ${responseMode.response_mode} response-mode policy.`;
  }

  private async createConversation(firstMessage: string): Promise<Conversation> {
    return this.repository.createConversation(this.db, {
      title: createConversationTitle(firstMessage)
    });
  }
}

export function createDefaultMentorRuntime(): MentorRuntimeService {
  const db = getDatabasePool();
  return new MentorRuntimeService({
    db,
    modelProvider: createModelProvider(),
    contextEngine: new ContextEngine({ db })
  });
}

export function createConversationTitle(message: string): string {
  const normalized = message.trim().replace(/\s+/gu, " ");
  const firstLine = normalized.split(/\r?\n/u)[0] ?? "New conversation";

  if (firstLine.length <= 60) {
    return firstLine || "New conversation";
  }

  return `${firstLine.slice(0, 57).trimEnd()}...`;
}

function normalizeMessage(message: string): string {
  const normalized = message.trim();

  if (!normalized) {
    throw new MentorValidationError("Message must be a non-empty string.");
  }

  return normalized;
}

function buildDebugInfo(
  contextBundle: ContextBundle,
  prompt: ReturnType<MentorPromptBuilder["buildPrompt"]>,
  usage: unknown,
  criticDebug: MentorCriticDebugInfo & { draft_model_usage?: unknown; revision_model_usage?: unknown },
  memoryWriteback: MemoryWritebackOutcome,
  runtimeTrace: RuntimeTraceStep[],
  showPrompt: boolean,
  routing?: {
    responseMode: ResponseModeClassification;
    escalation: EscalationDecision;
    fastPathUsed: boolean;
    deepContextUsed: boolean;
    governor?: ConversationGovernorResult;
    responseConstraintGate?: ResponseConstraintGateResult;
    streamingUsed?: boolean;
  }
): unknown {
  const debugInfo: Record<string, unknown> = {
    runtime_trace: runtimeTrace,
    response_mode: routing?.responseMode.response_mode,
    escalation_decision: routing?.escalation,
    fast_path_used: routing?.fastPathUsed ?? false,
    deep_context_used: routing?.deepContextUsed ?? true,
    deep_path_used: routing?.deepContextUsed ?? true,
    streaming_used: routing?.streamingUsed ?? false,
    persona_files_loaded: contextBundle.foundational_persona_files.length + contextBundle.relevant_persona_files.length,
    memory_docs_loaded: contextBundle.memory_documents?.length ?? 0,
    source_excerpts_loaded: contextBundle.relevant_source_chunks.length,
    prompt_approx_words: approximateWordCount(prompt.systemInstruction) + approximateWordCount(prompt.messages),
    current_working_memory_loaded: Boolean((contextBundle.memory_documents ?? []).some((document) => document.slug === "current_working_memory" || document.memory_type === "current_working")),
    current_working_memory_acted_on: routing?.responseMode.current_working_memory_should_act ?? false,
    memory_acted_on: routing?.responseMode.current_working_memory_should_act ?? false,
    current_working_memory_action_reason: routing?.responseMode.current_working_memory_action_reason,
    memory_action_reason: routing?.responseMode.current_working_memory_action_reason,
    governor_status: routing?.governor?.status,
    governor_issues: routing?.governor?.issues ?? [],
    governor_severity: routing?.governor?.severity,
    revised_for_style: routing?.governor?.revised ?? false,
    governor_applied_pre_stream: routing?.governor ? !routing.streamingUsed : undefined,
    governor_post_stream_only: routing?.governor ? Boolean(routing.streamingUsed) : undefined,
    visual_segment_count: routing?.governor?.visualSegmentCount ?? 1,
    conversation_governor: routing?.governor ? buildGovernorMetadata(routing.governor) : undefined,
    response_constraint_gate: routing?.responseConstraintGate ? buildConstraintGateMetadata(routing.responseConstraintGate) : undefined,
    one_assistant_message_created: true,
    context_summary: buildContextSummary(contextBundle),
    model_usage: usage,
    critic: {
      status: criticDebug.critic_status ?? (criticDebug.critic_result?.pass ? "passed" : criticDebug.revision_attempted ? "revised" : "skipped"),
      result: criticDebug.critic_result,
      error: criticDebug.critic_error,
      skipped_reason: criticDebug.critic_skipped_reason,
      revision_attempted: criticDebug.revision_attempted,
      final_response_source: criticDebug.final_response_source,
      revision_warning: criticDebug.revision_warning
    },
    critic_result: criticDebug.critic_result,
    revision_attempted: criticDebug.revision_attempted,
    final_response_source: criticDebug.final_response_source,
    revision_warning: criticDebug.revision_warning,
    draft_model_usage: criticDebug.draft_model_usage,
    revision_model_usage: criticDebug.revision_model_usage,
    memory_writeback: {
      status: memoryWriteback.status,
      report: memoryWriteback.report,
      error: memoryWriteback.error,
      warning: memoryWriteback.warning,
      skipped_reason: memoryWriteback.skippedReason
    },
    memory_document_writeback: {
      status: memoryWriteback.status,
      report: memoryWriteback.documentReport,
      error: memoryWriteback.error,
      warning: memoryWriteback.warning,
      skipped_reason: memoryWriteback.skippedReason
    },
    memory_writeback_skipped: memoryWriteback.skipped,
    memory_writeback_warning: memoryWriteback.warning,
    memory_writeback_skipped_reason: memoryWriteback.skippedReason
  };

  if (showPrompt) {
    debugInfo.prompt = prompt;
  }

  return debugInfo;
}

function buildFastContextBundle(
  responseMode: ResponseModeClassification,
  recentMessages: ContextConversationMessage[]
): ContextBundle {
  return {
    intent: responseMode.intent,
    core_system_identity: "You are Sama Mentor: direct, calm, conversational, concise, and high-agency.",
    foundational_persona_files: [],
    relevant_persona_files: [],
    memory_documents: [],
    relevant_user_memories: [],
    cosmicq_context: [],
    active_commitments: [],
    recent_decisions: [],
    recent_conversation_messages: recentMessages,
    relevant_source_chunks: [],
    response_rules: [
      "Answer the user's actual conversational intent first.",
      "Do not force memory, Cosmic Q, commitments, or checklists into simple messages."
    ],
    combined_master_loaded: false,
    budget_report: {
      max_words: 1200,
      total_words: approximateWordCount(recentMessages.map((message) => message.content)),
      sections: [
        {
          section: "recent_conversation_messages",
          item_count: recentMessages.length,
          approximate_words: approximateWordCount(recentMessages.map((message) => message.content)),
          truncated: false,
          dropped_item_count: 0
        }
      ]
    },
    debug_info: {
      response_mode: responseMode.response_mode,
      fast_path: true,
      current_working_memory_loaded: false,
      current_working_memory_acted_on: responseMode.current_working_memory_should_act,
      current_working_memory_action_reason: responseMode.current_working_memory_action_reason
    }
  };
}

function applyResponseModeRules(contextBundle: ContextBundle, responseMode: ResponseModeClassification): ContextBundle {
  const modeRules = getResponseModeRules(responseMode.response_mode);

  return {
    ...contextBundle,
    response_rules: [
      ...modeRules,
      ...contextBundle.response_rules
    ],
    debug_info: {
      ...(contextBundle.debug_info ?? {}),
      response_mode: responseMode.response_mode,
      current_working_memory_should_act: responseMode.current_working_memory_should_act,
      current_working_memory_action_reason: responseMode.current_working_memory_action_reason
    }
  };
}

function getResponseModeRules(mode: ResponseModeClassification["response_mode"]): string[] {
  switch (mode) {
    case "identity_onboarding":
      return [
        "This is identity/context onboarding. Acknowledge the user's identity and Cosmic Q context directly.",
        "Do not give strategy, go-to-market plan, ideal-customer profile, wedge, pricing, or customer-segment advice unless the user asks for it.",
        "Do not introduce memory-only customer segments like teachers, students, schools, founders, or investors unless the latest user message says them.",
        "Summarize only what the user actually said.",
        "Ask one natural follow-up question about the root pain, signal, or context to understand next.",
        "Do not offer a menu of options."
      ];
    case "self_knowledge_query":
      return [
        "Answer from loaded memory documents only.",
        "If the memory documents do not contain a fact, say you do not know it yet.",
        "Do not give startup strategy, wedge advice, or random examples."
      ];
    case "mentor_commitment":
      return [
        "Acknowledge the requested mentor role and working style.",
        "Set a simple working contract: directness, execution, clarity, no fluff.",
        "Ask one natural question about the first real problem to attack.",
        "Do not offer a menu of product, positioning, users, or execution.",
        "Do not invent the company's wedge, users, GTM, pricing, or roadmap."
      ];
    case "founder_advice":
      return [
        "Answer in mostly short paragraphs.",
        "Do not write a long playbook.",
        "Use no more than 3 bullets, and only if they make the advice clearer.",
        "End with one sharp question or next move."
      ];
    case "founder_stuck":
      return [
        "The founder is stuck shipping or launching a first version.",
        "Mirror the situation.",
        "Give one likely diagnosis.",
        "Ask one narrowing question.",
        "No bullets.",
        "No numbered list.",
        "Stay under 120 words.",
        "Do not give a plan unless the user explicitly asks for a plan."
      ];
    case "decision":
      return [
        "Make the recommendation directly.",
        "Keep the reasoning short.",
        "Use no more than 3 bullets unless the user asks for a full framework."
      ];
    case "accountability_review":
    case "execution_focus":
      return [
        "Be sharper and direct.",
        "Bullets are allowed, but keep them to 3.",
        "Force one next action or one decision."
      ];
    case "emotional_reset":
      return [
        "Acknowledge briefly.",
        "Use short paragraphs, not a checklist.",
        "Bring the founder back to agency and action."
      ];
    case "source_grounded":
      return [
        "Give a concise synthesis from source context.",
        "Mention uncertainty if source support is weak.",
        "Do not dump long quotes."
      ];
    case "deep_work":
      return [
        "Structured output is allowed, but keep it tight.",
        "Use bullets or frameworks only where they help the work."
      ];
    default:
      return [];
  }
}

type MemoryWritebackStatus = "created_updated" | "nothing_to_store" | "failed_open" | "skipped";

interface MemoryWritebackOutcome {
  report?: MemoryProcessingReport;
  documentReport?: MemoryDocumentUpdateResult;
  warning?: string;
  error?: RuntimeErrorSummary;
  skipped: boolean;
  skippedReason?: string;
  status: MemoryWritebackStatus;
}

interface RuntimeErrorSummary {
  name: string;
  message: string;
  rawTextPreview?: string;
  provider?: string;
  model?: string;
  component?: string;
  parseError?: string;
}

function memoryReportStatus(report: MemoryProcessingReport): MemoryWritebackStatus {
  return report.createdCount > 0 || report.updatedCount > 0 || (report.commitmentsCreatedCount ?? 0) > 0 || (report.decisionsCreatedCount ?? 0) > 0
    ? "created_updated"
    : "nothing_to_store";
}

function memoryDocumentReportStatus(report: MemoryDocumentUpdateResult): MemoryWritebackStatus {
  if (report.status === "failed_open") {
    return "failed_open";
  }

  return report.memoryTypesUpdated.length > 0 ? "created_updated" : "nothing_to_store";
}

function buildMemoryWritebackMetadata(outcome: MemoryWritebackOutcome): Record<string, unknown> {
  return {
    status: outcome.status,
    candidates_count: outcome.report?.candidatesCount ?? 0,
    created_count: outcome.report?.createdCount ?? 0,
    updated_count: outcome.report?.updatedCount ?? 0,
    ignored_count: outcome.report?.ignoredCount ?? 0,
    needs_review_count: outcome.report?.needsReviewCount ?? 0,
    created_memory_ids: outcome.report?.createdMemoryIds ?? [],
    updated_memory_ids: outcome.report?.updatedMemoryIds ?? [],
    warning: outcome.warning,
    error: outcome.error,
    skipped_reason: outcome.skippedReason
  };
}

function buildGovernorMetadata(outcome: ConversationGovernorResult): Record<string, unknown> {
  return {
    status: outcome.status,
    pass: outcome.pass,
    issues: outcome.issues,
    severity: outcome.severity,
    should_revise: outcome.should_revise,
    suggested_style_instruction: outcome.suggested_style_instruction,
    question_count: outcome.questionCount,
    bullet_count: outcome.bulletCount,
    numbered_item_count: outcome.numberedCount,
    forbidden_pattern_count: outcome.forbiddenPatternCount,
    lowercase_ratio: outcome.lowercaseRatio,
    word_count: outcome.approximateWords,
    visual_segment_count: outcome.visualSegmentCount,
    revised: outcome.revised,
    revised_for_style: outcome.revised,
    revision_warning: outcome.warning
  };
}

function buildConstraintGateMetadata(outcome: ResponseConstraintGateResult): Record<string, unknown> {
  return {
    status: outcome.status,
    pass: outcome.pass,
    issues: outcome.issues,
    word_count: outcome.wordCount,
    question_count: outcome.questionCount,
    bullet_count: outcome.bulletCount,
    numbered_list_count: outcome.numberedListCount,
    option_menu_detected: outcome.optionMenuDetected,
    tactical_plan_detected: outcome.tacticalPlanDetected,
    regenerated: outcome.regenerated
  };
}

function buildMemoryDocumentWritebackMetadata(outcome: MemoryWritebackOutcome): Record<string, unknown> {
  return {
    status: outcome.status,
    memory_types_considered: outcome.documentReport?.memoryTypesConsidered ?? [],
    memory_types_updated: outcome.documentReport?.memoryTypesUpdated ?? [],
    updated_document_ids: outcome.documentReport?.updatedDocumentIds ?? [],
    version_ids: outcome.documentReport?.versionIds ?? [],
    log_id: outcome.documentReport?.logId,
    update_summary: outcome.documentReport?.globalSummary,
    warning: outcome.warning,
    skipped_reason: outcome.skippedReason,
    error: outcome.error ?? outcome.documentReport?.errorMessage
  };
}

function withRuntimeTraceLabel(step: RuntimeTraceStep): RuntimeTraceStep {
  return {
    ...step,
    label: typeof step.label === "string" ? step.label : runtimeTraceLabelForStep(step)
  };
}

function runtimeTraceLabelForStep(step: RuntimeTraceStep): string {
  if (step.step === "conversation_create_or_load") {
    return "starting conversation";
  }

  if (step.step === "save_user_message") {
    return "saving your message";
  }

  if (step.step === "response_mode_resolver" || step.step === "intent_classification") {
    return "understanding message";
  }

  if (step.step === "escalation_gate") {
    return "deciding how deep to go";
  }

  if (step.step === "context_build") {
    return step.status === "running" ? "loading context" : "context ready";
  }

  if (step.step === "prompt_build") {
    return "preparing response";
  }

  if (step.step === "generation" || step.step === "mentor_model_call") {
    return step.status === "running" ? "thinking" : "response generated";
  }

  if (step.step === "critic" || step.step === "conversation_governor" || step.step === "response_constraint_gate" || step.step === "response_constraint_gate_final") {
    return "checking response";
  }

  if (step.step === "save_assistant_message") {
    return "saving conversation";
  }

  if (step.step === "memory_writeback") {
    return "updating memory";
  }

  return "working";
}

function extractStreamTimingFromUsage(usage: unknown): Record<string, unknown> | undefined {
  if (!usage || typeof usage !== "object") {
    return undefined;
  }

  const source = usage as Record<string, unknown>;
  const timing: Record<string, unknown> = {};

  for (const key of ["stream_started_at", "first_token_at", "final_at", "first_token_latency_ms", "total_stream_ms"]) {
    if (source[key] !== undefined) {
      timing[key] = source[key];
    }
  }

  return Object.keys(timing).length > 0 ? timing : undefined;
}

function extractModelFromUsage(usage: unknown): string | undefined {
  if (!usage || typeof usage !== "object") {
    return undefined;
  }

  const model = "model" in usage ? (usage as { model?: unknown }).model : undefined;
  return typeof model === "string" ? model : undefined;
}

function extractModelFromStreamRaw(raw: unknown): string | undefined {
  if (!raw || typeof raw !== "object") {
    return undefined;
  }

  const direct = "model" in raw ? (raw as { model?: unknown }).model : undefined;

  if (typeof direct === "string") {
    return direct;
  }

  const event = "event" in raw ? (raw as { event?: unknown }).event : undefined;

  if (event && typeof event === "object" && "message" in event) {
    const message = (event as { message?: unknown }).message;

    if (message && typeof message === "object" && "model" in message) {
      const model = (message as { model?: unknown }).model;
      return typeof model === "string" ? model : undefined;
    }
  }

  return undefined;
}

function summarizeRuntimeError(error: unknown): RuntimeErrorSummary {
  if (error instanceof StructuredOutputParseError) {
    return {
      name: error.name,
      message: error.message,
      rawTextPreview: error.rawTextPreview,
      provider: error.provider,
      model: error.model,
      component: error.component,
      parseError: error.parseError
    };
  }

  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message
    };
  }

  return {
    name: "UnknownError",
    message: String(error)
  };
}
