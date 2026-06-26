import type { ModelProvider } from "../models";
import { MentorCriticPromptBuilder, MENTOR_CRITIC_SCHEMA } from "./mentorCriticPromptBuilder";
import type {
  MentorCriticInput,
  MentorCriticModelOutput,
  MentorCriticResult,
  MentorCriticScores
} from "./mentorCriticTypes";

export interface MentorCriticServiceOptions {
  modelProvider: ModelProvider;
  promptBuilder?: MentorCriticPromptBuilder;
}

export class MentorCriticService {
  private readonly modelProvider: ModelProvider;

  private readonly promptBuilder: MentorCriticPromptBuilder;

  public constructor(options: MentorCriticServiceOptions) {
    this.modelProvider = options.modelProvider;
    this.promptBuilder = options.promptBuilder ?? new MentorCriticPromptBuilder();
  }

  public async evaluateResponse(input: MentorCriticInput): Promise<MentorCriticResult> {
    const prompt = this.promptBuilder.buildPrompt(input);
    const output = await this.modelProvider.generateStructured<MentorCriticModelOutput>({
      systemInstruction: prompt.systemInstruction,
      messages: prompt.messages,
      schema: MENTOR_CRITIC_SCHEMA,
      temperature: 0,
      maxOutputTokens: 1600,
      metadata: {
        runtime: "sama_mentor_critic",
        intent: input.intent.primary_intent,
        reasoning_effort: "minimal"
      }
    });

    return applyAntiInventionGuard(normalizeCriticOutput(output.data), input);
  }
}

export function normalizeCriticOutput(output: Partial<MentorCriticModelOutput>): MentorCriticResult {
  const validationIssues: string[] = [];
  const issues = Array.isArray(output.issues)
    ? output.issues.filter((issue): issue is string => typeof issue === "string" && issue.trim().length > 0)
    : [];
  const scores = normalizeScores(output.scores, validationIssues);
  const reason = typeof output.reason === "string" && output.reason.trim()
    ? output.reason.trim()
    : "Critic did not provide a reason.";
  const suggestedRevision = typeof output.suggested_revision === "string" && output.suggested_revision.trim()
    ? output.suggested_revision.trim()
    : undefined;
  const allIssues = [...issues, ...validationIssues];

  return {
    pass: passesLocalRule(scores, allIssues) && output.pass === true,
    issues: allIssues,
    suggested_revision: suggestedRevision,
    scores,
    reason
  };
}

export function passesLocalRule(scores: MentorCriticScores, issues: string[]): boolean {
  return (
    scores.persona_consistency >= 7 &&
    scores.specificity >= 7 &&
    scores.usefulness >= 7 &&
    scores.actionability >= 7 &&
    scores.concision >= 6 &&
    scores.grounding >= 6 &&
    !hasCriticalIssue(issues)
  );
}

export function detectUnsupportedBusinessInvention(
  input: Pick<MentorCriticInput, "user_message" | "draft_response" | "intent">
): string[] {
  const issues: string[] = [];
  const userMessage = input.user_message;
  const draftResponse = input.draft_response;

  for (const pattern of POLLUTED_SUPPORT_PATTERNS) {
    if (pattern.pattern.test(draftResponse) && !pattern.pattern.test(userMessage)) {
      issues.push(`Critical unsupported business invention: introduced ${pattern.label} without user-provided context.`);
    }
  }

  if (!userAskedForBusinessSpecifics(input)) {
    for (const pattern of UNSUPPORTED_BUSINESS_SPECIFIC_PATTERNS) {
      if (pattern.pattern.test(draftResponse) && !pattern.pattern.test(userMessage)) {
        issues.push(`Critical unsupported business invention: introduced ${pattern.label} before asking for missing context.`);
      }
    }
  }

  return issues;
}

function applyAntiInventionGuard(
  result: MentorCriticResult,
  input: MentorCriticInput
): MentorCriticResult {
  const inventionIssues = detectUnsupportedBusinessInvention(input);
  const styleIssues = detectConversationalStyleIssues(input);
  const guardIssues = [...inventionIssues, ...styleIssues];

  if (guardIssues.length === 0) {
    return result;
  }

  const issues = [...result.issues, ...guardIssues];

  return {
    ...result,
    pass: false,
    issues,
    suggested_revision: result.suggested_revision ?? "Revise into a concise, conversational answer. Remove unsupported business specifics, avoid a long bullet-heavy playbook, answer the user's actual message, and ask one sharp follow-up if needed.",
    reason: `${result.reason} Local response guard failed the response for unsupported specifics or non-conversational formatting.`
  };
}

