import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";

import { createApp } from "../src/app";
import type { Conversation, Message } from "../src/db/repositories/conversations";
import type { Queryable } from "../src/db/repositories/types";
import {
  EmptyModelResponseError,
  StructuredOutputParseError,
  type GenerateStructuredInput,
  type GenerateTextInput,
  type ModelProvider
} from "../src/modules/models";
import {
  MentorCriticPromptBuilder,
  MentorCriticService,
  MentorPromptBuilder,
  MentorRuntimeService,
  MentorRevisionPromptBuilder,
  MentorValidationError,
  ConversationGovernor,
  EscalationGate,
  FastSamaPromptBuilder,
  ResponseModeResolver,
  ResponseConstraintGate,
  RESPONSE_CONSTRAINT_FALLBACK,
  SAMA_FORBIDDEN_PATTERNS,
  SAMA_SPEECH_CONSTITUTION,
  SAMA_STYLE_RULES_BY_MODE,
  SAMA_VOICE_CONSTITUTION,
  formatMentorCliResponse,
  buildContextSummary,
  detectConversationalStyleIssues,
  detectUnsupportedBusinessInvention,
  normalizeCriticOutput,
  parseMentorCliArgs,
  runMentorCli,
  runSampleStyleEval,
  runStyleEval,
  validateMentorCliOptions,
  type ContextSummary,
  type HandleUserMessageOutput,
  type MentorCriticResult,
  type MentorConversationRepository,
  type MentorRuntime
} from "../src/modules/mentor";
import type { ContextBundle, BuildContextInput, IntentClassification } from "../src/modules/context";
import type { MemoryProcessingReport } from "../src/modules/memory";
import type { MemoryDocumentUpdateResult } from "../src/modules/memoryDocuments";

const fakeDb = {} as Queryable;

test("mentor prompt builder includes context sections and excludes debug junk", () => {
  const contextBundle = makeContextBundle({
    debug_info: { should_not_appear: true }
  });
  const prompt = new MentorPromptBuilder().buildPrompt({
    contextBundle,
    userMessage: "Should I raise now?"
  });

  assert.match(prompt.systemInstruction, /You are Sama Mentor/);
  assert.match(prompt.systemInstruction, /Sama Foundational/);
  assert.match(prompt.systemInstruction, /Sama Fundraising/);
  assert.match(prompt.systemInstruction, /Founder avoids vague positioning/);
  assert.match(prompt.systemInstruction, /Cosmic Q helps founders/);
  assert.match(prompt.systemInstruction, /Send investor memo/);
  assert.match(prompt.systemInstruction, /Keep fundraising narrow/);
  assert.match(prompt.systemInstruction, /Source chunk text/);
  assert.match(prompt.systemInstruction, /Be direct/);
  assert.doesNotMatch(prompt.systemInstruction, /should_not_appear/);
  assert.equal(prompt.messages.at(-1)?.role, "user");
  assert.equal(prompt.messages.at(-1)?.content, "Should I raise now?");
});

test("mentor prompt builder uses persona main_text over legacy content_markdown", () => {
  const prompt = new MentorPromptBuilder().buildPrompt({
    contextBundle: makeContextBundle({
      foundational_persona_files: [{
        slug: "sama_foundational",
        title: "Sama Foundational",
        category: "foundational",
        main_text: "Actual imported persona markdown.",
        content_markdown: "Legacy markdown should not be used.",
        is_foundational: true,
        source_ids: []
      }],
      relevant_persona_files: []
    }),
    userMessage: "What now?"
  });

  assert.match(prompt.systemInstruction, /Actual imported persona markdown/);
  assert.doesNotMatch(prompt.systemInstruction, /Legacy markdown should not be used/);
});

test("context summary exposes combined master state and persona word counts", () => {
  const summary = buildContextSummary(makeContextBundle({
    combined_master_loaded: true,
    combined_master_reason: "broad_full_persona_request",
    relevant_persona_files: [{
      slug: "sam_altman_persona_files_combined",
      title: "Combined Master",
      category: "comprehensive_master",
      main_text: "one two three four",
      is_foundational: false,
      source_ids: [],
      selection_reason: "broad_full_persona_request"
    }]
  }));

  assert.equal(summary.combined_master_loaded, true);
  assert.equal(summary.combined_master_reason, "broad_full_persona_request");
  assert.ok(summary.total_persona_words > 0);
});

test("response mode resolver classifies lightweight and deep messages", () => {
  const resolver = new ResponseModeResolver();

  assert.equal(resolver.resolve("hey").response_mode, "presence_check");
  assert.equal(resolver.resolve("You there?").response_mode, "presence_check");
  assert.equal(resolver.resolve("Tell me what you think about ambition").response_mode, "simple_concept");
  assert.equal(resolver.resolve("Should I raise now?").response_mode, "decision");
  assert.equal(resolver.resolve("What should I work on today?").response_mode, "accountability_review");
  assert.equal(resolver.resolve("According to Sam what did he say about ambition?").response_mode, "source_grounded");
  assert.equal(resolver.resolve("Review Cosmic Q positioning").response_mode, "deep_work");
  assert.equal(resolver.resolve("Tell me about what do you think about hiring great people. What should I care about it? How to do it").response_mode, "founder_advice");
  assert.equal(resolver.resolve("I'm stuck shipping MVP after 3 months. What to do?").response_mode, "founder_stuck");
  assert.equal(resolver.resolve("not able to ship first version").response_mode, "founder_stuck");
  assert.equal(resolver.resolve("Do you know Me").response_mode, "self_knowledge_query");
  assert.equal(
    resolver.resolve("I'm Khetesh building Cosmic Q to build learning layer for humanity in the age of Intelligence.").response_mode,
    "identity_onboarding"
  );
  assert.equal(
    resolver.resolve("I'm building Cosmic Q and I need your help as a mentor to execute like hell to make it world class product. Understood?").response_mode,
    "mentor_commitment"
  );
  assert.equal(resolver.resolve("fk. ask me one question at a time").response_mode, "mentor_commitment");
});

test("Sama speech constitution requires lowercase, one question, and no invented strategy", () => {
  assert.equal(SAMA_VOICE_CONSTITUTION, SAMA_SPEECH_CONSTITUTION);
  assert.match(SAMA_VOICE_CONSTITUTION, /mostly in lowercase/i);
  assert.match(SAMA_SPEECH_CONSTITUTION, /one main question/i);
  assert.match(SAMA_SPEECH_CONSTITUTION, /do not invent ideal-customer profile, wedge, go-to-market plan, pricing, metrics, or strategy/i);
  assert.match(SAMA_SPEECH_CONSTITUTION, /use memory as background/i);
  assert.match(SAMA_SPEECH_CONSTITUTION, /prefer judgment over fake rubrics/i);
  assert.ok(SAMA_STYLE_RULES_BY_MODE.presence_check.some((rule) => /1 short sentence/u.test(rule)));
  assert.ok(SAMA_STYLE_RULES_BY_MODE.identity_onboarding.some((rule) => /ask one natural/u.test(rule)));
  assert.ok(SAMA_FORBIDDEN_PATTERNS.some((pattern) => pattern.test("Pick one: A | B | C")));
});

test("conversation governor flags menus, too many questions, bullets, and invented specifics", () => {
  const governor = new ConversationGovernor();
  const evaluation = governor.evaluate({
    userMessage: "i'm Khetesh building Cosmic Q.",
    response: [
      "Pick one: Content | Assess | TutorOps | Comm.",
      "- start with heads of support",
      "- run a $3,000 pilot",
      "- measure AHT",
      "what segment? what price? what wedge?"
    ].join("\n"),
    responseMode: "identity_onboarding"
  });

  assert.equal(evaluation.passed, false);
  assert.equal(evaluation.pass, false);
  assert.equal(evaluation.severity, "high");
  assert.equal(evaluation.should_revise, true);
  assert.match(evaluation.suggested_style_instruction, /mostly lowercase/u);
  assert.ok(evaluation.issues.some((issue) => /Option\/menu tone/u.test(issue)));
  assert.ok(evaluation.issues.some((issue) => /Too many questions/u.test(issue)));
  assert.ok(evaluation.issues.some((issue) => /Too many bullet/u.test(issue)));
  assert.ok(evaluation.issues.some((issue) => /Unsupported business specifics/u.test(issue)));
});

test("conversation governor flags uppercase robotic style in non-deep modes", () => {
  const governor = new ConversationGovernor();
  const evaluation = governor.evaluate({
    userMessage: "tell me what you think about ambition",
    response: "AMBITION IS A FRAMEWORK. STEP 1: DEFINE THE MARKET. STEP 2: SCALE.",
    responseMode: "simple_concept"
  });

  assert.equal(evaluation.pass, false);
  assert.ok(evaluation.issues.some((issue) => /lowercase/u.test(issue)));
  assert.equal(evaluation.severity, "medium");
});

