import type { GenerateTextInput, ModelProvider } from "../models";
import {
  SAMA_BAD_STYLE_EXAMPLES,
  SAMA_FORBIDDEN_PATTERNS,
  SAMA_GOOD_STYLE_EXAMPLE,
  SAMA_SPEECH_CONSTITUTION,
  getSamaModeStyleRules
} from "./samaSpeechStyle";
import type { ResponseMode } from "./responseModeTypes";

export type ConversationGovernorStatus =
  | "passed"
  | "flagged"
  | "revised"
  | "revised_with_warnings"
  | "failed_open";

export type ConversationGovernorSeverity = "low" | "medium" | "high";

export interface ConversationGovernorEvaluation {
  passed: boolean;
  pass: boolean;
  issues: string[];
  severity: ConversationGovernorSeverity;
  should_revise: boolean;
  suggested_style_instruction: string;
  bulletCount: number;
  numberedCount: number;
  questionCount: number;
  optionMenuDetected: boolean;
  forbiddenPatternCount: number;
  lowercaseRatio: number;
  visualSegmentCount: number;
  approximateWords: number;
}

export interface ConversationGovernorInput {
  userMessage: string;
  response: string;
  responseMode: ResponseMode;
  allowRevision?: boolean;
  streaming?: boolean;
  modelProvider?: ModelProvider;
}

export interface ConversationGovernorResult extends ConversationGovernorEvaluation {
  status: ConversationGovernorStatus;
  response: string;
  revised: boolean;
  warning?: string;
}

export class ConversationGovernor {
  public evaluate(input: Pick<ConversationGovernorInput, "userMessage" | "response" | "responseMode">): ConversationGovernorEvaluation {
    const bulletCount = countBullets(input.response);
    const numberedCount = countNumberedItems(input.response);
    const questionCount = countQuestions(input.response);
    const optionMenuDetected = hasOptionMenuTone(input.response);
    const forbiddenPatternCount = countForbiddenPatterns(input.response);
    const lowercaseRatio = getLowercaseRatio(input.response);
    const approximateWords = countWords(input.response);
    const visualSegmentCount = countVisualSegments(input.response);
    const issues: string[] = [];

    if (questionCount > maxQuestionsForMode(input.responseMode)) {
      issues.push(`Too many questions for ${input.responseMode}; ask one main question at a time.`);
    }

    if (bulletCount > maxBulletsForMode(input.responseMode, input.userMessage)) {
      issues.push(`Too many bullet points for ${input.responseMode}.`);
    }

    if (numberedCount > maxNumberedItemsForMode(input.responseMode, input.userMessage)) {
      issues.push(`Too many numbered items for ${input.responseMode}.`);
    }

    if (optionMenuDetected && !userAskedForOptions(input.userMessage)) {
      issues.push("Option/menu tone detected; do not force menus in normal conversation.");
    }

    if (forbiddenPatternCount > 0 && !userAskedForOptions(input.userMessage)) {
      issues.push("Forbidden pattern detected; remove constrained-choice or polluted business phrasing.");
    }

    if (approximateWords > maxWordsForMode(input.responseMode, input.userMessage)) {
      issues.push(`Response is too long for ${input.responseMode}.`);
    }

    if (shouldEnforceLowercase(input.responseMode) && lowercaseRatio < 0.68) {
      issues.push("Response is not mostly lowercase enough for Sama voice.");
    }

    if (hasRoboticChecklistTone(input.response, input.userMessage, input.responseMode)) {
      issues.push("Robotic checklist/framework tone detected.");
    }

    if (hasUnsupportedBusinessInvention(input.userMessage, input.response, input.responseMode)) {
      issues.push("Unsupported business specifics detected; ask before prescribing strategy.");
    }

    if (hasMemoryOveruse(input.response, input.responseMode)) {
      issues.push("Memory/current-work context is too visible for this mode.");
    }

    if (input.responseMode === "presence_check" && visualSegmentCount > 1) {
      issues.push("Presence checks should not use multiple visual segments.");
    }

    if (doesNotAnswerActualMessageFirst(input.userMessage, input.response, input.responseMode)) {
      issues.push("Response does not answer the user's actual message first.");
    }

    const severity = getGovernorSeverity(issues);

    return {
      passed: issues.length === 0,
      pass: issues.length === 0,
      issues,
      severity,
      should_revise: issues.length > 0 && severity !== "low",
      suggested_style_instruction: buildSuggestedStyleInstruction(input.responseMode, issues),
      bulletCount,
      numberedCount,
      questionCount,
      optionMenuDetected,
      forbiddenPatternCount,
      lowercaseRatio,
      visualSegmentCount,
      approximateWords
    };
  }

