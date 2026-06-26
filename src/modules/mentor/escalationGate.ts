import type { EscalationDecision, ResponseModeClassification } from "./responseModeTypes";

export class EscalationGate {
  public decide(classification: ResponseModeClassification): EscalationDecision {
    switch (classification.response_mode) {
      case "presence_check":
      case "casual_chat":
      case "simple_concept":
      case "founder_stuck":
        return {
          answer_fast: true,
          deep_context_required: false,
          reason: `${classification.response_mode} can be answered with the fast Sama conversation layer.`
        };
      case "identity_onboarding":
      case "self_knowledge_query":
      case "mentor_commitment":
        return {
          answer_fast: false,
          deep_context_required: true,
          reason: `${classification.response_mode} needs memory-document grounding but must stay conversational.`
        };
      case "founder_advice":
        return {
          answer_fast: false,
          deep_context_required: true,
          reason: "Founder advice benefits from persona context and relevant memory only when needed."
        };
      default:
        return {
          answer_fast: false,
          deep_context_required: true,
          reason: `${classification.response_mode} requires the deep workspace context path.`
        };
    }
  }
}