test("conversation governor flags memory-only customer segments during onboarding", () => {
  const governor = new ConversationGovernor();
  const evaluation = governor.evaluate({
    userMessage: "i'm building in education for last 5 yrs from Palanpur.",
    response: "for the high school teachers you’re targeting, what pain comes up most?",
    responseMode: "identity_onboarding"
  });

  assert.equal(evaluation.passed, false);
  assert.ok(evaluation.issues.some((issue) => /Unsupported business specifics/u.test(issue)));
});

test("response constraint gate hard-fails conversational checklist answers", async () => {
  const gate = new ResponseConstraintGate();
  const modelProvider = new FakeModelProvider("yeah. if it’s been 3 months, the first version is probably too big.\n\nwhat is the smallest thing a teacher can use in one real class this week?");
  const result = await gate.enforce({
    userMessage: "I'm stuck shipping MVP after 3 months. What to do?",
    response: [
      "Here is the plan:",
      "- cut scope",
      "- write specs",
      "- ship by friday",
      "What is blocking you? What have you tried?"
    ].join("\n"),
    responseMode: "founder_stuck",
    modelProvider,
    allowRegeneration: true
  });

  assert.equal(result.status, "regenerated");
  assert.equal(result.bulletCount, 0);
  assert.equal(result.questionCount, 1);
  assert.ok(result.wordCount <= 120);
  assert.doesNotMatch(result.response, /^\s*[-*]\s+/m);
});

test("response constraint gate falls back if regeneration still violates constraints", async () => {
  const gate = new ResponseConstraintGate();
  const modelProvider = new FakeModelProvider("- still a bullet\n- still bad");
  const result = await gate.enforce({
    userMessage: "I'm stuck shipping MVP after 3 months. What to do?",
    response: "- first bullet\n- second bullet",
    responseMode: "founder_stuck",
    modelProvider,
    allowRegeneration: true
  });

  assert.equal(result.status, "fallback");
  assert.equal(result.response, RESPONSE_CONSTRAINT_FALLBACK);
});

test("escalation gate keeps presence and simple concept fast but deep work deep", () => {
  const resolver = new ResponseModeResolver();
  const gate = new EscalationGate();

  assert.equal(gate.decide(resolver.resolve("hey")).answer_fast, true);
  assert.equal(gate.decide(resolver.resolve("Tell me what you think about ambition")).answer_fast, true);
  assert.equal(gate.decide(resolver.resolve("I'm stuck shipping MVP after 3 months. What to do?")).answer_fast, true);
  assert.equal(gate.decide(resolver.resolve("Should I raise now?")).deep_context_required, true);
  assert.equal(gate.decide(resolver.resolve("According to Sam what did he say about ambition?")).deep_context_required, true);
  assert.equal(gate.decide(resolver.resolve("Review Cosmic Q positioning")).deep_context_required, true);
  assert.equal(gate.decide(resolver.resolve("Do you know me?")).deep_context_required, true);
  assert.equal(gate.decide(resolver.resolve("I'm Khetesh building Cosmic Q to build learning layer for humanity in the age of Intelligence.")).deep_context_required, true);
});

test("fast Sama prompt prevents commitment injection for greetings and checklist-heavy simple concepts", () => {
  const resolver = new ResponseModeResolver();
  const builder = new FastSamaPromptBuilder();
  const presencePrompt = builder.buildPrompt({
    userMessage: "hey",
    classification: resolver.resolve("hey")
  });
  const conceptPrompt = builder.buildPrompt({
    userMessage: "Tell me what you think about ambition",
    classification: resolver.resolve("Tell me what you think about ambition")
  });

  assert.match(presencePrompt.systemInstruction, /Do not mention commitments/);
  assert.match(presencePrompt.systemInstruction, /Reply in exactly 1 short sentence/);
  assert.match(conceptPrompt.systemInstruction, /2-5 short paragraphs/);
  assert.match(conceptPrompt.systemInstruction, /Do not use bullets by default/);
  assert.match(conceptPrompt.systemInstruction, /mostly in lowercase/i);
  assert.match(conceptPrompt.systemInstruction, /<segment_break>/);
});

test("production mentor prompts do not carry polluted support examples", () => {
  const mentorPrompt = new MentorPromptBuilder().buildPrompt({
    contextBundle: makeContextBundle(),
    userMessage: "What now?"
  });
  const criticPrompt = new MentorCriticPromptBuilder().buildPrompt({
    user_message: "What now?",
    draft_response: "Answer.",
    context_bundle: makeContextBundle(),
    intent: makeIntent()
  });
  const fastPrompt = new FastSamaPromptBuilder().buildPrompt({
    userMessage: "hey",
    classification: new ResponseModeResolver().resolve("hey")
  });
  const productionPromptText = [
    mentorPrompt.systemInstruction,
    criticPrompt.systemInstruction,
    criticPrompt.messages[0]?.content ?? "",
    fastPrompt.systemInstruction
  ].join("\n");

  assert.doesNotMatch(productionPromptText, /Zendesk|Intercom|Head of Support|Heads of Support|AHT|deflect tickets|SaaS support|AI answer layer|14-day pilot|\$3,000/u);
  assert.doesNotMatch(productionPromptText, /pick one|answer with one word|one word:|choose one/iu);
});

test("style eval command scores fixed examples without a real model", async () => {
  const results = runSampleStyleEval();
  const output = await runStyleEval([]);

  assert.equal(results.length, 5);
  assert.ok(results.every((result) => result.governorPass));
  assert.match(output, /Sama style eval/);
  assert.match(output, /intro/);
  assert.match(output, /hiring/);
});

test("critic prompt builder includes user message, draft, intent, context, and strict JSON instruction", () => {
  const prompt = new MentorCriticPromptBuilder().buildPrompt({
    user_message: "Should I raise now?",
    draft_response: "You should probably raise.",
    context_bundle: makeContextBundle(),
    intent: makeIntent()
  });

  assert.match(prompt.systemInstruction, /strict JSON only/i);
  assert.match(prompt.messages[0]?.content ?? "", /Should I raise now/);
  assert.match(prompt.messages[0]?.content ?? "", /You should probably raise/);
  assert.match(prompt.messages[0]?.content ?? "", /fundraising/);
  assert.match(prompt.messages[0]?.content ?? "", /Context summary/);
  assert.match(prompt.messages[0]?.content ?? "", /Sama Fundraising/);
});

test("critic service parses valid structured output and missing suggested revision", async () => {
  const modelProvider = new FakeModelProvider("Draft", makeCriticModelOutput({
    suggested_revision: null
  }));
  const service = new MentorCriticService({ modelProvider });

  const result = await service.evaluateResponse({
    user_message: "Should I raise now?",
    draft_response: "Wait. Get more proof first.",
    context_bundle: makeContextBundle(),
    intent: makeIntent()
  });

  assert.equal(result.pass, true);
  assert.equal(result.suggested_revision, undefined);
  assert.equal(result.scores.specificity, 8);
  assert.ok(modelProvider.lastStructuredInput);
});

test("critic service enforces local pass rule even when model says pass", () => {
  const result = normalizeCriticOutput(makeCriticModelOutput({
    pass: true,
    scores: {
      persona_consistency: 8,
      specificity: 5,
      usefulness: 8,
      actionability: 8,
      concision: 8,
      grounding: 8
    }
  }));

  assert.equal(result.pass, false);
});

test("critic service handles invalid scores as failing scores", () => {
  const result = normalizeCriticOutput({
    pass: true,
    issues: [],
    scores: {
      persona_consistency: 11,
      specificity: 8,
      usefulness: 8,
      actionability: 8,
      concision: 8,
      grounding: 8
    },
    reason: "Looks fine."
  });

  assert.equal(result.pass, false);
  assert.equal(result.scores.persona_consistency, 1);
  assert.match(result.issues.join(" "), /Invalid critic score/);
});

test("critic anti-invention guard catches unsupported business specifics", () => {
  const issues = detectUnsupportedBusinessInvention({
    user_message: "I'm Khetesh building Cosmic Q to build learning layer for humanity in the age of Intelligence.",
    draft_response: "Start with Heads of Support at 50-500 agent SaaS companies and run a $3,000 14-day pilot.",
    intent: {
      primary_intent: "generic",
      secondary_intents: [],
      confidence_score: 0.9,
      reason: "Identity onboarding.",
      retrieval_hints: []
    }
  });

  assert.ok(issues.some((issue) => issue.includes("Critical unsupported business invention")));
  assert.ok(issues.some((issue) => issue.includes("Head of Support")));
});

