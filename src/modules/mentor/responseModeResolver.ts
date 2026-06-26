import type { Intent, IntentClassification } from "../context";
import type { ResponseMode, ResponseModeClassification } from "./responseModeTypes";

export class ResponseModeResolver {
  public resolve(userMessage: string): ResponseModeClassification {
    const normalized = normalize(userMessage);
    const hints = extractHints(normalized);
    const mode = classifyMode(normalized);
    const intent = buildIntent(mode, normalized, hints);
    const currentWorkingPolicy = getCurrentWorkingPolicy(mode, normalized);
    const policy = getModePolicy(mode);

    return {
      response_mode: mode,
      intent,
      confidence_score: confidenceForMode(mode, normalized),
      reason: reasonForMode(mode, normalized),
      retrieval_hints: hints,
      current_working_memory_should_act: currentWorkingPolicy.actedOn,
      current_working_memory_action_reason: currentWorkingPolicy.reason,
      critic_default: policy.critic,
      memory_writeback_default: policy.memoryWriteback
    };
  }
}

function classifyMode(message: string): ResponseMode {
  if (isPresenceCheck(message)) {
    return "presence_check";
  }

  if (isSelfKnowledgeQuery(message)) {
    return "self_knowledge_query";
  }

  if (isOneQuestionPreference(message)) {
    return "mentor_commitment";
  }

  if (isMentorCommitment(message)) {
    return "mentor_commitment";
  }

  if (isFounderStuck(message)) {
    return "founder_stuck";
  }

  if (isIdentityOnboarding(message)) {
    return "identity_onboarding";
  }

  if (matches(message, /\b(according to sam|what did sam say|from sources|based on sources|original material|show evidence|quote|source-grounded|source grounded)\b/u)) {
    return "source_grounded";
  }

  if (matches(message, /\b(review|analyze|audit|rewrite|build strategy|create plan|compare options|pitch|deck|positioning|narrative)\b/u)) {
    return matches(message, /\b(cosmic q|cosmicq|positioning|strategy|wedge|market|users?|product|fundraising|investor)\b/u)
      ? "deep_work"
      : "strategy";
  }

  if (matches(message, /\b(what should i work on today|what should i focus on today|hold me accountable|accountability|check my progress|did i finish|what did i commit|commitments?|open loops?)\b/u)) {
    return "accountability_review";
  }

  if (matches(message, /\b(stuck|demotivated|not cut out|overwhelmed|unfocused|scared|afraid|burned out|burnt out|feel down)\b/u)) {
    return "emotional_reset";
  }

  if (matches(message, /\b(hire|hiring|team|talent|great people|cofounder|leadership)\b/u) &&
    !matches(message, /\b(should i hire|should we hire|do i hire|do we hire|hire or wait|hire now)\b/u)) {
    return "founder_advice";
  }

  if (matches(message, /\b(should i|should we|do i|do we|raise now|raise or wait|hire|pivot|choose|decide|a or b|option)\b/u)) {
    return "decision";
  }

  if (matches(message, /\b(execute|execution|focus|ship|finish|next action|next move|overbuild|overbuilding|avoidance)\b/u)) {
    return "execution_focus";
  }

  if (matches(message, /\b(strategy|strategic|wedge|market|roadmap|positioning|cosmic q|cosmicq)\b/u)) {
    return "strategy";
  }

  if (matches(message, /\b(advice|how should i think|what should a founder|founder do|fundraising|product|hiring|users?)\b/u)) {
    return "founder_advice";
  }

  if (isSimpleConcept(message)) {
    return "simple_concept";
  }

  if (message.split(/\s+/u).length <= 5) {
    return "casual_chat";
  }

  return "founder_advice";
}

