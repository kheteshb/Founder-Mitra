# Sama Mentor Architecture Report

Generated from inspection of the current repository at:

`/Users/cosmicq/Documents/My Projects/Founder Mitra`

This report describes what is implemented now, not the ideal target architecture.

## 1. High-Level System Map

Sama Mentor is a TypeScript Node application with a lightweight server-rendered UI, PostgreSQL storage, a swappable model provider layer, a mentor runtime, context retrieval, a critic pass, and a four-document memory system.

```mermaid
flowchart TD
  U["User in UI or CLI"] --> E["Entry point"]
  E --> API["HTTP API or CLI adapter"]
  API --> RT["MentorRuntimeService"]
  RT --> SAVEU["Create/load conversation and save user message"]
  SAVEU --> MODE["ResponseModeResolver"]
  MODE --> GATE["EscalationGate"]

  GATE -->|fast| FAST["Fast Sama path"]
  FAST --> FPROMPT["FastSamaPromptBuilder"]
  FPROMPT --> MODEL1["ModelProvider.generateText or streamText"]
  MODEL1 --> SAVEA1["Save assistant message"]
  SAVEA1 --> SKIPMEM["Skip/conditional critic and memory"]

  GATE -->|deep| CTX["ContextEngine"]
  CTX --> PSEL["PersonaContextSelector"]
  CTX --> MSEL["MemoryContextSelector"]
  CTX --> CSEL["ConversationContextSelector"]
  CTX --> SSEL["SourceContextSelector"]
  CTX --> BUDGET["ContextBudgetManager"]
  BUDGET --> MPROMPT["MentorPromptBuilder"]
  MPROMPT --> MODEL2["ModelProvider.generateText or streamText"]
  MODEL2 --> CRITIC["MentorCriticService if enabled"]
  CRITIC -->|pass| FINAL1["Use draft"]
  CRITIC -->|fail| REV["Revise once with MentorRevisionPromptBuilder"]
  CRITIC -->|failed open| FINAL2["Use draft"]
  REV --> FINAL3["Use revised or draft if revision fails"]
  FINAL1 --> SAVEA2["Save assistant message"]
  FINAL2 --> SAVEA2
  FINAL3 --> SAVEA2
  SAVEA2 --> MEMDOC["MemoryDocumentUpdateService if enabled"]
  MEMDOC --> LOGS["memory_document_versions and memory_update_logs"]
  SAVEA2 --> META["assistant metadata_json"]
  LOGS --> META
```

The current runtime has two response paths:

- Fast path: used for presence checks, casual chat, and simple concept answers. It avoids heavy context and usually skips critic and memory writeback.
- Deep path: used for founder work, decisions, strategy, source-grounded answers, self-knowledge, identity onboarding, and accountability. It builds a full `ContextBundle`, may run critic/revision, and may update memory documents.

## 2. Entry Points

### Frontend

Primary UI files:

- `src/app.ts`
- `src/ui/appShell.ts`
- `src/ui/views.ts`
- `src/ui/lib/api.ts`

The UI is served by `GET /` and `GET /index.html` from `src/app.ts`. It returns HTML from `renderUiHtml()`, CSS from `/ui/styles.css`, and client JavaScript from `/ui/client.js`.

Visible navigation in the current UI:

- Today
- Discuss
- Cosmic Q

`Memory` and `Sources` views still exist in `src/ui/views.ts` and the client renderer, but they are not visible in the current top navigation.

Chat call path:

```text
Discuss page
-> api.chatStream(...)
-> POST /api/chat/stream
-> SSE token/final events
-> fallback to POST /api/chat if streaming fails
```

The browser client renders streamed tokens progressively, shows a rotating activity indicator, splits `<segment_break>` into up to three visual assistant bubbles, and stores only one assistant response per user message in the backend.

### Backend/API

Defined mainly in `src/app.ts`, `src/modules/mentor/mentorApi.ts`, and `src/modules/api/minimalApi.ts`.

Important routes:

- `GET /health`: returns service health.
- `POST /api/chat`: non-streaming mentor chat. Calls `handleMentorChatRequest`, then `MentorRuntimeService.handleUserMessage`.
- `POST /api/chat/stream`: SSE streaming mentor chat. Calls `handleMentorChatStreamRequest`, then `MentorRuntimeService.handleUserMessageStream`.
- `POST /api/proactive`: calls `ProactiveEngineService.generateProactiveMessage`.
- `POST /api/scheduler/run`: calls `SchedulerService.runJob` or `runAllDue`.
- `GET /api/memory`: legacy row-level memory list.
- `POST /api/memory`: legacy row-level memory create.
- `PATCH /api/memory/:id`: legacy row-level memory update.
- `POST /api/memory/:id/outdated`: legacy row-level memory mark outdated.
- `GET /api/commitments`: lists commitments.
- `GET /api/decisions`: lists decisions.
- `GET /api/sources`: lists `sources`.
- `GET /api/persona-files`: lists `persona_files`.
- `GET /api/persona-files/:slug`: reads one persona file.

There is no auth layer in the current code. These endpoints are suitable for local development but should not be exposed publicly as-is.

### CLI

Defined through package scripts in `package.json`.

Runtime and debugging:

- `npm run mentor:chat -- --message="..." [--debug] [--show-prompt] [--no-critic] [--no-memory-writeback]`
  - Calls `src/modules/mentor/mentorCli.ts`
  - Uses `createDefaultMentorRuntime()`
  - Runs the same runtime as `/api/chat`.

- `npm run agent:trace -- --message="..." --debug --no-model`
  - Calls `src/modules/mentor/agentTraceCli.ts`
  - Builds context and final prompt without requiring a model call when `--no-model` is used.

- `npm run runtime:smoke -- --no-model`
  - Calls `src/modules/mentor/runtimeSmokeCli.ts`
  - Uses a mocked model provider and verifies persistence path.

- `npm run chat:latest`
  - Lists latest conversations with message count and preview.

- `npm run chat:verify -- --conversation-id=<uuid>`
  - Prints one conversation and its messages in order.

- `npm run memory:verify -- --conversation-id=<uuid>`
  - Verifies legacy memory artifacts related to a conversation.

Memory documents:

- `npm run memory-docs:init`
  - Creates the four default memory documents if missing.

- `npm run memory-docs:verify`
  - Checks that the four documents exist and have required sections.

- `npm run memory-docs:show -- --type=current_working`
  - Shows one or all living memory documents.

- `npm run memory-docs:search -- --query="Zendesk"`
  - Searches memory document text.

- `npm run memory-docs:update-test -- --conversation-id=<uuid>`
  - Runs the memory document update service against a conversation.

Imports and knowledge base:

- `npm run import:text-sources -- "<folder>" --persona-id=sama --source-type=essay`
  - Imports local `.txt` files into `sources.main_text`.

- `npm run import:persona-files -- "<folder>" --persona-id=sama`
  - Imports local `.md` files into `persona_files.main_text`.

- `npm run import:sources -- path/to/file.json`
  - Imports source metadata JSON/CSV.

- `npm run add:document -- --source-id=<uuid> --file=<path> --type=transcript`
  - Creates `source_documents` and `document_chunks`.

- `npm run generate:persona -- --category=sama_ambition`
  - Generates persona files from chunks. This exists, but current imported persona `.md` files are already stored in DB.

DB and verification:

- `npm run db:check`
- `npm run db:migrate`
- `npm run db:rollback`
- `npm run db:verify:sources`
- `npm run db:verify:source-text`
- `npm run db:verify:persona-files`
- `npm run kb:verify`

Proactive/scheduler/evals:

- `npm run proactive -- --type=morning_checkin`
- `npm run scheduler:run -- --job=all_due`
- `npm run eval`

## 3. Runtime Flow

The main runtime class is:

`src/modules/mentor/mentorRuntimeService.ts`

The core method is:

`MentorRuntimeService.handleUserMessage(input)`

Step-by-step:

1. Validate the user message
   - `normalizeMessage`
   - Empty messages throw `MentorValidationError`.

2. Create or load a conversation
   - If `conversation_id` is absent, creates a new row through `createConversation`.
   - Title is generated locally from the first user message.

3. Save user message
   - Uses `addMessage` in `src/db/repositories/conversations.ts`.
   - Message role is `user`.

4. Resolve response mode
   - `ResponseModeResolver.resolve(message)` in `src/modules/mentor/responseModeResolver.ts`.
   - Produces mode, reason, confidence, context policy, critic policy, memory policy, and current-working-memory action policy.

5. Decide fast or deep path
   - `EscalationGate.decide(...)` in `src/modules/mentor/escalationGate.ts`.
   - Fast for `presence_check`, `casual_chat`, and `simple_concept`.
   - Deep for identity onboarding, self-knowledge, mentor commitment, founder advice, decision, strategy, accountability, source grounding, and deep work.

6. Fast path, if selected
   - Builds a small context bundle with core identity and last few conversation messages only.
   - Uses `FastSamaPromptBuilder`.
   - Calls `FastSamaRuntime.generate`.
   - Usually skips critic and memory writeback.

7. Deep path, if selected
   - Calls `ContextEngine.buildContext`.
   - Runs intent classification, persona selection, memory document selection, recent conversation selection, source retrieval, and budget management.

8. Prompt construction
   - Deep path uses `MentorPromptBuilder.buildPrompt`.
   - Prompt includes identity, persona files, living memory docs, legacy row memories if selected, Cosmic Q context, commitments, decisions, conversation history, source excerpts, and response rules.

9. Model call
   - Uses `ModelProvider.generateText` or `ModelProvider.streamText`.
   - Default provider is OpenAI.

10. Critic/revision
   - If enabled, `MentorCriticService.evaluateResponse` calls `generateStructured`.
   - If the critic fails the draft, runtime revises once with `MentorRevisionPromptBuilder`.
   - If critic parsing/model call fails, runtime fails open and uses the draft.

11. Save assistant response
   - One assistant message is saved per user message.
   - Metadata includes intent, response mode, path, critic status, and later memory writeback summary.

12. Memory writeback
   - If enabled, runtime prefers `MemoryDocumentUpdateService`.
   - It updates the four living memory documents and writes version/log rows.
   - Failure is non-critical and fails open.

13. Return response
   - Returns `conversation_id`, user `message_id`, `assistant_message_id`, response, intent, context summary, and optional debug info.