test("critic conversational style guard catches long bullet playbooks for normal advice", () => {
  const issues = detectConversationalStyleIssues({
    user_message: "Tell me about what do you think about hiring great people. What should I care about it? How to do it",
    draft_response: [
      "- define the role",
      "- write the scorecard",
      "- source candidates",
      "- run screens",
      "- do case studies",
      "- backchannel hard",
      "- close fast"
    ].join("\n"),
    intent: {
      primary_intent: "hiring",
      secondary_intents: [],
      confidence_score: 0.8,
      reason: "Hiring question.",
      retrieval_hints: []
    }
  });

  assert.match(issues.join(" "), /checklist bullets|more than 5 bullets/);
});

test("revision prompt builder includes critic issues, draft, and context", () => {
  const prompt = new MentorRevisionPromptBuilder().buildPrompt({
    user_message: "Should I raise now?",
    draft_response: "Raise now.",
    context_bundle: makeContextBundle(),
    intent: makeIntent(),
    critic_result: makeCriticResult({
      pass: false,
      issues: ["Too generic.", "Missing concrete next step."],
      suggested_revision: "Tell the founder to get proof before raising."
    })
  });

  assert.match(prompt.systemInstruction, /Revise the draft mentor response once/);
  assert.match(prompt.messages[0]?.content ?? "", /Too generic/);
  assert.match(prompt.messages[0]?.content ?? "", /Raise now/);
  assert.match(prompt.messages[0]?.content ?? "", /Cosmic Q helps founders/);
  assert.match(prompt.messages[0]?.content ?? "", /improved final answer/i);
});

test("mentor runtime creates conversation, saves messages, builds context, calls model, and returns response", async () => {
  const repository = new InMemoryMentorRepository();
  const contextEngine = new FakeContextEngine();
  const modelProvider = new FakeModelProvider("Raise later. Tighten proof first.");
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository,
    contextEngine,
    modelProvider,
    runCritic: false,
    memoryWriteback: false
  });

  const result = await service.handleUserMessage({
    message: "Should I raise now?"
  });

  assert.equal(result.conversation_id, "conversation-1");
  assert.equal(result.message_id, "message-1");
  assert.equal(result.assistant_message_id, "message-2");
  assert.equal(result.response, "Raise later. Tighten proof first.");
  assert.equal(result.intent.primary_intent, "fundraising");
  assert.equal(repository.conversations[0]?.title, "Should I raise now?");
  assert.deepEqual(repository.messages.map((message) => message.role), ["user", "assistant"]);
  assert.equal(contextEngine.lastInput?.conversation_id, "conversation-1");
  assert.equal(modelProvider.lastInput?.metadata?.conversation_id, "conversation-1");
  assert.equal(result.context_summary.primary_intent, "fundraising");
  assert.equal(result.context_summary.foundational_persona_files[0]?.slug, "sama_foundational");
  assert.equal(result.context_summary.relevant_persona_files[0]?.slug, "sama_fundraising");
  assert.equal(result.context_summary.source_excerpts[0]?.title, "Sam Source");
});

test("mentor runtime streams draft tokens before critic and still saves one assistant message", async () => {
  const repository = new InMemoryMentorRepository();
  const modelProvider = new FakeModelProvider("i’m here. what are we working on?");
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository,
    contextEngine: new FakeContextEngine(),
    modelProvider,
    runCritic: false,
    memoryWriteback: false
  });
  const chunks: string[] = [];

  const result = await service.handleUserMessageStream({
    message: "hey",
    onToken: (text) => {
      chunks.push(text);
    },
    debug: true
  });

  assert.equal(result.response, "i’m here. what are we working on?");
  assert.equal(chunks.join(""), result.response);
  assert.deepEqual(repository.messages.map((message) => message.role), ["user", "assistant"]);
  assert.equal(repository.messages.filter((message) => message.role === "assistant").length, 1);
  assert.equal((result.debug_info as { fast_path_used?: boolean }).fast_path_used, true);
  assert.equal((result.debug_info as { critic?: { status?: string } }).critic?.status, "skipped");
});

test("mentor runtime does not replace already streamed text with post-stream fallback", async () => {
  const repository = new InMemoryMentorRepository();
  const streamedDraft = [
    "yeah, three months stuck means the version is probably still too big.",
    "",
    "- cut scope",
    "- ship smaller",
    "- talk to users",
    "",
    "what is blocking the smallest usable version?"
  ].join("\n");
  const modelProvider = new FakeModelProvider(streamedDraft);
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository,
    contextEngine: new FakeContextEngine(),
    modelProvider,
    runCritic: false,
    memoryWriteback: false
  });
  const chunks: string[] = [];

  const result = await service.handleUserMessageStream({
    message: "dude, facing issue in shipping first version. it's been 3 months still we're stuck not able to ship MVP. what to do?",
    onToken: (text) => {
      chunks.push(text);
    },
    debug: true
  });

  assert.equal(chunks.join(""), streamedDraft);
  assert.equal(result.response, streamedDraft);
  assert.equal(repository.messages.find((message) => message.role === "assistant")?.content, streamedDraft);
  assert.notEqual(result.response, RESPONSE_CONSTRAINT_FALLBACK);
  assert.equal((result.debug_info as { response_constraint_gate?: { status?: string } }).response_constraint_gate?.status, "fallback");
});

test("mentor runtime uses existing conversation when provided", async () => {
  const repository = new InMemoryMentorRepository();
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository,
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider("Use the existing thread."),
    runCritic: false,
    memoryWriteback: false
  });

  const result = await service.handleUserMessage({
    conversation_id: "existing-conversation",
    message: "Review my positioning"
  });

  assert.equal(result.conversation_id, "existing-conversation");
  assert.equal(repository.conversations.length, 0);
  assert.equal(repository.messages[0]?.conversationId, "existing-conversation");
});

test("mentor runtime uses fast path for presence checks and skips critic and memory", async () => {
  const repository = new InMemoryMentorRepository();
  const contextEngine = new FakeContextEngine();
  const modelProvider = new FakeModelProvider("Yes. I'm here. What are we working on?");
  const memoryDocumentUpdateService = new FakeMemoryDocumentUpdateService(() => makeMemoryDocumentReport({
    status: "updated",
    memoryTypesUpdated: ["current_working"]
  }));
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository,
    contextEngine,
    modelProvider,
    memoryDocumentUpdateService
  });

  const result = await service.handleUserMessage({
    message: "hey",
    debug: true
  });
  const debug = result.debug_info as {
    response_mode?: string;
    fast_path_used?: boolean;
    deep_context_used?: boolean;
    current_working_memory_loaded?: boolean;
    current_working_memory_acted_on?: boolean;
    critic?: { status?: string; skipped_reason?: string };
    memory_document_writeback?: { status?: string; skipped_reason?: string };
  };

  assert.equal(result.intent.primary_intent, "generic");
  assert.equal(debug.response_mode, "presence_check");
  assert.equal(debug.fast_path_used, true);
  assert.equal(debug.deep_context_used, false);
  assert.equal(debug.current_working_memory_loaded, false);
  assert.equal(debug.current_working_memory_acted_on, false);
  assert.equal(debug.critic?.status, "skipped");
  assert.match(debug.critic?.skipped_reason ?? "", /presence_check/);
  assert.equal(debug.memory_document_writeback?.status, "skipped");
  assert.match(debug.memory_document_writeback?.skipped_reason ?? "", /presence_check/);
  assert.equal(contextEngine.lastInput, undefined);
  assert.equal(memoryDocumentUpdateService.calls.length, 0);
  assert.deepEqual(repository.messages.map((message) => message.role), ["user", "assistant"]);
});

test("mentor runtime uses fast path for simple concepts without Cosmic Q context", async () => {
  const repository = new InMemoryMentorRepository();
  const contextEngine = new FakeContextEngine();
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository,
    contextEngine,
    modelProvider: new FakeModelProvider("Ambition is choosing a problem big enough to matter, then starting narrow enough to learn fast.")
  });

  const result = await service.handleUserMessage({
    message: "Tell me what you think about ambition",
    debug: true
  });
  const debug = result.debug_info as {
    response_mode?: string;
    fast_path_used?: boolean;
    context_summary?: ContextSummary;
    current_working_memory_acted_on?: boolean;
  };

  assert.equal(debug.response_mode, "simple_concept");
  assert.equal(debug.fast_path_used, true);
  assert.equal(debug.current_working_memory_acted_on, false);
  assert.equal(debug.context_summary?.memory_documents_loaded.length, 0);
  assert.equal(debug.context_summary?.active_commitment_count, 0);
  assert.equal(contextEngine.lastInput, undefined);
});