export function detectConversationalStyleIssues(
  input: Pick<MentorCriticInput, "user_message" | "draft_response" | "intent">
): string[] {
  const issues: string[] = [];
  const userMessage = input.user_message.toLowerCase();
  const response = input.draft_response;
  const bulletCount = response.split(/\r?\n/u).filter((line) => /^\s*(?:[-*]|\d+[.)])\s+/u.test(line)).length;
  const headingCount = response.split(/\r?\n/u).filter((line) => /^\s{0,3}#{1,4}\s+/u.test(line)).length;
  const wordCount = response.trim().split(/\s+/u).filter(Boolean).length;
  const userAskedForStructure = /\b(list|bullets?|steps?|checklist|framework|plan|playbook|outline|table|compare|deep|detailed|full)\b/iu.test(userMessage);
  const deepIntent = ["strategy", "execution", "source_grounding"].includes(input.intent.primary_intent);
  const conversationalMessage = isConversationalStyleMessage(userMessage);

  if (conversationalMessage && bulletCount > 0) {
    issues.push("Critical conversational style issue: checklist bullets are not allowed for this conversational answer.");
  } else if (!userAskedForStructure && !deepIntent && bulletCount > 5) {
    issues.push("Critical conversational style issue: response used more than 5 bullets for a non-deep conversational answer.");
  }

  if (conversationalMessage && wordCount > 140) {
    issues.push("Critical conversational style issue: response is too long for this conversational answer.");
  }

  if (conversationalMessage && (response.match(/\?/gu) ?? []).length > 1) {
    issues.push("Critical conversational style issue: response asks too many questions.");
  }

  if (!userAskedForStructure && !deepIntent && headingCount > 2) {
    issues.push("Critical conversational style issue: response looks like a structured article instead of a conversation.");
  }

  if (!userAskedForStructure && !deepIntent && wordCount > 450) {
    issues.push("Critical conversational style issue: response is too long for the user's conversational ask.");
  }

  return issues;
}

function isConversationalStyleMessage(message: string): boolean {
  return /\b(stuck|blocked|not able to ship|mvp|unable to launch|ship first version|tell me what you think|ambition|i['’]?m|i am|do you know me|ask me one question|hiring great people)\b/iu.test(message);
}

function userAskedForBusinessSpecifics(input: Pick<MentorCriticInput, "user_message" | "intent">): boolean {
  const message = input.user_message.toLowerCase();
  const strategicIntent = [
    "decision",
    "strategy",
    "execution",
    "fundraising",
    "product",
    "hiring",
    "focus"
  ].includes(input.intent.primary_intent);

  return strategicIntent || /\b(strategy|positioning|wedge|gtm|go[-\s]?to[-\s]?market|pricing|price|charge|icp|customer segment|user segment|users?|customers?|market|metrics?|fundraising|investors?|roadmap|plan|execute|execution|what should|should i|how should)\b/u.test(message);
}

const POLLUTED_SUPPORT_PATTERNS = [
  { label: "Zendesk", pattern: /\bzendesk\b/iu },
  { label: "Intercom", pattern: /\bintercom\b/iu },
  { label: "Head of Support", pattern: /\bheads?\s+of\s+support\b/iu },
  { label: "50-500 agent support segment", pattern: /\b50\s*[–-]\s*500\s+agents?\b/iu },
  { label: "AHT", pattern: /\baht\b/iu },
  { label: "ticket deflection", pattern: /\bdeflect(?:ing)?\s+tickets?\b|\bticket[-\s]?deflection\b/iu },
  { label: "SaaS support", pattern: /\bsaas\s+support\b/iu },
  { label: "AI answer layer", pattern: /\bai\s+answer\s+layer\b/iu },
  { label: "14-day pilot", pattern: /\b14[-\s]?day\s+pilot\b/iu },
  { label: "$3,000 pricing", pattern: /\$3,?000\b/iu }
] as const;

const UNSUPPORTED_BUSINESS_SPECIFIC_PATTERNS = [
  { label: "ICP", pattern: /\bICP\b/u },
  { label: "GTM plan", pattern: /\bGTM\b|\bgo[-\s]?to[-\s]?market\b/iu },
  { label: "pricing", pattern: /\bprice\s+(?:it|this|at)|\bcharge\s+\$?\d|\bpricing\b|\$\d/iu },
  { label: "customer segment", pattern: /\b(customer|user)\s+segment\b|\btarget\s+(?:customers?|users?)\b/iu },
  { label: "wedge", pattern: /\byour\s+wedge\s+(?:is|should)|\bthe\s+wedge\s+(?:is|should)|\bstart\s+with\s+the\s+wedge\b/iu },
  { label: "pilot", pattern: /\bpilot\s+(?:with|for|priced|price|offer)\b/iu },
  { label: "fundraising plan", pattern: /\bfundraising\s+(?:plan|timeline|target)|\binvestor\s+(?:plan|outreach|pipeline)\b/iu },
  { label: "product direction", pattern: /\b(product\s+direction|roadmap\s+should|build\s+this\s+feature)\b/iu },
  { label: "business metrics", pattern: /\b(AHT|ARR|MRR|CAC|LTV|conversion rate|deflection rate)\b/u }
] as const;

function normalizeScores(
  scores: Partial<MentorCriticScores> | undefined,
  validationIssues: string[]
): MentorCriticScores {
  return {
    persona_consistency: normalizeScore(scores?.persona_consistency, "persona_consistency", validationIssues),
    specificity: normalizeScore(scores?.specificity, "specificity", validationIssues),
    usefulness: normalizeScore(scores?.usefulness, "usefulness", validationIssues),
    actionability: normalizeScore(scores?.actionability, "actionability", validationIssues),
    concision: normalizeScore(scores?.concision, "concision", validationIssues),
    grounding: normalizeScore(scores?.grounding, "grounding", validationIssues)
  };
}

function normalizeScore(value: unknown, key: keyof MentorCriticScores, validationIssues: string[]): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 1 && value <= 10) {
    return value;
  }

  validationIssues.push(`Invalid critic score for ${key}; treating as failing score.`);
  return 1;
}

function hasCriticalIssue(issues: string[]): boolean {
  return issues.some((issue) => issue.toLowerCase().includes("critical"));
}