14. Debug trace
   - Debug mode includes runtime steps such as:
     - `conversation_create_or_load`
     - `save_user_message`
     - `response_mode_resolution`
     - `escalation_gate`
     - `context_build`
     - `prompt_build`
     - `mentor_model_call`
     - `critic`
     - `save_assistant_message`
     - `memory_writeback`

## 4. Fast Sama Path

Important files:

- `src/modules/mentor/fastSamaRuntime.ts`
- `src/modules/mentor/fastSamaPromptBuilder.ts`
- `src/modules/mentor/escalationGate.ts`
- `src/modules/mentor/responseModeResolver.ts`

Fast path is used for:

- `presence_check`
- `casual_chat`
- `simple_concept`

It loads:

- Core Sama behavior constitution.
- Current user message.
- Last few recent conversation turns if a conversation exists.

It deliberately avoids:

- Full foundational persona files.
- Source excerpts.
- Full living memory documents.
- Current commitments.
- Critic by default.
- Memory writeback by default.

This is the speed layer. A greeting such as `hey` should not load Sam persona files, Cosmic Q memory, current commitments, or source text.

Fast path prompt rules live in `SAMA_BEHAVIOR_CONSTITUTION` inside `fastSamaPromptBuilder.ts`. The style is conversational, mostly lowercase, not blog-like, and not checklist-first.

Limitations:

- `simple_concept` currently relies mostly on the behavior constitution and recent turns, not a cheap category-specific persona retrieval.
- Fast path is not grounded in original source text unless escalated to deep/source-grounded mode.
- Fast path output quality depends heavily on model adherence because there is no critic by default.

## 5. Deep Workspace Path

Deep path runs through:

`MentorRuntimeService -> ContextEngine -> MentorPromptBuilder -> ModelProvider`

Important files:

- `src/modules/context/contextEngine.ts`
- `src/modules/context/intentClassifier.ts`
- `src/modules/context/personaContextSelector.ts`
- `src/modules/context/memoryContextSelector.ts`
- `src/modules/context/conversationContextSelector.ts`
- `src/modules/context/sourceContextSelector.ts`
- `src/modules/context/contextBudget.ts`
- `src/modules/mentor/mentorPromptBuilder.ts`

### ContextEngine

`ContextEngine.buildContext(input)` creates a `ContextBundle` with:

- intent
- core system identity
- foundational persona files
- relevant persona files
- living memory documents
- legacy user memories if needed/fallback
- Cosmic Q row memories if fallback path is used
- open commitments
- recent decisions
- recent conversation messages
- relevant source excerpts
- response rules
- budget report
- debug info

### Persona selection

`PersonaContextSelector` loads all persona files, then applies:

- code-level foundational allowlist
- intent-to-category matching
- combined master fallback logic

### Memory selection

`MemoryContextSelector` prefers memory documents if available. If memory documents are included and found, it does not pull legacy `user_memory` rows into `relevant_user_memories`.

Memory document selection is intent-aware:

- Generic: current working, founder persona, Cosmic Q progress.
- Fundraising: current working, founder persona, Cosmic Q progress.
- Product/strategy: current working, Cosmic Q progress, founder persona.
- Execution/focus: current working, founder persona.
- Emotional reset/self-knowledge: current working, personal persona, founder persona.
- Cosmic Q/company queries: current working, Cosmic Q progress, founder persona.

### Source selection

`SourceContextSelector` only runs when source grounding is requested. It calls `searchSourceChunksForContext`, but that repository currently searches `sources.main_text`, not `document_chunks`.

Source inclusion triggers:

- primary intent is `source_grounding`
- explicit include sources/debug flag
- user says things like "according to Sam", "what did Sam say", "from sources", "evidence", "quote", or "source"

### Budgeting

`ContextBudgetManager` applies a word budget, default 6000 words.

It truncates:

- foundational persona files to about 220 words each
- relevant persona files to about 450 words each
- memory documents to about 650 words each
- source excerpts to about 350 words each

Then it drops lower-priority sections if still over budget.

Current drop order starts with source chunks, then recent conversation, recent decisions, commitments, relevant persona, Cosmic Q context, legacy memory, memory documents, and finally foundational persona files.

## 6. Response Modes

Implemented response modes are defined in `src/modules/mentor/responseModeTypes.ts`:

- `presence_check`
- `casual_chat`
- `identity_onboarding`
- `self_knowledge_query`
- `mentor_commitment`
- `simple_concept`
- `founder_advice`
- `decision`
- `strategy`
- `execution_focus`
- `accountability_review`
- `emotional_reset`
- `source_grounded`
- `deep_work`
- `proactive_checkin`

### Mode summary

