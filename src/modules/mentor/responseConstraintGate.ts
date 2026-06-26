import type { GenerateTextInput, ModelProvider } from "../models";
import type { ResponseMode } from "./responseModeTypes";
import { getSamaModeStyleRules, SAMA_SPEECH_CONSTITUTION } from "./samaSpeechStyle";

export type ResponseConstraintGateStatus = "passed" | "regenerated" | "fallback";

export interface ResponseConstraintGateEvaluation {
  pass: boolean;
  issues: string[];
  wordCount: number;
  questionCount: number;
  bulletCount: number;
  numberedListCount: number;
  optionMenuDetected: boolean;
  tacticalPlanDetected: boolean;
}

export interface ResponseConstraintGateInput {
  userMessage: string;
  response: string;
  responseMode: ResponseMode;
  modelProvider?: ModelProvider;
  allowRegeneration?: boolean;
}

export interface ResponseConstraintGateResult extends ResponseConstraintGateEvaluation {
  status: ResponseConstraintGateStatus;
  response: string;
  regenerated: boolean;
}

const CONVERSATIONAL_MODES = new Set<ResponseMode>([
  "presence_check",
  "casual_chat",
  "identity_onboarding",
  "self_knowledge_query",
  "mentor_commitment",
  "simple_concept",
  "founder_advice",
  "founder_stuck",
  "emotional_reset"
]);

export const RESPONSE_CONSTRAINT_FALLBACK =
  "i think we’re jumping too fast. let’s slow down. what is the actual blocker right now?";

export class ResponseConstraintGate {
  public evaluate(input: Pick<ResponseConstraintGateInput, "userMessage" | "response" | "responseMode">): ResponseConstraintGateEvaluation {
    const wordCount = countWords(input.response);
    const questionCount = (input.response.match(/\?/gu) ?? []).length;
    const bulletCount = input.response.split(/\r?\n/u).filter((line) => /^\s*[-*]\s+/u.test(line)).length;
    const numberedListCount = input.response.split(/\r?\n/u).filter((line) => /^\s*\d+[.)]\s+/u.test(line)).length;
    const optionMenuDetected = hasOptionMenu(input.response);
    const tacticalPlanDetected = hasTacticalPlanTone(input.response);
    const userAskedForPlan = userAskedForStructure(input.userMessage);
    const issues: string[] = [];

    if (CONVERSATIONAL_MODES.has(input.responseMode)) {
      if (bulletCount > 0) {
        issues.push("Hard constraint failed: conversational modes cannot contain markdown bullet lists.");
      }

      if (numberedListCount > 0) {
        issues.push("Hard constraint failed: conversational modes cannot contain numbered lists.");
      }

      if (wordCount > 120) {
        issues.push("Hard constraint failed: conversational response exceeded 120 words.");
      }

      if (questionCount > 1) {
        issues.push("Hard constraint failed: conversational response asked more than one question.");
      }

      if (optionMenuDetected) {
        issues.push("Hard constraint failed: option menu or constrained-choice phrasing detected.");
      }

      if (tacticalPlanDetected && !userAskedForPlan) {
        issues.push("Hard constraint failed: tactical plan/checklist tone without an explicit plan request.");
      }
    } else if (["deep_work", "source_grounded", "strategy"].includes(input.responseMode)) {
      if (!userAskedForPlan && (bulletCount > 0 || numberedListCount > 0)) {
        issues.push("Hard constraint failed: structured bullets require an explicit plan/framework/list request.");
      }
    }

    return {
      pass: issues.length === 0,
      issues,
      wordCount,
      questionCount,
      bulletCount,
      numberedListCount,
      optionMenuDetected,
      tacticalPlanDetected
    };
  }

  public async enforce(input: ResponseConstraintGateInput): Promise<ResponseConstraintGateResult> {
    const evaluation = this.evaluate(input);

    if (evaluation.pass) {
      return {
        ...evaluation,
        status: "passed",
        response: input.response,
        regenerated: false
      };
    }

    if (input.allowRegeneration && input.modelProvider) {
      try {
        const revised = await input.modelProvider.generateText(buildCorrectionPrompt(input, evaluation));
        const revisedResponse = revised.text.trim();
        const revisedEvaluation = this.evaluate({
          userMessage: input.userMessage,
          response: revisedResponse,
          responseMode: input.responseMode
        });

        if (revisedResponse && revisedEvaluation.pass) {
          return {
            ...revisedEvaluation,
            status: "regenerated",
            response: revisedResponse,
            regenerated: true
          };
        }
      } catch {
        // Hard gate must still produce a safe final answer.
      }
    }

    const fallback = buildDeterministicFallback(input);

    return {
      ...this.evaluate({
        userMessage: input.userMessage,
        response: fallback,
        responseMode: input.responseMode
      }),
      status: "fallback",
      response: fallback,
      regenerated: Boolean(input.allowRegeneration)
    };
  }
}