  public async govern(input: ConversationGovernorInput): Promise<ConversationGovernorResult> {
    const evaluation = this.evaluate(input);

    if (evaluation.passed) {
      return {
        ...evaluation,
        status: "passed",
        response: input.response,
        revised: false
      };
    }

    if (!input.allowRevision || input.streaming || !input.modelProvider) {
      return {
        ...evaluation,
        status: "flagged",
        response: input.response,
        revised: false
      };
    }

    try {
      const revised = await input.modelProvider.generateText(buildRevisionInput(input, evaluation));
      const revisedResponse = revised.text.trim();

      if (!revisedResponse) {
        return {
          ...evaluation,
          status: "failed_open",
          response: input.response,
          revised: false,
          warning: "Conversation governor revision returned an empty response."
        };
      }

      const revisedEvaluation = this.evaluate({
        userMessage: input.userMessage,
        response: revisedResponse,
        responseMode: input.responseMode
      });
      const fallback = buildDeterministicSafeResponse(input, revisedEvaluation);

      if (!revisedEvaluation.passed && fallback) {
        return {
          ...this.evaluate({
            userMessage: input.userMessage,
            response: fallback,
            responseMode: input.responseMode
          }),
          status: "revised",
          response: fallback,
          revised: true,
          warning: "Conversation governor used a deterministic safe fallback."
        };
      }

      return {
        ...revisedEvaluation,
        status: revisedEvaluation.passed ? "revised" : "revised_with_warnings",
        response: revisedResponse,
        revised: true,
        warning: revisedEvaluation.passed ? undefined : revisedEvaluation.issues.join(" ")
      };
    } catch (error) {
      const fallback = buildDeterministicSafeResponse(input, evaluation);

      if (fallback) {
        return {
          ...this.evaluate({
            userMessage: input.userMessage,
            response: fallback,
            responseMode: input.responseMode
          }),
          status: "revised",
          response: fallback,
          revised: true,
          warning: "Conversation governor used a deterministic safe fallback after revision failure."
        };
      }

      return {
        ...evaluation,
        status: "failed_open",
        response: input.response,
        revised: false,
        warning: error instanceof Error ? error.message : "Conversation governor revision failed."
      };
    }
  }
}

function buildDeterministicSafeResponse(
  input: ConversationGovernorInput,
  evaluation: ConversationGovernorEvaluation
): string | undefined {
  const shouldFallback = evaluation.issues.some((issue) =>
    /Unsupported business specifics|Option\/menu tone|Too many questions/u.test(issue)
  );

  if (!shouldFallback) {
    return undefined;
  }

  switch (input.responseMode) {
    case "presence_check":
      return "i’m here. what are we working on?";
    case "mentor_commitment":
      return "fair. i’ll slow down.\n\nwhat’s the one product problem you want to solve first?";
    case "identity_onboarding":
      return "got it. i’ll stay grounded in what you actually said.\n\nwhat problem have you seen so often that you can’t unsee it?";
    case "casual_chat":
      return "got it. what do you want to look at next?";
    case "simple_concept":
      return "the simple version: don’t make it abstract yet.\n\nwhat angle do you want to go deeper on?";
    default:
      return undefined;
  }
}