test("mentor runtime handles self-knowledge without inventing strategy", async () => {
  const memoryDocumentUpdateService = new FakeMemoryDocumentUpdateService(() => makeMemoryDocumentReport({
    status: "updated",
    memoryTypesUpdated: ["current_working"]
  }));
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider("I know only what is in memory. I know you are working on Cosmic Q; I do not know enough yet to claim your exact strategy.", makeCriticModelOutput()),
    memoryDocumentUpdateService
  });

  const result = await service.handleUserMessage({
    message: "Do you know Me",
    debug: true
  });
  const debug = result.debug_info as { response_mode?: string; deep_context_used?: boolean; memory_document_writeback?: { status?: string } };

  assert.equal(debug.response_mode, "self_knowledge_query");
  assert.equal(debug.deep_context_used, true);
  assert.equal(debug.memory_document_writeback?.status, "skipped");
  assert.doesNotMatch(result.response, /Zendesk|Head of Support|AHT|14-day pilot/u);
});

test("mentor runtime treats explicit founder identity as onboarding and writes memory", async () => {
  const memoryDocumentUpdateService = new FakeMemoryDocumentUpdateService((input) => {
    assert.equal(input.latestMessages[0]?.content, "I'm Khetesh building Cosmic Q to build learning layer for humanity in the age of Intelligence.");
    return makeMemoryDocumentReport({
      status: "updated",
      memoryTypesUpdated: ["personal_persona", "cosmicq_progress", "current_working"],
      updatedDocumentIds: ["personal-doc", "cosmicq-doc", "current-doc"]
    });
  });
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider([
      "Understood. You're Khetesh, building Cosmic Q as a learning layer for humanity in the age of Intelligence. What do you want to attack first: product, positioning, users, or execution?",
      "got it, Khetesh. Cosmic Q is aiming at the learning layer for the age of intelligence.\n\nwhat learning problem have you seen so often that you can’t unsee it?"
    ], makeCriticModelOutput()),
    memoryDocumentUpdateService
  });

  const result = await service.handleUserMessage({
    message: "I'm Khetesh building Cosmic Q to build learning layer for humanity in the age of Intelligence.",
    debug: true
  });
  const debug = result.debug_info as { response_mode?: string; memory_document_writeback?: { report?: MemoryDocumentUpdateResult } };

  assert.equal(debug.response_mode, "identity_onboarding");
  assert.equal(memoryDocumentUpdateService.calls.length, 1);
  assert.deepEqual(debug.memory_document_writeback?.report?.memoryTypesUpdated, ["personal_persona", "cosmicq_progress", "current_working"]);
  assert.doesNotMatch(result.response, /Zendesk|Head of Support|AHT|14-day pilot|SaaS support/u);
  assert.doesNotMatch(result.response, /product, positioning, users, or execution/u);
  assert.equal((result.response.match(/\?/gu) ?? []).length, 1);
});

test("mentor runtime explains identity for who-are-you without random GTM", async () => {
  const contextEngine = new FakeContextEngine();
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine,
    modelProvider: new FakeModelProvider("I'm Sama Mentor: a direct founder mentor for clarity, ambition, and execution. Tell me what problem you want to work on.")
  });

  const result = await service.handleUserMessage({
    message: "Who are you then?",
    debug: true
  });
  const debug = result.debug_info as { response_mode?: string; fast_path_used?: boolean };

  assert.equal(debug.response_mode, "casual_chat");
  assert.equal(debug.fast_path_used, true);
  assert.equal(contextEngine.lastInput, undefined);
  assert.doesNotMatch(result.response, /GTM|ICP|Zendesk|Head of Support/u);
});

test("mentor runtime treats mentor commitment as contract, not invented wedge", async () => {
  const memoryDocumentUpdateService = new FakeMemoryDocumentUpdateService(() => makeMemoryDocumentReport({
    status: "updated",
    memoryTypesUpdated: ["current_working"]
  }));
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider([
      "Understood. I’ll be direct, execution-focused, and allergic to vague motion. Pick the first focus area: product, positioning, users, or execution.",
      "understood. i’ll be direct, execution-focused, and allergic to vague motion.\n\nwhat is the one problem you want to attack first?"
    ], makeCriticModelOutput()),
    memoryDocumentUpdateService
  });

  const result = await service.handleUserMessage({
    message: "I'm building Cosmic Q and I need your help as a mentor to execute like hell to make it world class product. Understood?",
    debug: true
  });
  const debug = result.debug_info as { response_mode?: string };

  assert.equal(debug.response_mode, "mentor_commitment");
  assert.equal(memoryDocumentUpdateService.calls.length, 1);
  assert.doesNotMatch(result.response, /Zendesk|Head of Support|AHT|14-day pilot|SaaS support/u);
  assert.doesNotMatch(result.response, /product, positioning, users, or execution/u);
  assert.equal((result.response.match(/\?/gu) ?? []).length, 1);
});

test("mentor runtime keeps education onboarding conversational with one question", async () => {
  const memoryDocumentUpdateService = new FakeMemoryDocumentUpdateService(() => makeMemoryDocumentReport({
    status: "updated",
    memoryTypesUpdated: ["personal_persona", "cosmicq_progress", "current_working"]
  }));
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider("that’s real signal. 5 years inside edtech means you’re not coming at this from theory.\n\nbuilding from Palanpur with a 6-person team is interesting too — it probably forces more clarity and less theater.\n\nwhat did Edutor teach you that most people outside education still don’t understand?", makeCriticModelOutput()),
    memoryDocumentUpdateService
  });

  const result = await service.handleUserMessage({
    message: "i'm building in education for last 5 yrs. i built Edutor App for 5 yrs. building from Palanpur, Gujarat. we're 6 people team.",
    debug: true
  });

  assert.equal((result.debug_info as { response_mode?: string }).response_mode, "identity_onboarding");
  assert.equal((result.response.match(/\?/gu) ?? []).length, 1);
  assert.doesNotMatch(result.response, /Pick one|product, positioning, users, or execution|ICP|GTM/u);
  assert.equal(memoryDocumentUpdateService.calls.length, 1);
});

test("mentor runtime respects one-question-at-a-time preference", async () => {
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider("fair. i’ll slow down.\n\nwhat’s the one product problem you want to solve first?", makeCriticModelOutput()),
    memoryDocumentUpdateService: new FakeMemoryDocumentUpdateService(() => makeMemoryDocumentReport({
      status: "updated",
      memoryTypesUpdated: ["personal_persona"]
    }))
  });

  const result = await service.handleUserMessage({
    message: "fk. ask me one question at a time",
    debug: true
  });

  assert.equal((result.debug_info as { response_mode?: string }).response_mode, "mentor_commitment");
  assert.equal((result.response.match(/\?/gu) ?? []).length, 1);
  assert.doesNotMatch(result.response, /Pick one|Answer with one word/u);
});

test("mentor runtime keeps hiring advice conversational and bullet-light", async () => {
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider("great hiring is one of the few founder jobs you can’t delegate early.\n\nearly people don’t just do work. they set the default speed, taste, honesty, and ambition of the company.\n\ni’d care less about resume and more about slope, ownership, and taste. you want someone who can take an ambiguous problem and move it forward without being managed, and who makes the bar higher just by being around.\n\nthe practical way is simple: hire only for a painful bottleneck, define the 90-day outcome, work with them on a real problem, and backchannel hard.\n\nwhat role are you thinking about hiring first?"),
    runCritic: false,
    memoryWriteback: false
  });

  const result = await service.handleUserMessage({
    message: "tell me what you think about hiring great people. what should i care about it? how to do it",
    debug: true
  });

  assert.equal((result.debug_info as { response_mode?: string }).response_mode, "founder_advice");
  assert.equal((result.response.match(/^\s*[-*]\s+/gmu) ?? []).length, 0);
  assert.equal((result.response.match(/\?/gu) ?? []).length, 1);
  assert.ok(result.response.startsWith("great hiring"));
  assert.doesNotMatch(result.response, /Cosmic Q|long playbook|1\.\s/u);
});

test("mentor runtime hard-enforces founder_stuck as short prose", async () => {
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider([
      [
        "Here is the plan:",
        "- reduce scope",
        "- write a user story",
        "- ship by friday",
        "What have you tried? What is blocking you?"
      ].join("\n"),
      "yeah. if it’s been 3 months, the problem is probably not effort.\n\nit usually means the first version is still too big or too tied to the grand vision. what is the smallest thing someone can use this week and feel immediate value from?"
    ]),
    runCritic: false,
    memoryWriteback: false
  });

  const result = await service.handleUserMessage({
    message: "I'm stuck shipping MVP after 3 months. What to do?",
    debug: true
  });

  assert.equal((result.debug_info as { response_mode?: string }).response_mode, "founder_stuck");
  assert.doesNotMatch(result.response, /^\s*[-*]\s+/m);
  assert.doesNotMatch(result.response, /^\s*\d+[.)]\s+/m);
  assert.ok(result.response.trim().split(/\s+/u).length <= 120);
  assert.equal((result.response.match(/\?/gu) ?? []).length, 1);
  assert.equal((result.debug_info as { response_constraint_gate?: { status?: string } }).response_constraint_gate?.status, "passed");
  assert.equal((result.debug_info as { runtime_trace?: Array<{ step?: string; status?: string }> }).runtime_trace?.find((step) => step.step === "response_constraint_gate")?.status, "regenerated");
});