export function shouldApplyResponseConstraints(mode: ResponseMode): boolean {
  return CONVERSATIONAL_MODES.has(mode) || ["deep_work", "source_grounded", "strategy"].includes(mode);
}

function buildCorrectionPrompt(
  input: ResponseConstraintGateInput,
  evaluation: ResponseConstraintGateEvaluation
): GenerateTextInput {
  return {
    systemInstruction: [
      SAMA_SPEECH_CONSTITUTION,
      ...getSamaModeStyleRules(input.responseMode),
      "",
      "Rewrite the draft so it obeys the hard output constraints.",
      "For conversational modes: no bullets, no numbered lists, under 120 words, at most one question, no option menus, no checklist.",
      "For founder_stuck: mirror the situation, give one likely diagnosis, ask one narrowing question, and do not give a plan unless the user explicitly asked for a plan.",
      "Keep the useful meaning. Sound human. Return only the final answer."
    ].join("\n"),
    messages: [{
      role: "user",
      content: [
        `User message:\n${input.userMessage}`,
        `Response mode:\n${input.responseMode}`,
        `Gate issues:\n${evaluation.issues.map((issue) => `- ${issue}`).join("\n")}`,
        `Draft response:\n${input.response}`,
        "Rewrite now."
      ].join("\n\n")
    }],
    temperature: 0.2,
    maxOutputTokens: 360,
    metadata: {
      runtime: "sama_response_constraint_gate",
      response_mode: input.responseMode,
      reasoning_effort: "minimal"
    }
  };
}

function countWords(response: string): number {
  return response.trim().split(/\s+/u).filter(Boolean).length;
}

function hasOptionMenu(response: string): boolean {
  return /\b(pick one|choose one|one word|answer with one word|write(?: it)? (?:in )?one sentence|answer(?: it)? (?:in )?one sentence)\b/iu.test(response) ||
    /\b[A-C]\s*[|/]\s*[A-C]\b/u.test(response) ||
    /\b[\p{L}\d][^\n]{0,24}\s\|\s[\p{L}\d][^\n]{0,24}\b/u.test(response);
}

function hasTacticalPlanTone(response: string): boolean {
  return /\b(here'?s (?:a|the) (?:plan|checklist|playbook|framework)|step\s+1|first,\s+second,\s+third|do this:|next move:|how to do it:)\b/iu.test(response);
}

function userAskedForStructure(userMessage: string): boolean {
  return /\b(plan|steps?|checklist|framework|playbook|bullets?|list|numbered|outline|detailed|deep dive)\b/iu.test(userMessage);
}

function buildDeterministicFallback(input: ResponseConstraintGateInput): string {
  const message = input.userMessage.toLowerCase();

  if (input.responseMode === "founder_advice" && /\b(hiring|hire|great people|talent)\b/u.test(message)) {
    return [
      "great hiring is one of the few founder jobs you can’t delegate early.",
      "",
      "early people set the default speed, taste, honesty, and ambition of the company. i’d care less about resume polish and more about slope, ownership, and judgment.",
      "",
      "the practical test is whether one specific bottleneck is painful enough that this person would raise the bar in 90 days.",
      "",
      "what role are you thinking about first?"
    ].join("\n");
  }

  if (input.responseMode === "simple_concept" && /\bambition\b/u.test(message)) {
    return [
      "ambition is useful because it changes what you consider worth suffering for.",
      "",
      "the trap is confusing size with seriousness. real ambition makes you more honest with reality, not less. it should push you to learn faster, choose harder problems, and avoid pretending small wins are enough.",
      "",
      "do you mean ambition personally, or ambition for Cosmic Q?"
    ].join("\n");
  }

  if (input.responseMode === "identity_onboarding") {
    return "got it. i’ll stay grounded in what you actually said.\n\nwhat problem have you seen so often that you can’t unsee it?";
  }

  return RESPONSE_CONSTRAINT_FALLBACK;
}