export function countVisualSegments(response: string): number {
  const segments = response.split(/<segment_break>/giu).map((segment) => segment.trim()).filter(Boolean);
  return Math.max(1, segments.length);
}

function buildRevisionInput(
  input: ConversationGovernorInput,
  evaluation: ConversationGovernorEvaluation
): GenerateTextInput {
  return {
    systemInstruction: [
      SAMA_SPEECH_CONSTITUTION,
      ...getSamaModeStyleRules(input.responseMode),
      "",
      "Revise the draft into one natural Sama Mentor response.",
      "Fix the listed conversation-governor issues.",
      evaluation.suggested_style_instruction,
      "Keep the answer human, mostly lowercase, concise, and grounded.",
      "Do not mention the governor, prompt, model, memory system, or revision process.",
      "Return only the revised answer.",
      "",
      ...SAMA_BAD_STYLE_EXAMPLES,
      "",
      SAMA_GOOD_STYLE_EXAMPLE
    ].join("\n"),
    messages: [{
      role: "user",
      content: [
        `User message:\n${input.userMessage}`,
        `Response mode:\n${input.responseMode}`,
        `Governor issues:\n${evaluation.issues.map((issue) => `- ${issue}`).join("\n")}`,
        `Draft response:\n${input.response}`,
        "Rewrite now."
      ].join("\n\n")
    }],
    temperature: 0.25,
    maxOutputTokens: maxRevisionTokens(input.responseMode),
    metadata: {
      runtime: "sama_conversation_governor",
      response_mode: input.responseMode,
      reasoning_effort: "minimal"
    }
  };
}

function countBullets(response: string): number {
  return response.split(/\r?\n/u).filter((line) => /^\s*[-*]\s+/u.test(line)).length;
}

function countNumberedItems(response: string): number {
  return response.split(/\r?\n/u).filter((line) => /^\s*\d+[.)]\s+/u.test(line)).length;
}

function countQuestions(response: string): number {
  return (response.match(/\?/gu) ?? []).length;
}

function countForbiddenPatterns(response: string): number {
  return SAMA_FORBIDDEN_PATTERNS.filter((pattern) => pattern.test(response)).length;
}

function countWords(response: string): number {
  return response.trim().split(/\s+/u).filter(Boolean).length;
}

