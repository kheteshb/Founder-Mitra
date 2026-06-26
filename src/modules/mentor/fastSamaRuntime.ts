import type { ContextConversationMessage } from "../context";
import type { GenerateTextOutput, ModelProvider } from "../models";
import { FastSamaPromptBuilder } from "./fastSamaPromptBuilder";
import type { MentorPrompt } from "./mentorTypes";
import type { ResponseModeClassification } from "./responseModeTypes";

export interface FastSamaRuntimeInput {
  conversationId: string;
  userMessage: string;
  classification: ResponseModeClassification;
  recentMessages?: ContextConversationMessage[];
}

export interface FastSamaRuntimeOutput {
  prompt: MentorPrompt;
  modelOutput: GenerateTextOutput;
}

export class FastSamaRuntime {
  private readonly promptBuilder: FastSamaPromptBuilder;

  public constructor(
    private readonly modelProvider: ModelProvider,
    promptBuilder = new FastSamaPromptBuilder()
  ) {
    this.promptBuilder = promptBuilder;
  }

  public async generate(input: FastSamaRuntimeInput): Promise<FastSamaRuntimeOutput> {
    const prompt = this.promptBuilder.buildPrompt({
      userMessage: input.userMessage,
      classification: input.classification,
      recentMessages: input.recentMessages
    });
    const modelOutput = await this.modelProvider.generateText({
      systemInstruction: prompt.systemInstruction,
      messages: prompt.messages,
      temperature: 0.3,
      maxOutputTokens: maxTokensForFastMode(input.classification.response_mode),
      metadata: {
        conversation_id: input.conversationId,
        response_mode: input.classification.response_mode,
        reasoning_effort: "minimal",
        runtime: "sama_mentor_fast"
      }
    });

    return { prompt, modelOutput };
  }
}

export function maxTokensForFastMode(mode: ResponseModeClassification["response_mode"]): number {
  switch (mode) {
    case "presence_check":
      return 80;
    case "casual_chat":
      return 140;
    case "simple_concept":
      return 520;
    case "founder_stuck":
      return 300;
    default:
      return 900;
  }
}