| Mode | Trigger examples | Path | Context policy | Critic | Memory writeback | Style |
| --- | --- | --- | --- | --- | --- | --- |
| `presence_check` | "hey", "you there?" | Fast | Core identity and recent turns only | Off | Off | 1 sentence, no bullets |
| `casual_chat` | Short casual messages | Fast | Light | Off | Off unless durable info | 1-3 short sentences |
| `simple_concept` | "what is ambition?", "tell me about focus" | Fast | Light, no Cosmic Q by default | Off by default | Off by default | 2-5 paragraphs, no default bullets |
| `identity_onboarding` | "I'm Khetesh...", "I'm building Cosmic Q..." | Deep | Current/founder/Cosmic Q memory docs | On | On | Acknowledge, store, ask next focus |
| `self_knowledge_query` | "do you know me?", "what do you know about Cosmic Q?" | Deep | Personal/founder/Cosmic Q/current docs | On | Off | Answer from memory, admit unknowns |
| `mentor_commitment` | "help me execute", "mentor me" | Deep | Current/founder/Cosmic Q docs | On | On | Set working contract, no invented wedge |
| `founder_advice` | "how should I think about hiring?" | Deep | Persona and relevant memory | On | On | Conversational advice, max light bullets |
| `decision` | "should I raise now?" | Deep | Persona, memory docs, commitments/decisions | On | On | Recommendation plus tradeoff |
| `strategy` | "positioning", "wedge", "roadmap" | Deep | Persona, Cosmic Q, founder/current docs | On | On | Highest-leverage issue |
| `execution_focus` | "ship", "execute", "bottleneck" | Deep | Current working and founder docs | On | On | 1-3 concrete actions |
| `accountability_review` | "what should I work on today?", "hold me accountable" | Deep | Current working, commitments | On | On | Direct pressure |
| `emotional_reset` | "stuck", "demotivated", "overwhelmed" | Deep | Personal/founder/current docs | On | On | Brief acknowledgement, agency |
| `source_grounded` | "according to Sam", "what did Sam say" | Deep | Persona plus source excerpts | On | Off unless durable info | Grounded synthesis |
| `deep_work` | "review my positioning", "build strategy" | Deep | Full context bundle | On | On | Structured allowed |
| `proactive_checkin` | Internal proactive use | Proactive engine | Proactive context | Usually off | N/A | Short proactive push |

The current runtime has two classifiers:

- `ResponseModeResolver` for runtime path/style.
- `IntentClassifier` inside `ContextEngine` for retrieval.

They overlap but are not the same. For example, `Do you know me?` becomes `self_knowledge_query` in response mode, while the lower-level context intent is still `generic`; memory docs are still selected because `MemoryContextSelector` has self-query regexes.

## 7. Persona System

Persona files live in PostgreSQL table:

`persona_files`

Important columns:

- `id`
- `persona_id`
- `title`
- `slug`
- `category`
- `main_text`
- `content_markdown`
- `is_foundational`
- `source_type`
- `raw_metadata_json`
- `created_at`
- `updated_at`

The runtime uses `main_text` through `mapPersonaFile` and `getPersonaMainText`. `content_markdown` remains as a legacy/compatibility column, but `main_text` is preferred.

### Actual DB state

`npm run db:verify:persona-files` reported:

- 17 persona files for `persona_id=sama`
- required columns OK
- all rows have usable text

Current slugs/categories:

- `sama_on_ambition_and_scale` - `ambition`
- `sama_communication_style` - `communication_style`
- `sam_altman_persona_files_combined` - `comprehensive_master`
- `sama_contradictions_and_tensions` - `contradictions`
- `synthesis_notes` - `extra_notes`
- `sama_operating_principles` - `foundational`
- `sama_core_character` - `foundational`
- `sama_on_founders` - `founder_advice`
- `sama_on_fundraising_and_investors` - `fundraising`
- `sama_on_product_and_users` - `product`
- `sama_situation_response_patterns` - `situation_responses`
- `sama_on_strategy_and_focus` - `startup_judgment`
- `sama_on_startups` - `startup_judgment`
- `sama_on_team_and_talent` - `team_talent`
- `sama_on_leadership` - `team_talent`
- `sama_on_ai_and_future` - `worldview`
- `sama_worldview` - `worldview`

### Foundational allowlist

The DB has 9 files marked `is_foundational=true`, including the comprehensive combined file. The runtime does not blindly load all of them.

The code allowlist in `PersonaContextSelector` is:

- `sama_core_character`
- `sama_operating_principles`
- `sama_communication_style`
- `sama_worldview`
- `sama_on_founders`

If exact slugs are missing, it falls back by category/title match for:

- core character
- operating principles
- communication style
- worldview
- founder/founder advice

### Combined master handling

The combined/comprehensive master file is detected by slug/title/category:

- slug contains `combined`
- slug contains `comprehensive`
- title contains `combined`
- title contains `comprehensive`
- category equals `comprehensive_master`

It is excluded from always-loaded foundational context. It is only loaded when:

- user asks for a broad/full/comprehensive persona model, or
- specific persona fallback is needed and no relevant specific persona file matches.

### Intent-specific persona retrieval

Current mapping:

- Fundraising: fundraising, investors, founder advice, communication style.
- Product: product, users, startup judgment, founder advice.
- Strategy: strategy, focus, startup judgment, ambition, contradictions.
- Hiring: team talent, hiring, leadership, founder advice.
- Ambition: ambition, scale, worldview.
- Emotional reset: situation responses, communication style, founder advice.
- Execution/focus: situation responses, strategy/focus, founder advice, startup judgment.
- Source grounding: category from secondary intent plus communication style.

Persona context enters the final prompt through `MentorPromptBuilder` under:

- `Sama Persona Context`
- foundational persona files
- relevant persona files

Each persona file includes title, slug, category, and actual `main_text`.

## 8. Source System

Raw source records live in:

`sources`

Important columns:

- `id`
- `persona_id`
- `title`
- `url`
- `source_name`
- `author_or_host`
- `published_at`
- `source_type`
- `primary_or_secondary`
- `topic_tags`
- `relevance_score`
- `include_in_corpus`
- `main_text`
- `raw_metadata_json`
- `created_at`
- `updated_at`

Current DB state from `npm run kb:verify`:

- total Sama sources: 172
- essay: 127
- youtube_transcript: 44
- sample: 1
- rows with `main_text`: 172
- rows with `main_text` length under 500: 2
- duplicate count by content hash: 0

Local essays and YouTube transcripts are stored directly in `sources.main_text`. Metadata such as original file path, file size, content hash, and YouTube video ID is stored in `raw_metadata_json`.

### Current retrieval behavior

Despite the name `SourceContextSelector.selectSourceChunks`, current source retrieval reads `sources.main_text`, not `document_chunks`.

`src/db/repositories/contextSourceChunks.ts`:

- extracts search terms from the user query
- uses `ILIKE ANY(...)` against:
  - `sources.main_text`
  - `sources.title`
  - `sources.source_type`
  - `topic_tags`
- prefers `include_in_corpus='yes'`
- then sorts by `relevance_score`
- returns excerpts capped around 1200 characters before budget truncation

Limitations:

- No vector search.
- No full-text search ranking.
- No semantic retrieval.
- No chunk-level source retrieval in the current chat path.
- Generic query terms can pull irrelevant sources.

## 9. Memory System

There are two memory systems in the repo.

### Raw conversations

Tables:

- `conversations`
- `messages`

These are the source of truth for sessions.

`MentorRuntimeService` writes:

- one user message
- one assistant message

Proactive messages are also stored as assistant messages with `metadata_json.proactive=true`.

### Primary living memory

Primary runtime memory is now the four-document memory system:

- `memory_documents`
- `memory_document_versions`
- `memory_update_logs`

The four memory documents are:

1. `personal_persona_memory`
   - type: `personal_persona`
   - stores how the founder thinks, communicates, feels, and operates personally.

2. `founder_persona_memory`
   - type: `founder_persona`
   - stores founder beliefs, ambition, execution patterns, judgment, and blindspots.

3. `cosmicq_progress_memory`
   - type: `cosmicq_progress`
   - stores Cosmic Q vision, product, users, positioning, market, team, fundraising, roadmap, decisions, progress, risks.

4. `current_working_memory`
   - type: `current_working`
   - stores active priorities, bottlenecks, advice, execution status, open loops, and next actions.

Current DB state from `npm run memory-docs:verify`:

- ready: yes
- missing count: 0
- `personal_persona_memory`: 597 chars, 4 versions
- `founder_persona_memory`: 531 chars, 3 versions
- `cosmicq_progress_memory`: 349 chars, 2 versions
- `current_working_memory`: 3106 chars, 14 versions

### Context loading rules

`MemoryContextSelector` loads memory documents by intent:

- Always tries to include `current_working` in normal/default flows.
- Generic: current working, founder persona, Cosmic Q progress.
- Fundraising: current working, founder persona, Cosmic Q progress.
- Product/strategy: current working, Cosmic Q progress, founder persona.
- Execution/focus: current working, founder persona.
- Emotional reset/self-reflection: current working, personal persona, founder persona.
- Cosmic Q/company queries: current working, Cosmic Q progress, founder persona.

### Memory update

`MemoryDocumentUpdateService` handles writeback.

Input:

- conversation id
- latest user/assistant messages
- current memory documents

Output:

- status: `updated`, `no_change`, or `failed_open`
- updates by memory type
- global summary
- updated document ids
- version ids
- log id

There is a deterministic onboarding path before the model call:

- If user explicitly says their name, update `personal_persona`.
- If user explicitly says a Cosmic Q vision, update `cosmicq_progress`.
- If user asks for mentor help/execution support, update `current_working`.

Otherwise it calls `ModelProvider.generateStructured` with a strict JSON prompt.

When a document is updated:

- `memory_documents.main_text` is replaced with the new markdown.
- a new `memory_document_versions` row is created.
- a `memory_update_logs` row is created.
- assistant message metadata receives `memory_document_writeback`.

If parsing/model update fails:

- chat still succeeds.
- a `memory_update_logs` row is created with `failed_open`.
- debug output includes the failure summary.

### Legacy row-level memory

The old `user_memory` table remains.

It is still used by:

- legacy memory APIs
- Today/Cosmic Q UI panels
- proactive context builder
- fallback memory selection if memory documents are not included/found

Runtime chat context prefers the four living memory docs.

This dual-memory state is one of the current sources of architectural confusion.

## 10. Model Provider Layer

Important files:

- `src/modules/models/types.ts`
- `src/modules/models/providerFactory.ts`
- `src/modules/models/providers/openaiProvider.ts`
- `src/modules/models/providers/geminiProvider.ts`
- `src/modules/models/errors.ts`

### Interface

`ModelProvider` supports:

- `generateText(input)`
- `generateStructured(input)`
- `embedText(input)`
- optional `streamText(input)`

### Default provider

`loadConfig` defaults to:

- `MODEL_PROVIDER=openai`
- `OPENAI_MODEL=gpt-5`
- `OPENAI_STRUCTURED_MODEL=gpt-5`
- `OPENAI_EMBEDDING_MODEL=text-embedding-3-large`