function buildIntent(mode: ResponseMode, message: string, hints: string[]): IntentClassification {
  const secondary = new Set<Intent>();
  let primary: Intent = "generic";

  if (matches(message, /\b(raise|fundraising|investor|deck|narrative)\b/u)) {
    primary = mode === "decision" ? "fundraising" : "fundraising";
    secondary.add("decision");
  } else if (matches(message, /\b(product|users?|customer|wedge|overbuild|launch)\b/u)) {
    primary = "product";
    secondary.add("strategy");
  } else if (matches(message, /\b(hire|hiring|team|cofounder|talent|leadership)\b/u)) {
    primary = "hiring";
  } else if (matches(message, /\b(ambition|ambitious|scale|think bigger|small)\b/u)) {
    primary = "ambition";
  } else if (matches(message, /\b(cosmic q|cosmicq|strategy|positioning|market|roadmap)\b/u)) {
    primary = "strategy";
    secondary.add("product");
  }

  switch (mode) {
    case "presence_check":
    case "casual_chat":
      primary = "generic";
      break;
    case "identity_onboarding":
      primary = "generic";
      if (matches(message, /\b(cosmic q|cosmicq|building|founder)\b/u)) {
        secondary.add("strategy");
      }
      break;
    case "self_knowledge_query":
      primary = "memory_review";
      if (matches(message, /\b(cosmic q|cosmicq)\b/u)) {
        secondary.add("strategy");
      }
      break;
    case "mentor_commitment":
      primary = "generic";
      secondary.add("focus");
      break;
    case "simple_concept":
      primary = primary === "generic" ? "generic" : primary;
      break;
    case "founder_stuck":
      primary = matches(message, /\b(mvp|product|ship|launch|version)\b/u) ? "product" : "focus";
      secondary.add("execution");
      break;
    case "source_grounded":
      secondary.add(primary === "generic" ? "ambition" : primary);
      primary = "source_grounding";
      break;
    case "decision":
      if (primary === "generic") {
        primary = "decision";
      } else {
        secondary.add("decision");
      }
      break;
    case "accountability_review":
      primary = "memory_review";
      secondary.add("focus");
      break;
    case "execution_focus":
      primary = "focus";
      secondary.add("execution");
      break;
    case "emotional_reset":
      primary = "emotional_reset";
      if (matches(message, /\b(focus|unfocused|stuck)\b/u)) {
        secondary.add("focus");
      }
      break;
    case "deep_work":
      if (primary === "generic") {
        primary = "strategy";
      }
      break;
    case "strategy":
      primary = primary === "generic" ? "strategy" : primary;
      break;
    case "founder_advice":
    case "proactive_checkin":
      primary = primary === "generic" ? "generic" : primary;
      break;
  }

  return {
    primary_intent: primary,
    secondary_intents: Array.from(secondary).filter((intent) => intent !== primary),
    confidence_score: confidenceForMode(mode, message),
    reason: reasonForMode(mode, message),
    retrieval_hints: [mode, ...hints].slice(0, 10)
  };
}

function isPresenceCheck(message: string): boolean {
  return /^(hey|hi|hello|yo|ping|test|there|you there|are you there|u there|you are there|are you here|you here)[?.!\s]*$/u.test(message);
}

function isSelfKnowledgeQuery(message: string): boolean {
  return matches(message, /\b(do you know me|what do you know about me|what do you know about cosmic q|what do you know about cosmicq|who am i|who am i\?|what am i building)\b/u);
}

function isMentorCommitment(message: string): boolean {
  return matches(message, /\b(i need your help as (a )?mentor|help me execute|help me build|be with me|mentor me|as my mentor|execute like hell|understood\?)\b/u);
}