function getLowercaseRatio(response: string): number {
  const words = response.match(/\p{L}[\p{L}\p{M}'’-]*/gu) ?? [];
  const relevant = words.filter((word) => {
    if (word.length <= 1) {
      return false;
    }

    if (/^(Cosmic|OpenAI|YC|GPT|Sama|Khetesh|Akoliya|Palanpur|Gujarat|Edutor)$/u.test(word)) {
      return false;
    }

    if (/^[A-Z0-9-]+$/u.test(word) && word.length <= 5) {
      return false;
    }

    return true;
  });

  if (relevant.length === 0) {
    return 1;
  }

  const lowercase = relevant.filter((word) => word[0] === word[0]?.toLocaleLowerCase()).length;
  return lowercase / relevant.length;
}

function shouldEnforceLowercase(mode: ResponseMode): boolean {
  return [
    "presence_check",
    "casual_chat",
    "simple_concept",
    "identity_onboarding",
    "mentor_commitment",
    "founder_advice",
    "emotional_reset"
  ].includes(mode);
}

function getGovernorSeverity(issues: string[]): ConversationGovernorSeverity {
  if (issues.some((issue) =>
    /Unsupported business specifics|Forbidden pattern|Option\/menu tone|Too many questions|does not answer/u.test(issue)
  )) {
    return "high";
  }

  if (issues.some((issue) => /Too many bullet|Too many numbered|Robotic checklist|too long|lowercase/u.test(issue))) {
    return "medium";
  }

  return issues.length > 0 ? "low" : "low";
}

function buildSuggestedStyleInstruction(mode: ResponseMode, issues: string[]): string {
  if (issues.length === 0) {
    return "Style passed. Keep the response as-is.";
  }

  const instructions = [
    "keep the same useful meaning, but make it sound like a calm human mentor.",
    "write mostly lowercase, preserve important proper nouns, and use short natural prose.",
    "remove bullets, numbered lists, and option menus unless the user explicitly asked for that structure.",
    "ask at most one main question.",
    "do not invent strategy, ideal-customer profile, wedge, go-to-market plan, pricing, metrics, or customer segments."
  ];

  if (mode === "presence_check" || mode === "casual_chat") {
    instructions.push("make it brief enough to feel like a real conversational reply.");
  }

  if (mode === "identity_onboarding" || mode === "mentor_commitment") {
    instructions.push("acknowledge what the user actually said and ask one grounded follow-up before prescribing.");
  }

  return instructions.join(" ");
}

function maxQuestionsForMode(mode: ResponseMode): number {
  switch (mode) {
    case "presence_check":
    case "casual_chat":
    case "simple_concept":
    case "founder_advice":
    case "founder_stuck":
    case "identity_onboarding":
    case "mentor_commitment":
    case "emotional_reset":
      return 1;
    default:
      return 2;
  }
}

function maxBulletsForMode(mode: ResponseMode, userMessage: string): number {
  if (userAskedForStructure(userMessage)) {
    return 10;
  }

  switch (mode) {
    case "presence_check":
    case "casual_chat":
    case "simple_concept":
    case "identity_onboarding":
    case "mentor_commitment":
    case "founder_stuck":
      return 0;
    case "founder_advice":
    case "accountability_review":
    case "execution_focus":
    case "decision":
      return 3;
    default:
      return 5;
  }
}

function maxNumberedItemsForMode(mode: ResponseMode, userMessage: string): number {
  if (userAskedForStructure(userMessage)) {
    return 10;
  }

  switch (mode) {
    case "presence_check":
    case "casual_chat":
    case "simple_concept":
    case "identity_onboarding":
    case "mentor_commitment":
    case "founder_stuck":
      return 0;
    case "founder_advice":
      return 3;
    default:
      return 5;
  }
}

function maxWordsForMode(mode: ResponseMode, userMessage: string): number {
  if (userAskedForStructure(userMessage)) {
    return 900;
  }

  switch (mode) {
    case "presence_check":
      return 30;
    case "casual_chat":
      return 80;
    case "identity_onboarding":
    case "mentor_commitment":
      return 170;
    case "simple_concept":
      return 260;
    case "founder_stuck":
      return 120;
    case "founder_advice":
      return 320;
    case "emotional_reset":
      return 220;
    default:
      return 700;
  }
}

function maxRevisionTokens(mode: ResponseMode): number {
  switch (mode) {
    case "presence_check":
      return 80;
    case "casual_chat":
      return 140;
    case "identity_onboarding":
    case "mentor_commitment":
      return 360;
    case "simple_concept":
    case "founder_stuck":
      return 520;
    case "founder_advice":
      return 650;
    default:
      return 1100;
  }
}

function userAskedForStructure(userMessage: string): boolean {
  return /\b(list|bullets?|numbered|steps?|checklist|framework|plan|playbook|table|compare|detailed|full|options?)\b/iu.test(userMessage);
}

function userAskedForOptions(userMessage: string): boolean {
  return /\b(options?|choices?|pick|choose|which one|a or b|menu)\b/iu.test(userMessage);
}

function hasOptionMenuTone(response: string): boolean {
  return /\b(pick one|choose one|one word|answer with one word|write(?: it)? (?:in )?one sentence|answer(?: it)? (?:in )?one sentence)\b/iu.test(response) ||
    /\b(?:product|positioning|users|execution|content|assess|tutorops|comm)\s*\|\s*(?:product|positioning|users|execution|content|assess|tutorops|comm)\b/iu.test(response) ||
    /\bproduct,\s*positioning,\s*users,?\s*(?:or|and)\s*execution\b/iu.test(response);
}

function hasRoboticChecklistTone(response: string, userMessage: string, mode: ResponseMode): boolean {
  if (userAskedForStructure(userMessage) || mode === "deep_work") {
    return false;
  }

  return /\b(here'?s (?:a|the) (?:framework|playbook|checklist|plan)|step 1|first, second, third|use this framework)\b/iu.test(response);
}

function hasUnsupportedBusinessInvention(userMessage: string, response: string, mode: ResponseMode): boolean {
  if (userAskedForBusinessSpecifics(userMessage, mode)) {
    return false;
  }

  return /\b(ICP|GTM|go[-\s]?to[-\s]?market|pricing|charge\s+\$?\d|customer segment|user segment|target customer|target user|pilot|ARR|MRR|CAC|LTV|conversion rate)\b/iu.test(response) ||
    /\b(your wedge is|your wedge should|the wedge is|start with the wedge)\b/iu.test(response) ||
    (["identity_onboarding", "mentor_commitment", "casual_chat", "simple_concept"].includes(mode) &&
      mentionsUnprovidedSegment(userMessage, response));
}

function userAskedForBusinessSpecifics(userMessage: string, mode: ResponseMode): boolean {
  if (["decision", "strategy", "execution_focus", "accountability_review", "deep_work"].includes(mode)) {
    return true;
  }

  return /\b(strategy|positioning|wedge|gtm|go[-\s]?to[-\s]?market|pricing|customer segment|user segment|market|metrics?|fundraising|investors?|roadmap|plan|execute|execution|what should|should i|how should)\b/iu.test(userMessage);
}

function hasMemoryOveruse(response: string, mode: ResponseMode): boolean {
  if (!["presence_check", "casual_chat", "simple_concept", "identity_onboarding"].includes(mode)) {
    return false;
  }

  return /\b(current working memory|memory says|stored memory|your commitments?|investor narrative|open loops?)\b/iu.test(response);
}

function doesNotAnswerActualMessageFirst(userMessage: string, response: string, mode: ResponseMode): boolean {
  const firstChunk = response.trim().slice(0, 260);

  if (!firstChunk) {
    return true;
  }

  if (mode === "presence_check") {
    return !/\b(here|yes|yeah|with you|i’m here|i am here)\b/iu.test(firstChunk);
  }

  if (mode === "identity_onboarding" && /\b(khetesh|cosmic q|building|founder|got it|understood|that’s real signal|that is real signal)\b/iu.test(userMessage)) {
    return !/\b(khetesh|cosmic q|got it|understood|that’s real signal|that is real signal|real signal)\b/iu.test(firstChunk);
  }

  if (mode === "mentor_commitment" && /\b(one question|mentor|understood|help me|execute)\b/iu.test(userMessage)) {
    return !/\b(fair|got it|understood|yes|i’ll|i will)\b/iu.test(firstChunk);
  }

  if (mode === "simple_concept" && /\bambition|hiring|focus|ruthlessness|judgment\b/iu.test(userMessage)) {
    const concept = userMessage.match(/\b(ambition|hiring|focus|ruthlessness|judgment)\b/iu)?.[1];
    return Boolean(concept && !new RegExp(`\\b${escapeRegExp(concept)}\\b`, "iu").test(firstChunk));
  }

  return false;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function mentionsUnprovidedSegment(userMessage: string, response: string): boolean {
  return [
    /\bteachers?\b/iu,
    /\bstudents?\b/iu,
    /\bschools?\b/iu,
    /\bfounders?\b/iu,
    /\bheads? of support\b/iu,
    /\bSaaS\b/u,
    /\benterprise\b/iu
  ].some((pattern) => pattern.test(response) && !pattern.test(userMessage));
}