OpenAI is default. Gemini remains available when `MODEL_PROVIDER=gemini`.

### OpenAIProvider

`OpenAIProvider` uses the OpenAI Responses API.

`generateText`:

- maps messages to Responses API input
- uses `instructions` for system instruction
- skips `temperature` for `gpt-5`/reasoning-style models
- supports optional reasoning effort via metadata

`generateStructured`:

- uses Responses API JSON schema format
- includes strict JSON instruction
- parses output with fallback JSON parser
- retries once if parsing fails

`embedText`:

- uses OpenAI embeddings API
- default model `text-embedding-3-large`

`streamText`:

- requests streaming from Responses API
- yields text deltas as `StreamTextChunk`

### GeminiProvider

Gemini provider still exists and implements the same interface. It supports text generation, structured JSON, embeddings, and streaming if the client exposes stream support.

### Structured JSON fallback

The parser is currently exported from `geminiProvider.ts` as `parseStructuredJson` and reused by OpenAI.

It attempts:

1. raw text parse
2. markdown fence removal
3. balanced JSON object/array extraction from surrounding text

If parsing fails after one retry, it throws `StructuredOutputParseError` with:

- raw text
- raw preview
- provider
- model
- component/runtime
- parse error

Critic and memory update paths catch this and fail open.

## 11. Critic / Verifier

Important files:

- `src/modules/mentor/mentorCriticService.ts`
- `src/modules/mentor/mentorCriticPromptBuilder.ts`
- `src/modules/mentor/mentorRevisionPromptBuilder.ts`
- `src/modules/mentor/mentorCriticTypes.ts`

The critic runs when response mode policy enables it.

It evaluates:

- persona consistency
- specificity
- usefulness
- actionability
- concision
- grounding

Scores are 1-10. Local pass rule requires:

- persona consistency >= 7
- specificity >= 7
- usefulness >= 7
- actionability >= 7
- concision >= 6
- grounding >= 6
- no critical issue

The critic also applies local anti-invention and conversational-style guards. It can fail a response if it introduces unsupported business specifics such as:

- invented ICP
- GTM plan
- pricing
- customer segment
- wedge
- pilot
- fundraising plan
- product direction
- business metrics
- polluted support/Zendesk-style examples

If the critic fails:

- runtime calls `MentorRevisionPromptBuilder`
- one revision attempt only
- no infinite loops

If the critic itself fails:

- status becomes `failed_open`
- draft response is used
- chat does not crash

Critic status appears in:

- debug runtime trace
- debug output
- assistant message metadata

## 12. Memory Writeback

Runtime memory writeback happens after the assistant response is generated and saved.

Default:

- enabled for deep founder modes
- skipped for presence, casual, and simple concept modes unless policy changes

Current primary service:

`MemoryDocumentUpdateService`

Flow:

```text
latest user + assistant messages
-> current memory documents
-> deterministic identity onboarding check
-> model structured update if needed
-> update memory_documents
-> create memory_document_versions
-> create memory_update_logs
-> attach summary to assistant metadata_json
```

Assistant metadata key:

- `memory_document_writeback`

It includes:

- status
- memory types considered
- memory types updated
- updated document ids
- version ids
- log id
- error/warning if failed open

If the memory update fails:

- chat still returns normally
- memory log status is `failed_open`

Legacy row-level `MemoryExtractionService` still exists. Runtime only uses it if the memory document service is not available.

## 13. Streaming Behavior

Streaming is implemented.

Backend endpoint:

`POST /api/chat/stream`

File:

`src/modules/mentor/mentorApi.ts`

Backend streaming flow:

1. Parse JSON request.
2. Call `MentorRuntimeService.handleUserMessageStream`.
3. Emit SSE `trace` events for safe runtime steps.
4. Emit SSE `token` events as model text arrives.
5. After stream completes, run critic/memory according to policy.
6. Save final assistant message.
7. Emit SSE `final` event with the normal chat response payload.

Frontend streaming flow:

`src/ui/appShell.ts`

1. Discuss form calls `/api/chat/stream`.
2. Blinking dot/activity text appears until first token.
3. Tokens append into a temporary assistant message.
4. Final event updates the assistant content with saved final response.
5. If streaming fails, UI falls back to `/api/chat`.

Thinking indicator:

- UI currently uses rotating local statuses:
  - Understanding intent...
  - Loading relevant context...
  - Thinking...
  - Checking response...
  - Updating memory...

The backend emits trace events, but the current UI does not visibly map those trace events into the activity line. It uses the local rotation.

Segment behavior:

- Model may emit `<segment_break>`.
- UI splits it into up to three visual assistant bubbles.
- DB stores one assistant message with original full content.
- The delimiter is hidden in rendering.

Important caveat:

In streaming deep mode, the user may first see the draft response stream. If the critic revises the draft afterward, the final event can replace the visible response with the revised text. This is functionally correct but can feel like the answer changes after completion.

## 14. Database Schema Summary

### `sources`

Purpose:

- Stores Sam/Sama source records, essays, YouTube transcripts, metadata, and imported full text.

Key fields:

- `persona_id`
- `title`
- `url`
- `source_type`
- `topic_tags`
- `include_in_corpus`
- `main_text`
- `raw_metadata_json`

Written by:

- source metadata importer
- local text source importer
- seed scripts

Read by:

- source APIs
- knowledge-base verifier
- source context selector

### `source_documents`

Purpose:

- Stores processed document text tied to `sources`.

Key fields:

- `source_id`
- `content_type`
- `raw_text`
- `cleaned_text`
- `status`

Written by:

- document ingestion service

Read by:

- document/chunk tooling and persona generation repository paths

Current chat source retrieval does not primarily use this table.

### `document_chunks`

Purpose:

- Stores paragraph-aware chunks and optional embedding JSON.

Key fields:

- `source_document_id`
- `chunk_index`
- `text`
- `token_count_estimate`
- `embedding_model`
- `embedding_json`

Written by:

- document ingestion/chunking service

Read by:

- persona source selector/generation code

Current chat source grounding uses `sources.main_text` excerpts instead.

### `persona_files`

Purpose:

- Stores generated/imported Sama persona markdown files.

Key fields:

- `persona_id`
- `slug`
- `title`
- `category`
- `main_text`
- `content_markdown`
- `is_foundational`

Written by:

- persona file importer
- persona generation service
- seed scripts

Read by:

- persona context selector
- mentor prompt builder
- persona APIs

### `conversations`

Purpose:

- Stores chat sessions.

Key fields:

- `id`
- `title`
- `metadata_json`
- timestamps

Written by:

- mentor runtime
- proactive engine

Read by:

- runtime
- chat verification CLI
- UI continuity

### `messages`

Purpose:

- Stores user/assistant/system/tool messages.

Key fields:

- `conversation_id`
- `role`
- `content`
- `metadata_json`
- `created_at`

Written by:

- mentor runtime
- proactive engine

Read by:

- conversation selector
- chat verification
- memory update service

### `memory_documents`

Purpose:

- Stores the four living markdown memory documents.

Key fields:

- `owner_id`
- `memory_type`
- `slug`
- `title`
- `main_text`
- `status`

Written by:

- memory docs init
- memory document update service

Read by:

- context engine
- memory docs CLI
- memory document update service

### `memory_document_versions`

Purpose:

- Stores version history for memory docs.

Key fields:

- `memory_document_id`
- `version_number`
- `main_text`
- `change_summary`
- `source_conversation_id`
- `source_message_ids`

Written by:

- memory document service on every update

Read by:

- memory docs verification/show/update tooling

### `memory_update_logs`

Purpose:

- Logs memory document update attempts.

Key fields:

- `conversation_id`
- `status`
- `memory_types_considered`
- `memory_types_updated`
- `update_summary`
- `error_message`
- `raw_model_output`
- `metadata_json`

Written by:

- memory document update service

Read by:

- memory verification tooling

### `user_memory`

Purpose:

- Legacy row-level memory.

Written by:

- legacy memory extraction service
- memory API

Read by:

- legacy memory API
- Today/Cosmic Q UI
- proactive context builder
- fallback memory selector path

### `commitments`

Purpose:

- Tracks founder commitments.

Written by:

- legacy memory extraction/commitment helpers
- seed scripts

Read by:

- context engine
- scheduler
- Today UI
- proactive context

### `decisions`

Purpose:

- Tracks founder/startup decisions.

Written by:

- legacy memory extraction/decision helpers
- seed scripts

Read by:

- context engine
- proactive context
- APIs

## 15. Debugging and Verification Tools

Useful commands:

```bash
npm run db:check
```

Shows DB name, whether `sources` exists, columns, indexes, and required-column status.

```bash
npm run kb:verify
```

Checks source counts, persona files, and retrieval sanity queries.

```bash
npm run agent:trace -- --message="Should I raise now?" --debug --no-model
```

Builds context and prompt without model call. Shows:

- selected provider/model
- intent
- foundational persona files
- relevant persona files
- memory documents
- source excerpts
- prompt word count
- budget report

```bash
npm run mentor:chat -- --message="Should I raise now?" --debug
```

Runs the real mentor runtime and prints:

- conversation id
- user message id
- assistant message id
- response
- context summary
- runtime trace
- critic status
- memory writeback status

```bash
npm run chat:latest
```

Lists the latest conversations.

```bash
npm run chat:verify -- --conversation-id=<uuid>
```

Shows all messages in a conversation and metadata previews.

```bash
npm run memory-docs:verify
```

Verifies the four memory documents.

```bash
npm run memory-docs:show -- --type=current_working
```

Prints one memory document.

```bash
npm run memory-docs:update-test -- --conversation-id=<uuid>
```

Runs memory document writeback against a conversation.

```bash
npm run runtime:smoke -- --no-model
```

Runs a mocked end-to-end persistence and memory writeback smoke test.

## 16. Current Architectural Weaknesses

Blunt version:

1. There are two classifiers that can disagree.
   - `ResponseModeResolver` controls runtime path and style.
   - `IntentClassifier` controls context retrieval.
   - This is workable but easy to drift. Self-knowledge and identity onboarding are response modes, while context intent may remain `generic`.

2. Source retrieval is primitive.
   - Chat source grounding searches `sources.main_text` with simple `ILIKE` terms.
   - It does not use `document_chunks`, embeddings, or PostgreSQL full-text ranking.
   - The `kb:verify` output shows that broad queries can match tangential sources.