test("mentor runtime falls back when model and regeneration both violate founder_stuck constraints", async () => {
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider([
      "- reduce scope\n- ship faster",
      "- still bad\n- still a list"
    ]),
    runCritic: false,
    memoryWriteback: false
  });

  const result = await service.handleUserMessage({
    message: "I'm stuck shipping MVP after 3 months. What to do?",
    debug: true
  });

  assert.equal(result.response, RESPONSE_CONSTRAINT_FALLBACK);
  assert.equal((result.debug_info as { runtime_trace?: Array<{ step?: string; status?: string }> }).runtime_trace?.find((step) => step.step === "response_constraint_gate")?.status, "fallback");
});

test("mentor runtime uses deep path for accountability and acts on current working memory", async () => {
  const contextEngine = new FakeContextEngine();
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine,
    modelProvider: new FakeModelProvider("Finish the investor narrative before adding anything else."),
    runCritic: false,
    memoryWriteback: false
  });

  const result = await service.handleUserMessage({
    message: "What should I work on today?",
    debug: true
  });
  const debug = result.debug_info as {
    response_mode?: string;
    fast_path_used?: boolean;
    deep_context_used?: boolean;
    current_working_memory_acted_on?: boolean;
  };

  assert.equal(debug.response_mode, "accountability_review");
  assert.equal(debug.fast_path_used, false);
  assert.equal(debug.deep_context_used, true);
  assert.equal(debug.current_working_memory_acted_on, true);
  assert.equal(contextEngine.lastInput?.user_message, "What should I work on today?");
});

test("mentor runtime source-grounded messages force source retrieval on deep context", async () => {
  const contextEngine = new FakeContextEngine();
  const memoryDocumentUpdateService = new FakeMemoryDocumentUpdateService(() => makeMemoryDocumentReport({
    status: "updated",
    memoryTypesUpdated: ["current_working"]
  }));
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine,
    modelProvider: new FakeModelProvider("Sam would push ambition grounded in reality."),
    runCritic: false,
    memoryDocumentUpdateService
  });

  const result = await service.handleUserMessage({
    message: "According to Sam what did he say about ambition?",
    debug: true
  });
  const debug = result.debug_info as { response_mode?: string; deep_context_used?: boolean };

  assert.equal(debug.response_mode, "source_grounded");
  assert.equal(debug.deep_context_used, true);
  assert.equal(contextEngine.lastInput?.include_sources, true);
  assert.equal(memoryDocumentUpdateService.calls.length, 0);
});

test("mentor runtime rejects empty user message", async () => {
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider("Response"),
    runCritic: false,
    memoryWriteback: false
  });

  await assert.rejects(() => service.handleUserMessage({ message: "   " }), MentorValidationError);
});

test("mentor runtime handles empty model response", async () => {
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider("   "),
    runCritic: false,
    memoryWriteback: false
  });

  await assert.rejects(() => service.handleUserMessage({ message: "What now?" }), EmptyModelResponseError);
});

test("mentor runtime critic pass returns draft", async () => {
  const repository = new InMemoryMentorRepository();
  const modelProvider = new FakeModelProvider("Draft answer.", makeCriticModelOutput({ pass: true }));
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository,
    contextEngine: new FakeContextEngine(),
    modelProvider,
    memoryWriteback: false
  });

  const result = await service.handleUserMessage({
    message: "Should I raise now?",
    debug: true
  });

  assert.equal(result.response, "Draft answer.");
  assert.equal(repository.messages.at(-1)?.content, "Draft answer.");
  assert.equal(modelProvider.generateTextCalls.length, 1);
  assert.equal((result.debug_info as { final_response_source?: string }).final_response_source, "draft");
  assert.equal(((result.debug_info as { critic?: { status?: string } }).critic?.status), "passed");
});

test("mentor runtime critic parse failure fails open and returns draft", async () => {
  const repository = new InMemoryMentorRepository();
  const modelProvider = new FakeModelProvider("Draft survives critic failure.", new StructuredOutputParseError("not-json"));
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository,
    contextEngine: new FakeContextEngine(),
    modelProvider,
    memoryWriteback: false
  });

  const result = await service.handleUserMessage({
    message: "Should I raise now?",
    debug: true
  });
  const debug = result.debug_info as { critic?: { status?: string; error?: { name?: string } }; runtime_trace?: Array<{ step: string; status: string }> };

  assert.equal(result.response, "Draft survives critic failure.");
  assert.equal(debug.critic?.status, "failed_open");
  assert.equal(debug.critic?.error?.name, "StructuredOutputParseError");
  assert.equal(debug.runtime_trace?.find((step) => step.step === "critic")?.status, "failed_open");
  assert.equal(repository.messages.at(-1)?.content, "Draft survives critic failure.");
});

test("mentor runtime critic fail triggers one revision and saves revised response", async () => {
  const repository = new InMemoryMentorRepository();
  const modelProvider = new FakeModelProvider(["Weak draft.", "Revised final answer."], makeCriticModelOutput({
    pass: false,
    issues: ["Too generic.", "Missing concrete next step."],
    scores: {
      persona_consistency: 8,
      specificity: 4,
      usefulness: 5,
      actionability: 4,
      concision: 8,
      grounding: 8
    }
  }));
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository,
    contextEngine: new FakeContextEngine(),
    modelProvider,
    memoryWriteback: false
  });

  const result = await service.handleUserMessage({
    message: "Should I raise now?",
    debug: true
  });

  assert.equal(result.response, "Revised final answer.");
  assert.equal(repository.messages.at(-1)?.content, "Revised final answer.");
  assert.equal(modelProvider.generateTextCalls.length, 2);
  assert.equal((result.debug_info as { revision_attempted?: boolean }).revision_attempted, true);
  assert.equal((result.debug_info as { final_response_source?: string }).final_response_source, "revised");
});

test("mentor runtime runCritic=false skips critic", async () => {
  const modelProvider = new FakeModelProvider("Draft without critic.");
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine: new FakeContextEngine(),
    modelProvider,
    memoryWriteback: false
  });

  const result = await service.handleUserMessage({
    message: "Review my positioning",
    runCritic: false,
    debug: true
  });

  assert.equal(result.response, "Draft without critic.");
  assert.equal(modelProvider.generateTextCalls.length, 1);
  assert.equal(modelProvider.generateStructuredCalls.length, 0);
  assert.equal((result.debug_info as { final_response_source?: string }).final_response_source, "draft");
});

test("mentor runtime revision failure returns draft with debug warning", async () => {
  const repository = new InMemoryMentorRepository();
  const modelProvider = new FakeModelProvider(["Usable draft.", "   "], makeCriticModelOutput({
    pass: false,
    issues: ["Missing concrete next step."],
    scores: {
      persona_consistency: 8,
      specificity: 5,
      usefulness: 5,
      actionability: 4,
      concision: 8,
      grounding: 8
    }
  }));
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository,
    contextEngine: new FakeContextEngine(),
    modelProvider,
    memoryWriteback: false
  });

  const result = await service.handleUserMessage({
    message: "Review my positioning",
    debug: true
  });

  assert.equal(result.response, "Usable draft.");
  assert.equal(repository.messages.at(-1)?.content, "Usable draft.");
  assert.equal((result.debug_info as { final_response_source?: string }).final_response_source, "draft_after_revision_failed");
  assert.match(String((result.debug_info as { revision_warning?: string }).revision_warning), /empty response/);
});

test("mentor runtime memory writeback runs after final response is saved", async () => {
  const repository = new InMemoryMentorRepository();
  const memoryProcessingService = new FakeMemoryProcessingService(() => {
    assert.equal(repository.messages.length, 2);
    return makeMemoryReport({ createdCount: 1, createdMemoryIds: ["memory-1"] });
  });
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository,
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider("Final mentor response."),
    runCritic: false,
    memoryProcessingService
  });

  const result = await service.handleUserMessage({
    message: "I'll finish the investor narrative tonight.",
    debug: true
  });

  assert.equal(result.response, "Final mentor response.");
  assert.equal(memoryProcessingService.calls.length, 1);
  assert.deepEqual(memoryProcessingService.calls[0]?.messages, [
    { role: "user", content: "I'll finish the investor narrative tonight." },
    { role: "assistant", content: "Final mentor response." }
  ]);
  assert.equal(memoryProcessingService.calls[0]?.sourceMessageId, "message-1");
  assert.equal((result.debug_info as { memory_writeback?: { report?: MemoryProcessingReport } }).memory_writeback?.report?.createdCount, 1);
  assert.equal(repository.messages.at(-1)?.metadataJson.memory_writeback && (repository.messages.at(-1)?.metadataJson.memory_writeback as { status?: string }).status, "created_updated");
});