function isIdentityOnboarding(message: string): boolean {
  return matches(message, /\b(i['’]?m|i am|my name is|this is)\s+[a-z][a-z0-9_-]*\b/u) ||
    matches(message, /\b(i['’]?m|i am)\s+(the\s+)?founder of\b/u) ||
    matches(message, /\b(i['’]?m|i am)\s+building\b/u) ||
    matches(message, /\bcosmic q is\b|\bcosmicq is\b/u);
}

function isOneQuestionPreference(message: string): boolean {
  return matches(message, /\b(one question at a time|ask me one question|ask one question|slow down|one thing at a time)\b/u);
}

function isSimpleConcept(message: string): boolean {
  return matches(message, /\b(tell me what you think about|what is|what do you think about|explain|define)\b/u) ||
    /^(ambition|focus|ruthlessness|founder ruthlessness|strategy|discipline)[?.!\s]*$/u.test(message);
}

function isFounderStuck(message: string): boolean {
  const stuckSignal = /\b(stuck|blocked|not able to ship|not shipping|unable to ship|unable to launch|can'?t ship|cannot ship|mvp not shipping)\b/u.test(message);
  const shippingSignal = /\b(mvp|ship|shipping|launch|first version|version|3 months|three months)\b/u.test(message);

  return (stuckSignal && shippingSignal) ||
    /\b(after|for)\s+(3|three)\s+months\b/u.test(message) && /\b(mvp|ship|shipping|launch|version)\b/u.test(message);
}

function getModePolicy(mode: ResponseMode): { critic: boolean; memoryWriteback: boolean } {
  switch (mode) {
    case "presence_check":
    case "casual_chat":
    case "simple_concept":
    case "founder_stuck":
      return { critic: false, memoryWriteback: false };
    case "self_knowledge_query":
      return { critic: true, memoryWriteback: false };
    case "identity_onboarding":
    case "mentor_commitment":
      return { critic: true, memoryWriteback: true };
    case "source_grounded":
      return { critic: true, memoryWriteback: false };
    default:
      return { critic: true, memoryWriteback: true };
  }
}

function getCurrentWorkingPolicy(mode: ResponseMode, message: string): { actedOn: boolean; reason: string } {
  if (mode === "presence_check" || mode === "casual_chat") {
    return { actedOn: false, reason: "Presence/casual messages should not activate current working memory." };
  }

  if (mode === "identity_onboarding") {
    return { actedOn: false, reason: "Identity/context onboarding should store grounding before prescribing execution." };
  }

  if (mode === "self_knowledge_query") {
    return { actedOn: false, reason: "Self-knowledge queries should report memory, not turn current work into advice." };
  }

  if (mode === "mentor_commitment") {
    return { actedOn: false, reason: "Mentor-contract messages should acknowledge the working relationship before acting on current work." };
  }

  if (mode === "simple_concept") {
    return matches(message, /\b(my work|my company|my startup|about me|cosmic q|cosmicq|today|company)\b/u)
      ? { actedOn: true, reason: "Simple concept was explicitly connected to the founder's work." }
      : { actedOn: false, reason: "Simple concept did not ask for founder/work accountability." };
  }

  if (mode === "founder_stuck") {
    return {
      actedOn: false,
      reason: "Founder-stuck mode should respond to the latest blocker first; memory writeback can capture durable blocker details after."
    };
  }

  if (mode === "accountability_review" || mode === "execution_focus") {
    return { actedOn: true, reason: "Accountability/execution modes should act on current working memory." };
  }

  if (mode === "decision" || mode === "strategy" || mode === "deep_work") {
    return matches(message, /\b(cosmic q|cosmicq|today|work|positioning|raise|fundraising|investor|product|users?|wedge|roadmap|commit)\b/u)
      ? { actedOn: true, reason: "The founder asked about active company/work context." }
      : { actedOn: false, reason: "Decision/strategy message did not clearly require current working memory." };
  }

  return { actedOn: false, reason: "Mode does not require acting on current working memory by default." };
}

function confidenceForMode(mode: ResponseMode, message: string): number {
  if (mode === "presence_check") {
    return 0.98;
  }

  if (mode === "casual_chat") {
    return 0.75;
  }

  if (message.split(/\s+/u).length <= 3) {
    return 0.6;
  }

  return 0.82;
}

function reasonForMode(mode: ResponseMode, _message: string): string {
  const reasons: Record<ResponseMode, string> = {
    presence_check: "Short greeting/presence check.",
    casual_chat: "Short conversational message without founder-work request.",
    identity_onboarding: "User provided identity, founder, or Cosmic Q context.",
    self_knowledge_query: "User asked what the mentor knows about them or Cosmic Q.",
    mentor_commitment: "User asked Sama Mentor to help or act as mentor.",
    simple_concept: "Simple conceptual question that does not require workspace context.",
    founder_advice: "General founder advice request.",
    founder_stuck: "Founder is stuck shipping or launching a first version.",
    decision: "Decision-shaped request.",
    strategy: "Strategy-shaped request.",
    execution_focus: "Execution/focus request.",
    accountability_review: "Accountability or progress-review request.",
    emotional_reset: "Emotional reset request.",
    source_grounded: "User explicitly asked for Sam/source-grounded material.",
    deep_work: "Detailed review/strategy work request.",
    proactive_checkin: "Proactive check-in mode."
  };

  return reasons[mode];
}

function extractHints(message: string): string[] {
  return message
    .split(/[^a-z0-9]+/u)
    .filter((word) => word.length > 2)
    .slice(0, 8);
}

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/gu, " ");
}

function matches(value: string, pattern: RegExp): boolean {
  return pattern.test(value);
}
