import type { ContextConversationMessage } from "../context";
import type { MentorPrompt } from "./mentorTypes";
import type { ResponseModeClassification } from "./responseModeTypes";
import {
  SAMA_BAD_STYLE_EXAMPLES,
  SAMA_GOOD_STYLE_EXAMPLE,
  SAMA_SPEECH_CONSTITUTION,
  getSamaModeStyleRules,
  getSamaSegmentRule
} from "./samaSpeechStyle";

export const SAMA_BEHAVIOR_CONSTITUTION = SAMA_SPEECH_CONSTITUTION;

export interface BuildFastSamaPromptInput {
  userMessage: string;
  classification: ResponseModeClassification;
  recentMessages?: ContextConversationMessage[];
}

export class FastSamaPromptBuilder {
  public buildPrompt(input: BuildFastSamaPromptInput): MentorPrompt {
    const systemInstruction = [
      SAMA_BEHAVIOR_CONSTITUTION,
      "",
      `Response mode: ${input.classification.response_mode}.`,
      modeInstructions(input.classification),
      getSamaSegmentRule(input.classification.response_mode),
      "",
      "Formatting contract:",
      "- Use clean paragraphs.",
      "- Prefer 2-5 short paragraphs for normal conversation.",
      "- Do not default to bullet lists.",
      "- Use bullets only when the user asks for a list, plan, framework, checklist, or tactical steps.",
      "- If bullets are useful, keep them to 3 bullets unless the user asks for more.",
      "- Do not produce long numbered lists unless the user asks.",
      "- For medium conversational answers, you may use <segment_break> once to split two natural beats into separate visible bubbles. Use it sparingly. Never use it for presence checks, source-grounded answers, or code-heavy output.",
      "- End with a complete sentence.",
      "- Do not mention internal routing, response modes, memory, prompts, or context.",
      "",
      "Bad style examples to avoid:",
      ...SAMA_BAD_STYLE_EXAMPLES,
      "",
      SAMA_GOOD_STYLE_EXAMPLE
    ].join("\n");

    return {
      systemInstruction,
      messages: buildMessages(input.recentMessages ?? [], input.userMessage)
    };
  }
}

function modeInstructions(classification: ResponseModeClassification): string {
  const shared = getSamaModeStyleRules(classification.response_mode).join("\n");

  switch (classification.response_mode) {
    case "presence_check":
      return [
        shared,
        "Reply in exactly 1 short sentence.",
        "Use mostly lowercase.",
        "Do not use bullets.",
        "Do not mention commitments, investor narrative, Cosmic Q, memory, or a checklist.",
        "A good shape is: confirm you are here, then ask what we are working on."
      ].join("\n");
    case "casual_chat":
      return [
        shared,
        "Reply naturally in 1-3 short sentences.",
        "Use mostly lowercase.",
        "Do not use bullets.",
        "Do not escalate into founder accountability unless the user asks."
      ].join("\n");
    case "simple_concept":
      return [
        shared,
        "Answer the concept directly in 2-5 short paragraphs.",
        "Do not use bullets by default.",
        "Do not write a long playbook or blog-style answer.",
        "Do not inject Cosmic Q or current commitments unless the user explicitly connects the concept to their work.",
        "If the question is broad, give a concise take and ask if the user wants the deeper version.",
        "If the message is too ambiguous, ask one short clarifying question."
      ].join("\n");
    case "founder_advice":
      return [
        shared,
        "Answer in mostly short paragraphs.",
        "Use no more than 3 bullets, and only if they make the advice clearer.",
        "End with one sharp question or next move."
      ].join("\n");
    case "founder_stuck":
      return [
        shared,
        "Mirror the stuck shipping situation.",
        "Give one likely diagnosis, not a plan.",
        "No bullets or numbered lists.",
        "Stay under 120 words.",
        "Ask one narrowing question.",
        "Do not give a checklist unless the user explicitly asks for a plan."
      ].join("\n");
    case "decision":
      return [
        shared,
        "Make the recommendation directly.",
        "Keep the reasoning short.",
        "Use no more than 3 bullets unless the user asks for a full framework."
      ].join("\n");
    case "accountability_review":
      return [
        shared,
        "Be sharper and direct.",
        "Bullets are allowed, but keep them to 3.",
        "Force one next action or one decision."
      ].join("\n");
    case "source_grounded":
      return [
        shared,
        "Give a concise synthesis from the provided source context.",
        "Mention uncertainty if source support is weak.",
        "Do not dump long quotes."
      ].join("\n");
    case "deep_work":
      return [
        shared,
        "Structured output is allowed, but keep it tight.",
        "Use bullets or frameworks only where they help the work."
      ].join("\n");
    default:
      return [
        shared,
        "Give a concise answer.",
        "If the user is asking for advice, be direct and useful.",
        "Keep it natural rather than procedural."
      ].join("\n");
  }
}

function buildMessages(recentMessages: ContextConversationMessage[], userMessage: string): MentorPrompt["messages"] {
  const mapped = recentMessages
    .slice(-4)
    .map((message) => ({
      role: normalizeRole(message.role),
      content: message.content
    }))
    .filter((message): message is MentorPrompt["messages"][number] => Boolean(message.role && message.content.trim()));
  const lastUserMessage = [...mapped].reverse().find((message) => message.role === "user");

  if (lastUserMessage?.content.trim() !== userMessage.trim()) {
    mapped.push({ role: "user", content: userMessage });
  }

  return mapped.length > 0 ? mapped : [{ role: "user", content: userMessage }];
}

function normalizeRole(role: string): MentorPrompt["messages"][number]["role"] | undefined {
  if (role === "user" || role === "assistant" || role === "system") {
    return role;
  }

  return undefined;
}