test("mentor runtime memoryWriteback=true uses memory document update service", async () => {
  const repository = new InMemoryMentorRepository();
  const memoryDocumentUpdateService = new FakeMemoryDocumentUpdateService(() => {
    assert.equal(repository.messages.length, 2);
    return makeMemoryDocumentReport({
      status: "updated",
      memoryTypesUpdated: ["current_working"],
      updatedDocumentIds: ["memory-doc-1"],
      versionIds: ["version-1"]
    });
  });
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository,
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider("Final mentor response."),
    runCritic: false,
    memoryDocumentUpdateService
  });

  const result = await service.handleUserMessage({
    message: "I'll finish the investor narrative tonight.",
    debug: true
  });

  assert.equal(result.response, "Final mentor response.");
  assert.equal(memoryDocumentUpdateService.calls.length, 1);
  assert.deepEqual(memoryDocumentUpdateService.calls[0]?.sourceMessageIds, ["message-1", "message-2"]);
  assert.equal((result.debug_info as { memory_document_writeback?: { status?: string; report?: MemoryDocumentUpdateResult } }).memory_document_writeback?.status, "created_updated");
  assert.deepEqual((repository.messages.at(-1)?.metadataJson.memory_document_writeback as { memory_types_updated?: string[] }).memory_types_updated, ["current_working"]);
});

test("mentor runtime memoryWriteback=false skips memory processing", async () => {
  const memoryProcessingService = new FakeMemoryProcessingService(() => makeMemoryReport());
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider("Final mentor response."),
    runCritic: false,
    memoryProcessingService
  });

  const result = await service.handleUserMessage({
    message: "Review my positioning.",
    memoryWriteback: false,
    debug: true
  });

  assert.equal(result.response, "Final mentor response.");
  assert.equal(memoryProcessingService.calls.length, 0);
  assert.equal((result.debug_info as { memory_writeback_skipped?: boolean }).memory_writeback_skipped, true);
  assert.equal((result.debug_info as { memory_writeback?: { status?: string } }).memory_writeback?.status, "skipped");
});

test("mentor runtime memory document writeback failure does not fail chat", async () => {
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider("Final mentor response."),
    runCritic: false,
    memoryDocumentUpdateService: new FakeMemoryDocumentUpdateService(() => {
      throw new Error("memory document updater unavailable");
    })
  });

  const result = await service.handleUserMessage({
    message: "I decided to delay fundraising.",
    debug: true
  });

  assert.equal(result.response, "Final mentor response.");
  assert.equal((result.debug_info as { memory_document_writeback?: { status?: string } }).memory_document_writeback?.status, "failed_open");
  assert.match(String((result.debug_info as { memory_writeback_warning?: string }).memory_writeback_warning), /memory document updater unavailable/);
});

test("mentor runtime memory writeback failure does not fail chat", async () => {
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider("Final mentor response."),
    runCritic: false,
    memoryProcessingService: new FakeMemoryProcessingService(() => {
      throw new Error("memory model unavailable");
    })
  });

  const result = await service.handleUserMessage({
    message: "I decided to delay fundraising.",
    debug: true
  });

  assert.equal(result.response, "Final mentor response.");
  assert.match(String((result.debug_info as { memory_writeback_warning?: string }).memory_writeback_warning), /memory model unavailable/);
  assert.equal((result.debug_info as { memory_writeback?: { status?: string } }).memory_writeback?.status, "failed_open");
});

test("mentor runtime debug trace includes expected steps and omits prompt unless requested", async () => {
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider("Traceable response."),
    runCritic: false,
    memoryWriteback: false
  });

  const result = await service.handleUserMessage({
    message: "Review my positioning.",
    debug: true
  });
  const debug = result.debug_info as { runtime_trace?: Array<{ step: string }>; prompt?: unknown };

  assert.deepEqual(debug.runtime_trace?.map((step) => step.step), [
    "conversation_create_or_load",
    "save_user_message",
    "response_mode_resolver",
    "escalation_gate",
    "intent_classification",
    "context_build",
    "prompt_build",
    "mentor_model_call",
    "response_constraint_gate",
    "conversation_governor",
    "response_constraint_gate_final",
    "critic",
    "save_assistant_message",
    "memory_writeback"
  ]);
  assert.equal(debug.prompt, undefined);
  const modelStep = debug.runtime_trace?.find((step) => step.step === "mentor_model_call") as { model_provider?: string; model?: string } | undefined;
  assert.equal(modelStep?.model_provider, "fake");
  assert.equal(modelStep?.model, "gpt-5");
});

test("mentor runtime showPrompt includes prompt in debug info", async () => {
  const service = new MentorRuntimeService({
    db: fakeDb,
    repository: new InMemoryMentorRepository(),
    contextEngine: new FakeContextEngine(),
    modelProvider: new FakeModelProvider("Prompt visible response."),
    runCritic: false,
    memoryWriteback: false
  });

  const result = await service.handleUserMessage({
    message: "Review my positioning.",
    debug: true,
    showPrompt: true
  });

  assert.ok((result.debug_info as { prompt?: unknown }).prompt);
});

test("POST /api/chat works with mocked runtime and hides debug by default", async () => {
  const server = createApp({
    runtime: makeRuntime({
      debug_info: { prompt: "debug prompt" }
    })
  });

  await listen(server);

  try {
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Should I raise now?" })
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.conversation_id, "conversation-1");
    assert.equal(body.response, "Mentor response.");
    assert.equal(body.intent.primary_intent, "fundraising");
    assert.equal(body.debug_info, undefined);
  } finally {
    await close(server);
  }
});