3. Persona retrieval is better than before, but still first-N truncation.
   - Budgeting truncates persona files by first words, not by relevant sections.
   - Important evidence later in a persona file can be cut off.

4. Combined master is excluded in runtime, but still appears in generic DB keyword sanity checks.
   - This is not a runtime bug, but it can confuse verification output.

5. Proactive engine still reads legacy row-level `user_memory`.
   - The main chat runtime uses four memory documents.
   - Proactive context builder uses `listActiveMemory`.
   - This can make proactive messages less aligned with the new memory architecture.

6. UI memory panels also use legacy row-level memory.
   - Runtime memory truth is `memory_documents`.
   - UI Today/Cosmic Q panels currently pull `user_memory`.
   - The interface may not reflect what the mentor is actually using.

7. Streaming can show a draft before critic revision.
   - If the critic revises after streaming, the final event replaces the displayed content.
   - This avoids blocking first token, but can feel like the answer changed after finishing.

8. Critic fail-open is necessary but imperfect.
   - If critic structured output fails, the draft ships.
   - That preserves uptime but can let weak answers through.

9. No auth.
   - Fine for local testing.
   - Not safe for internet exposure.

10. Legacy systems remain in parallel.
   - `user_memory`, `source_documents/document_chunks`, generated persona flows, direct `sources.main_text` retrieval, and memory documents all coexist.
   - This gives flexibility, but also makes it harder to reason about which layer is primary.

## 17. Recommended Next Improvements

Top five, in priority order:

### 1. Unify routing intent and response mode

What to fix:

- Merge or explicitly bridge `ResponseModeResolver` and `IntentClassifier`.
- Produce one routing object used by both runtime style and context retrieval.

Why it matters:

- Prevents "mode says self-knowledge, context says generic" drift.
- Makes debugging easier.

Likely files:

- `src/modules/mentor/responseModeResolver.ts`
- `src/modules/context/intentClassifier.ts`
- `src/modules/context/contextEngine.ts`
- `src/modules/mentor/mentorRuntimeService.ts`

Risk:

- Medium. It touches routing but not DB.

### 2. Replace source `ILIKE` retrieval with chunk-level retrieval

What to fix:

- Use `document_chunks` or create source excerpts/chunks from `sources.main_text`.
- Add PostgreSQL full-text ranking first; vector search later.

Why it matters:

- Source-grounded answers are only as good as retrieval.
- Current retrieval can pull irrelevant text for broad queries.

Likely files:

- `src/db/repositories/contextSourceChunks.ts`
- `src/modules/context/sourceContextSelector.ts`
- `src/modules/sources/sourceDocumentChunker.ts`
- `src/modules/sources/sourceDocumentService.ts`

Risk:

- Medium-high if migrating existing source text into chunks.

### 3. Make memory documents visible and primary everywhere

What to fix:

- Update Today/Cosmic Q UI and proactive context to read `memory_documents`.
- Keep `user_memory` only as legacy or explicit secondary data.

Why it matters:

- The user should see and edit the same memory the agent uses.

Likely files:

- `src/modules/proactive/proactiveContextBuilder.ts`
- `src/modules/api/minimalApi.ts`
- `src/ui/appShell.ts`
- `src/ui/lib/api.ts`
- `src/modules/memoryDocuments/*`

Risk:

- Medium.

### 4. Improve context budgeting by relevance sections, not first words

What to fix:

- For persona files and memory docs, extract relevant sections rather than truncating the beginning.
- Add section headings and keyword matching before budget truncation.

Why it matters:

- Current truncation may omit the exact rule needed for an intent.

Likely files:

- `src/modules/context/contextBudget.ts`
- `src/modules/context/personaContextSelector.ts`
- `src/modules/context/memoryContextSelector.ts`
- `src/modules/mentor/mentorPromptBuilder.ts`

Risk:

- Low-medium.

### 5. Make streaming final-response aware

What to fix:

- Decide per mode whether to stream draft directly, skip critic, or hold final answer until critic completes.
- Alternatively stream a short "thinking" preamble and only stream post-critic final response for high-risk modes.

Why it matters:

- Avoids the UI replacing a streamed answer after revision.
- Keeps conversational speed while preserving quality.

Likely files:

- `src/modules/mentor/mentorRuntimeService.ts`
- `src/modules/mentor/mentorApi.ts`
- `src/ui/appShell.ts`
- `src/ui/lib/api.ts`

Risk:

- Medium.

## Inspection Results Used

Commands run during inspection:

```bash
npm run db:check
npm run db:verify:persona-files
npm run memory-docs:verify
npm run kb:verify
npm run agent:trace -- --message="Should I raise now?" --debug --no-model
npm run agent:trace -- --message="According to Sam's public thinking, what would he say about ambition?" --debug --no-model
npm run agent:trace -- --message="Do you know me?" --debug --no-model
```

Key observed results:

- DB name: `cosmicq`
- `sources` table exists
- 172 Sama sources
- 17 Sama persona files
- 4 memory documents ready
- OpenAI selected as default provider
- GPT-5 selected as default model and structured model
- `Should I raise now?` loads 5 foundational files, 1 fundraising file, and 3 memory docs
- Source-grounded ambition query loads 5 source excerpts
- `Do you know me?` loads personal/founder/current memory docs through self-query detection