test("POST /api/chat/stream streams token events and final response", async () => {
  const server = createApp({
    runtime: {
      handleUserMessage: async () => makeRuntimeOutput(),
      handleUserMessageStream: async (input) => {
        await input.onRuntimeEvent?.({ step: "generation", label: "thinking", status: "running" });
        await input.onToken?.("hello ");
        await input.onToken?.("<segment");
        await input.onToken?.("_break>stream");
        await input.onGenerationComplete?.({ conversation_id: "conversation-1" });
        await input.onRuntimeEvent?.({ step: "mentor_model_call", status: "ok" });
        return makeRuntimeOutput({
          response: "hello <segment_break>stream",
          debug_info: input.debug ? { streamed: true } : undefined
        });
      }
    }
  });

  await listen(server);

  try {
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/api/chat/stream`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "hey", debug: true })
    });
    const body = await response.text();

    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /text\/event-stream/);
    assert.match(response.headers.get("cache-control") ?? "", /no-cache/);
    assert.equal(response.headers.get("x-accel-buffering"), "no");
    assert.ok(body.indexOf("event: trace") < body.indexOf("event: token"));
    assert.ok(body.indexOf("event: token") < body.indexOf("event: ready"));
    assert.ok(body.indexOf("event: ready") < body.indexOf("event: final"));
    assert.match(body, /event: token/);
    assert.match(body, /"text":"hello "/);
    assert.match(body, /"text":"stream"/);
    assert.match(body, /event: segment_break/);
    assert.doesNotMatch(body, /event: token\ndata: \{"text":"[^"]*segment_break/u);
    assert.match(body, /event: trace/);
    assert.match(body, /event: ready/);
    assert.match(body, /"conversation_id":"conversation-1"/);
    assert.match(body, /event: final/);
    assert.match(body, /"response":"hello <segment_break>stream"/);
    assert.match(body, /"debug_info":\{"streamed":true\}/);
  } finally {
    await close(server);
  }
});

test("POST /api/chat rejects missing message and returns debug only when requested", async () => {
  const server = createApp({
    runtime: makeRuntime({
      debug_info: { prompt: "debug prompt" }
    })
  });

  await listen(server);

  try {
    const address = server.address() as AddressInfo;
    const missing = await fetch(`http://127.0.0.1:${address.port}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({})
    });
    const missingBody = await missing.json();

    assert.equal(missing.status, 400);
    assert.equal(missingBody.error, "bad_request");

    const debug = await fetch(`http://127.0.0.1:${address.port}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Review my positioning", debug: true })
    });
    const debugBody = await debug.json();

    assert.equal(debug.status, 200);
    assert.deepEqual(debugBody.debug_info, { prompt: "debug prompt" });
  } finally {
    await close(server);
  }
});

test("POST /api/chat defaults runCritic and memoryWriteback true and accepts false", async () => {
  const seenRunCritic: Array<boolean | undefined> = [];
  const seenMemoryWriteback: Array<boolean | undefined> = [];
  const server = createApp({
    runtime: {
      handleUserMessage: async (input) => {
        seenRunCritic.push(input.runCritic);
        seenMemoryWriteback.push(input.memoryWriteback);
        return makeRuntimeOutput();
      }
    }
  });

  await listen(server);

  try {
    const address = server.address() as AddressInfo;
    await fetch(`http://127.0.0.1:${address.port}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Should I raise now?" })
    });
    await fetch(`http://127.0.0.1:${address.port}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Should I raise now?", runCritic: false, memoryWriteback: false })
    });

    assert.deepEqual(seenRunCritic, [true, false]);
    assert.deepEqual(seenMemoryWriteback, [true, false]);
  } finally {
    await close(server);
  }
});

test("mentor CLI accepts message, conversation id, and debug flag", async () => {
  const options = parseMentorCliArgs([
    "--conversation-id=conversation-1",
    "--message=Review my positioning",
    "--debug"
  ]);

  assert.deepEqual(validateMentorCliOptions(options), []);
  assert.equal(options.conversationId, "conversation-1");
  assert.equal(options.message, "Review my positioning");
  assert.equal(options.debug, true);
  assert.equal(parseMentorCliArgs(["--message=Hi", "--no-critic"]).runCritic, false);
  assert.equal(parseMentorCliArgs(["--message=Hi", "--no-memory-writeback"]).memoryWriteback, false);
  assert.equal(parseMentorCliArgs(["--message=Hi", "--show-prompt"]).showPrompt, true);
  assert.match(validateMentorCliOptions(parseMentorCliArgs([])).join(" "), /--message is required/);

  let sawNoCritic = false;
  let sawNoMemoryWriteback = false;
  const output = await runMentorCli(["--conversation-id=conversation-1", "--message=Review my positioning", "--debug"], {
    service: makeRuntime({
      debug_info: {
        critic_result: makeCriticResult(),
        revision_attempted: false,
        final_response_source: "draft",
        memory_writeback: makeMemoryReport({ createdCount: 1, commitmentsCreatedCount: 1 })
      }
    })
  });
  await runMentorCli(["--message=Skip critic", "--no-critic"], {
    service: {
      handleUserMessage: async (input) => {
        sawNoCritic = input.runCritic === false;
        return makeRuntimeOutput();
      }
    }
  });
  await runMentorCli(["--message=Skip memory", "--no-memory-writeback"], {
    service: {
      handleUserMessage: async (input) => {
        sawNoMemoryWriteback = input.memoryWriteback === false;
        return makeRuntimeOutput();
      }
    }
  });

  assert.match(output, /Intent: fundraising/);
  assert.match(output, /Mentor response/);
  assert.match(output, /Context summary/);
  assert.match(output, /Debug info/);
  assert.match(output, /final_response_source/);
  assert.match(output, /memory_writeback/);
  assert.equal(sawNoCritic, true);
  assert.equal(sawNoMemoryWriteback, true);
});

test("mentor CLI formats concise non-debug response", () => {
  const output = formatMentorCliResponse(makeRuntimeOutput(), false);

  assert.match(output, /Conversation: conversation-1/);
  assert.match(output, /Mentor response/);
  assert.doesNotMatch(output, /Context summary/);
});

class FakeContextEngine {
  public lastInput?: BuildContextInput;

  public async buildContext(input: BuildContextInput): Promise<ContextBundle> {
    this.lastInput = input;
    return makeContextBundle();
  }
}

class FakeModelProvider implements ModelProvider {
  public lastInput?: GenerateTextInput;

  public lastStructuredInput?: GenerateStructuredInput;

  public readonly generateTextCalls: GenerateTextInput[] = [];

  public readonly generateStructuredCalls: GenerateStructuredInput[] = [];

  private readonly textOutputs: string[];

  public constructor(
    text: string | string[],
    private readonly structuredOutput?: unknown,
    public readonly name = "fake"
  ) {
    this.textOutputs = Array.isArray(text) ? [...text] : [text];
  }

  public async generateText(input: GenerateTextInput): Promise<{ text: string; usage: { provider: string; model: string } }> {
    this.lastInput = input;
    this.generateTextCalls.push(input);
    return {
      text: this.textOutputs.shift() ?? this.textOutputs.at(-1) ?? "",
      usage: {
        provider: this.name,
        model: input.model ?? "gpt-5"
      }
    };
  }

  public async *streamText(input: GenerateTextInput): AsyncIterable<{ text: string; raw?: unknown }> {
    this.lastInput = input;
    this.generateTextCalls.push(input);
    const text = this.textOutputs.shift() ?? this.textOutputs.at(-1) ?? "";
    const midpoint = Math.max(1, Math.floor(text.length / 2));
    yield { text: text.slice(0, midpoint), raw: { chunk: 1 } };
    yield { text: text.slice(midpoint), raw: { chunk: 2 } };
  }

  public async generateStructured<T>(input: GenerateStructuredInput): Promise<{ data: T; rawText: string }> {
    this.lastStructuredInput = input;
    this.generateStructuredCalls.push(input);

    if (this.structuredOutput === undefined) {
      throw new Error("No structured output configured.");
    }

    if (this.structuredOutput instanceof Error) {
      throw this.structuredOutput;
    }

    return {
      data: this.structuredOutput as T,
      rawText: JSON.stringify(this.structuredOutput)
    };
  }

  public async embedText(): Promise<{ embedding: number[]; model: string }> {
    throw new Error("Not used in mentor runtime tests.");
  }
}

class InMemoryMentorRepository implements MentorConversationRepository {
  public conversations: Conversation[] = [];

  public messages: Message[] = [];

  public async createConversation(): Promise<Conversation> {
    const conversation = makeConversation({
      id: `conversation-${this.conversations.length + 1}`,
      title: "Should I raise now?"
    });
    this.conversations.push(conversation);
    return conversation;
  }

  public async addMessage(_db: Queryable, input: { conversationId: string; role: string; content: string; metadataJson?: Record<string, unknown> }): Promise<Message> {
    const message = makeMessage({
      id: `message-${this.messages.length + 1}`,
      conversationId: input.conversationId,
      role: input.role,
      content: input.content,
      metadataJson: input.metadataJson ?? {}
    });
    this.messages.push(message);
    return message;
  }

  public async updateMessageMetadata(_db: Queryable, messageId: string, metadataJson: Record<string, unknown>): Promise<Message | null> {
    const message = this.messages.find((candidate) => candidate.id === messageId);

    if (!message) {
      return null;
    }

    message.metadataJson = metadataJson;
    return message;
  }

  public async listMessagesForConversation(_db: Queryable, conversationId: string): Promise<Message[]> {
    return this.messages.filter((message) => message.conversationId === conversationId);
  }
}

class FakeMemoryProcessingService {
  public calls: Array<{
    conversationId?: string;
    sourceMessageId?: string;
    messages: Array<{ role: string; content: string }>;
    apply?: boolean;
  }> = [];

  public constructor(private readonly handler: (input: {
    conversationId?: string;
    sourceMessageId?: string;
    messages: Array<{ role: string; content: string }>;
    apply?: boolean;
  }) => MemoryProcessingReport) {}

  public async processConversationForMemory(input: {
    conversationId?: string;
    sourceMessageId?: string;
    messages: Array<{ role: string; content: string }>;
    apply?: boolean;
  }): Promise<MemoryProcessingReport> {
    this.calls.push(input);
    return this.handler(input);
  }
}

class FakeMemoryDocumentUpdateService {
  public calls: Array<{
    conversationId?: string;
    sourceMessageIds?: string[];
    latestMessages: Array<{ id?: string; role: string; content: string }>;
    apply?: boolean;
  }> = [];

  public constructor(private readonly handler: (input: {
    conversationId?: string;
    sourceMessageIds?: string[];
    latestMessages: Array<{ id?: string; role: string; content: string }>;
    apply?: boolean;
  }) => MemoryDocumentUpdateResult) {}

  public async processConversationForMemoryDocuments(input: {
    conversationId?: string;
    sourceMessageIds?: string[];
    latestMessages: Array<{ id?: string; role: string; content: string }>;
    apply?: boolean;
  }): Promise<MemoryDocumentUpdateResult> {
    this.calls.push(input);
    return this.handler(input);
  }
}

function makeRuntime(overrides: Partial<HandleUserMessageOutput> = {}): MentorRuntime {
  return {
    handleUserMessage: async (input) => makeRuntimeOutput({
      conversation_id: input.conversation_id ?? "conversation-1",
      debug_info: input.debug ? (overrides.debug_info ?? { debug: true }) : undefined,
      ...overrides
    })
  };
}

function makeMemoryReport(overrides: Partial<MemoryProcessingReport> = {}): MemoryProcessingReport {
  return {
    candidatesCount: overrides.candidatesCount ?? 1,
    createdCount: overrides.createdCount ?? 0,
    updatedCount: overrides.updatedCount ?? 0,
    ignoredCount: overrides.ignoredCount ?? 0,
    needsReviewCount: overrides.needsReviewCount ?? 0,
    createdMemoryIds: overrides.createdMemoryIds ?? [],
    updatedMemoryIds: overrides.updatedMemoryIds ?? [],
    ignoredReasons: overrides.ignoredReasons ?? [],
    commitmentsCreatedCount: overrides.commitmentsCreatedCount ?? 0,
    decisionsCreatedCount: overrides.decisionsCreatedCount ?? 0,
    candidates: overrides.candidates ?? []
  };
}

function makeMemoryDocumentReport(overrides: Partial<MemoryDocumentUpdateResult> = {}): MemoryDocumentUpdateResult {
  return {
    status: overrides.status ?? "no_change",
    updates: overrides.updates ?? [],
    globalSummary: overrides.globalSummary ?? "No useful memory document changes.",
    memoryTypesConsidered: overrides.memoryTypesConsidered ?? ["current_working", "founder_persona", "cosmicq_progress"],
    memoryTypesUpdated: overrides.memoryTypesUpdated ?? [],
    updatedDocumentIds: overrides.updatedDocumentIds ?? [],
    versionIds: overrides.versionIds ?? [],
    logId: overrides.logId ?? "log-1",
    errorMessage: overrides.errorMessage,
    rawModelOutput: overrides.rawModelOutput
  };
}

function makeRuntimeOutput(overrides: Partial<HandleUserMessageOutput> = {}): HandleUserMessageOutput {
  return {
    conversation_id: overrides.conversation_id ?? "conversation-1",
    message_id: overrides.message_id ?? "message-1",
    assistant_message_id: overrides.assistant_message_id ?? "message-2",
    response: overrides.response ?? "Mentor response.",
    intent: overrides.intent ?? makeIntent(),
    context_summary: overrides.context_summary ?? makeContextSummary(),
    debug_info: overrides.debug_info
  };
}

function makeCriticModelOutput(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    pass: true,
    issues: [],
    suggested_revision: "Tighten the answer.",
    scores: {
      persona_consistency: 8,
      specificity: 8,
      usefulness: 8,
      actionability: 8,
      concision: 8,
      grounding: 8
    },
    reason: "Draft is good enough.",
    ...overrides
  };
}

function makeCriticResult(overrides: Partial<MentorCriticResult> = {}): MentorCriticResult {
  return {
    pass: overrides.pass ?? true,
    issues: overrides.issues ?? [],
    suggested_revision: overrides.suggested_revision,
    scores: overrides.scores ?? {
      persona_consistency: 8,
      specificity: 8,
      usefulness: 8,
      actionability: 8,
      concision: 8,
      grounding: 8
    },
    reason: overrides.reason ?? "Draft is good enough."
  };
}

function makeContextBundle(overrides: Partial<ContextBundle> = {}): ContextBundle {
  return {
    intent: overrides.intent ?? makeIntent(),
    core_system_identity: overrides.core_system_identity ?? "You are Sama Mentor. Be direct.",
    foundational_persona_files: overrides.foundational_persona_files ?? [
      {
        slug: "sama_foundational",
        title: "Sama Foundational",
        category: "foundational",
        main_text: "# Sama Foundational\n\nBe direct and action-oriented.",
        content_markdown: "# Sama Foundational\n\nBe direct and action-oriented.",
        is_foundational: true,
        source_ids: []
      }
    ],
    relevant_persona_files: overrides.relevant_persona_files ?? [
      {
        slug: "sama_fundraising",
        title: "Sama Fundraising",
        category: "fundraising",
        main_text: "# Sama Fundraising\n\nPressure-test proof and timing.",
        content_markdown: "# Sama Fundraising\n\nPressure-test proof and timing.",
        is_foundational: false,
        source_ids: ["source-1"]
      }
    ],
    relevant_user_memories: overrides.relevant_user_memories ?? [
      {
        id: "memory-1",
        memory_type: "blindspot",
        title: "Positioning avoidance",
        content: "Founder avoids vague positioning.",
        importance_score: 8,
        confidence_score: 0.9,
        status: "active",
        updated_at: "2024-01-01T00:00:00.000Z"
      }
    ],
    cosmicq_context: overrides.cosmicq_context ?? [
      {
        id: "cosmicq-1",
        memory_type: "cosmicq_company",
        title: "Cosmic Q vision",
        content: "Cosmic Q helps founders make sharper decisions.",
        importance_score: 9,
        confidence_score: 0.9,
        status: "active",
        updated_at: "2024-01-01T00:00:00.000Z"
      }
    ],
    active_commitments: overrides.active_commitments ?? [
      {
        id: "commitment-1",
        title: "Send investor memo",
        description: "Send a crisp memo to two friendly investors.",
        status: "open",
        due_at: null
      }
    ],
    recent_decisions: overrides.recent_decisions ?? [
      {
        id: "decision-1",
        title: "Fundraising scope",
        decision: "Keep fundraising narrow until more proof exists.",
        status: "open",
        created_at: "2024-01-01T00:00:00.000Z"
      }
    ],
    recent_conversation_messages: overrides.recent_conversation_messages ?? [
      {
        id: "message-previous",
        role: "assistant",
        content: "Pick the highest leverage bottleneck.",
        created_at: "2024-01-01T00:00:00.000Z"
      }
    ],
    relevant_source_chunks: overrides.relevant_source_chunks ?? [
      {
        chunk_id: "chunk-1",
        source_id: "source-1",
        source_title: "Sam Source",
        source_url: "https://example.com/source",
        chunk_index: 0,
        text: "Source chunk text about fundraising proof.",
        relevance_reason: "Source grounding requested."
      }
    ],
    response_rules: overrides.response_rules ?? ["Be direct.", "Give a concrete next action."],
    combined_master_loaded: overrides.combined_master_loaded ?? false,
    combined_master_reason: overrides.combined_master_reason,
    budget_report: overrides.budget_report ?? {
      max_words: 6000,
      total_words: 500,
      sections: []
    },
    debug_info: overrides.debug_info
  };
}

function makeContextSummary(): ContextSummary {
  return {
    primary_intent: "fundraising",
    selected_persona_files: [{
      slug: "sama_fundraising",
      title: "Sama Fundraising",
      category: "fundraising",
      text_length: 51,
      foundational: false
    }],
    foundational_persona_files: [{
      slug: "sama_foundational",
      title: "Sama Foundational",
      category: "foundational",
      text_length: 50
    }],
    relevant_persona_files: [{
      slug: "sama_fundraising",
      title: "Sama Fundraising",
      category: "fundraising",
      text_length: 51
    }],
    source_excerpts: [{
      title: "Sam Source",
      source_type: null,
      excerpt_length: 38
    }],
    memory_documents_loaded: [],
    total_memory_document_words: 0,
    combined_master_loaded: false,
    total_persona_words: 20,
    memory_counts_by_type: { blindspot: 1 },
    cosmicq_memory_count: 1,
    active_commitment_count: 1,
    recent_decision_count: 1,
    recent_message_count: 1,
    source_chunk_count: 1,
    budget: {
      max_words: 6000,
      total_words: 500,
      truncated_sections: []
    }
  };
}

function makeIntent(): IntentClassification {
  return {
    primary_intent: "fundraising",
    secondary_intents: ["decision"],
    confidence_score: 0.9,
    reason: "Matched fundraising.",
    retrieval_hints: ["fundraising", "decision"]
  };
}

function makeConversation(overrides: Partial<Conversation> = {}): Conversation {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "conversation-1",
    title: overrides.title ?? "Conversation",
    metadataJson: overrides.metadataJson ?? {},
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}

function makeMessage(overrides: Partial<Message> = {}): Message {
  return {
    id: overrides.id ?? "message-1",
    conversationId: overrides.conversationId ?? "conversation-1",
    role: overrides.role ?? "user",
    content: overrides.content ?? "Message",
    metadataJson: overrides.metadataJson ?? {},
    createdAt: overrides.createdAt ?? new Date("2024-01-01T00:00:00Z")
  };
}

async function listen(server: ReturnType<typeof createApp>): Promise<void> {
  await new Promise<void>((resolve) => {
    server.listen(0, resolve);
  });
}

async function close(server: ReturnType<typeof createApp>): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}
