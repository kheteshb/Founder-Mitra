# Sama Mentor

Sama Mentor is a personal founder-mentor system for building and operating Cosmic Q with sharper judgment, better memory, and a consistent founder-mentor voice. It will eventually combine source-grounded persona files, user and startup memory, decision tracking, a context engine, a model provider layer, and a minimal working UI.

## Step 14 Status

This repository now contains the Step 0 TypeScript foundation, the Step 1 PostgreSQL database layer, the Step 2 model provider abstraction, the Step 3 source metadata import system, the Step 4 local source document processing flow, the Step 5 source-grounded persona file generation infrastructure, the Step 6 user/Cosmic Q memory system, the Step 7 Context Engine, the Step 8 Sama Mentor Runtime, the Step 9 Critic / Verifier pass, the Step 10 controlled memory writeback, the Step 11 Proactive Mentor Engine, the Step 12 Minimal UI, the Step 13 Evaluation Suite, and the Step 14 Proactive Scheduler.

Still intentionally absent: webpage scraping, YouTube transcript fetching, voice, notification delivery, and complex scheduler infrastructure.

## Planned Architecture Layers

1. Source System: stores and prepares interviews, essays, lectures, transcripts, and articles.
2. Persona System: creates and maintains source-grounded mentor persona markdown files.
3. User Memory System: stores durable founder preferences, patterns, facts, and reflections.
4. Cosmic Q Memory: stores startup strategy, product, market, team, and operating context.
5. Context Engine: selects relevant source, persona, memory, and startup context for each interaction.
6. Mentor Runtime: coordinates conversations, decisions, commitments, and mentor behavior.
7. Model Provider Layer: isolates OpenAI GPT-5, legacy Gemini, and future model providers behind a clean boundary.
8. Proactive Engine: handles reminders, follow-ups, nudges, and scheduled reviews.
9. Minimal UI: provides Talk, Today, Cosmic Q, Memory, and Sources views.
10. Evaluation Suite: tests whether mentor responses are direct, useful, grounded, specific, and action-oriented.
11. Proactive Scheduler: runs proactive mentor jobs from cron-friendly commands with duplicate protection.

## Folder Structure

```text
src/
  app.ts                         Minimal HTTP app factory with health endpoint.
  server.ts                      Runtime entrypoint. Starts the server only.
  config/
    env.ts                       Environment loading and service-scoped validation.
  core/
    errors.ts                    Shared error types.
    types.ts                     Shared foundational types.
  db/
    client.ts                    PostgreSQL pool creation and connection helpers.
    index.ts                     Database exports.
    migrate.ts                   Migration CLI entrypoint.
    migrations.ts                Migration runner.
    seed.ts                      Sample seed data script.
    migrations/                  SQL up/down migrations.
    repositories/                Domain-specific DB access functions.
  modules/
    api/                         Thin HTTP handlers for UI-facing API endpoints.
    context/                     Context bundle assembly, intent classification, selectors, budget, CLI.
    conversations/               Future conversation orchestration module.
    evals/                       Eval cases, rubric, scorer, runner, reports, and CLI.
    memory/                      User/Cosmic Q memory CRUD, extraction, dedupe, CLI.
    mentor/                      Mentor runtime, critic/verifier, prompt builders, API endpoint, CLI.
    models/                      Provider interface, OpenAI/Gemini providers, smoke test script.
    persona/                     Persona categories, source selection, prompts, generation CLI.
    proactive/                   Proactive mentor message generation, context builder, prompt builder, CLI.
    scheduler/                   Cron-friendly proactive scheduler config, service, runner, and CLI.
    sources/                     Source import, document cleaning, chunking, and CLI flows.
  scripts/                       Future maintenance/import scripts.
  ui/                            Minimal server-served UI shell, views, CSS/JS, and API client.
tests/                           Node test runner tests.
```

## Environment

Copy `.env.example` to `.env` and set `DATABASE_URL` before running migrations or seed data.

```env
DATABASE_URL=postgres://postgres:postgres@localhost:5432/sama_mentor
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/sama_mentor_test
MODEL_PROVIDER=openai
MODEL_TIMEOUT_MS=60000
OPENAI_API_KEY=
OPENAI_MODEL=gpt-5
OPENAI_STRUCTURED_MODEL=gpt-5
OPENAI_EMBEDDING_MODEL=text-embedding-3-large
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
GEMINI_EMBEDDING_MODEL=text-embedding-004
NODE_ENV=development
PORT=3000
```

Normal app imports and normal tests do not require `OPENAI_API_KEY` or `GEMINI_API_KEY`. The selected provider throws a clear missing-key error only when a model call is actually made. Never commit real API keys; keep them in `.env.local` or your shell environment.

## Run Locally

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Open the minimal UI:

```bash
open http://localhost:3000/
```

Health check:

```bash
curl http://localhost:3000/health
```

Expected response:

```json
{
  "status": "ok",
  "service": "sama-mentor"
}
```

## Database Commands

Set `DATABASE_URL` in `.env` or `.env.local` before running database commands:

```env
DATABASE_URL=postgres://user:password@host:5432/database
```

Check the current database and `sources` table shape without exposing secrets:

```bash
npm run db:check
```

Run migrations:

```bash
npm run db:migrate
```

Roll back the latest migration:

```bash
npm run db:rollback
```

Insert sample local seed data:

```bash
npm run db:seed
```

The seed script runs migrations first, then inserts fake/sample data for sources, persona files, memory, conversations, messages, commitments, and decisions.

Verify the `sources` repository end to end with a temporary insert/read/update/delete:

```bash
npm run db:verify:sources
```

Insert one sample source only if it does not already exist:

```bash
npm run db:seed:sources
```

## Database Tables

- `sources`: Sam Altman-related source links, metadata, persona ownership, optional main text, and corpus inclusion fields.
- `source_documents`: full processed source content.
- `document_chunks`: retrieval chunks with JSON embedding placeholder storage.
- `persona_files`: generated Sama persona markdown files.
- `user_memory`: user, founder, Cosmic Q, decision, and commitment memory records.
- `conversations`: chat sessions.
- `messages`: chat messages in a conversation.
- `commitments`: founder commitments and follow-through status.
- `decisions`: important founder/startup decisions and outcomes.
- `schema_migrations`: local migration bookkeeping.

Embeddings are intentionally stored as `embedding_json` for now. `pgvector` is not required in Step 1 and can be introduced through a later migration.

The `sources` table is the source-storage table for imported Sam/Sama material. Persona markdown storage remains in `persona_files`; this task does not introduce any new persona `.md` table.

## Source Metadata Import

Step 3 imports source metadata only. It does not scrape webpages, fetch transcripts, process source documents, generate embeddings, or call Gemini.

Run an import:

```bash
npm run import:sources -- path/to/sources.json
npm run import:sources -- path/to/sources.csv
```

Dry-run without writing to the database:

```bash
npm run import:sources -- path/to/sources.json --dry-run
```

Update existing records instead of skipping duplicates:

```bash
npm run import:sources -- path/to/sources.json --update-existing
```

Non-dry-run imports require `DATABASE_URL` and expect migrations to have already been run.

### JSON Format

JSON input can be an array, an object with a `sources` array, or an object with a `data` array:

```json
{
  "sources": [
    {
      "title": "Example Sam Altman Interview",
      "url": "https://example.com/interview",
      "source_name": "Example Podcast",
      "author_or_host": "Sample Host",
      "source_type": "interview",
      "primary_or_secondary": "primary",
      "transcript_available": "yes",
      "topic_tags": ["startups", "leadership"],
      "relevance_score": 8,
      "include_in_corpus": "yes"
    }
  ]
}
```

### CSV Format

CSV input should use a header row. Example:

```csv
title,url,source_name,author_or_host,source_type,primary_or_secondary,transcript_available,topic_tags,relevance_score,include_in_corpus
"Example Essay","https://example.com/essay","Example Blog","Sam Altman","essay","primary","true","ambition, founders",8,"yes"
```

Required fields:

- `title`
- `url`

Optional fields:

- `source_name`
- `author_or_host`
- `published_at`
- `source_type`
- `primary_or_secondary`
- `transcript_available`
- `transcript_url`
- `video_audio_url`
- `approximate_length`
- `topic_tags`
- `relevance_score`
- `include_in_corpus`
- `inclusion_reason`
- `raw_metadata_json`

Validation and normalization:

- `title` must be non-empty.
- `url` must be a valid `http` or `https` URL.
- URLs are trimmed, safe trailing path slashes are removed, and common tracking params such as `utm_source`, `utm_medium`, and `utm_campaign` are removed.
- `relevance_score`, when present, must be an integer from `1` to `10`.
- `primary_or_secondary`, when present, must be `primary`, `secondary`, or `unknown`.
- `include_in_corpus`, when present, must be `yes`, `maybe`, or `no`.
- `transcript_available` accepts `yes/no`, `true/false`, `y/n`, and `1/0`.
- `topic_tags` accepts an array, comma-separated string, semicolon-separated string, or empty value.
- `raw_metadata_json` must be a JSON object when provided.

Duplicate behavior:

- Deduplication uses the normalized canonical URL.
- Duplicate URLs already in the database are skipped by default.
- Duplicate URLs within the same import file are skipped after the first occurrence.
- `--update-existing` updates existing database rows instead of skipping them.

Each import prints a report with file path, input type, total rows, valid rows, inserted count, updated count, skipped duplicates, invalid rows, and errors.

## Local Text Source Import

Local `.txt` files can be imported directly into the existing `sources` table with full text stored in `main_text`. This does not create `source_documents`, chunks, persona files, or embeddings.

Dry-run a folder import:

```bash
npm run import:text-sources -- "/Users/cosmicq/Documents/My Projects/Sources" --persona-id=sama --source-type=essay --dry-run
```

Run the import:

```bash
npm run import:text-sources -- "/Users/cosmicq/Documents/My Projects/Sources" --persona-id=sama --source-type=essay
```

Diagnose existing local text rows:

```bash
npm run db:diagnose:source-text
```

Backfill `sources.main_text` from the recorded `raw_metadata_json.original_file_path` without creating duplicate rows:

```bash
npm run backfill:source-main-text -- "/Users/cosmicq/Documents/My Projects/Sources" --dry-run
npm run backfill:source-main-text -- "/Users/cosmicq/Documents/My Projects/Sources"
```

Verify sampled local text rows exactly match their source files:

```bash
npm run db:verify:source-text
```

Behavior:

- Recursively finds `.txt` files and ignores non-text files.
- Derives readable titles from filenames, for example `how-to-be-successful.txt` becomes `How To Be Successful`.
- Stores `persona_id`, `title`, `source_type`, `primary_or_secondary=primary`, `include_in_corpus=yes`, `main_text`, empty `topic_tags`, and local file metadata.
- Stores the full UTF-8 file body exactly in `sources.main_text`; it does not store the path, title, or a truncated preview as the body.
- Stores `original_file_path`, `file_name`, `file_size_bytes`, `imported_from=local_txt`, `content_hash`, and `imported_at` in `raw_metadata_json`.
- If a matching sidecar JSON file exists, such as `example.txt` plus `example.json`, it may provide `title`, `url`, `source_name`, `author_or_host`, `published_at`, `topic_tags`, `relevance_score`, `transcript_url`, and `video_audio_url`.
- Deduplicates first by `raw_metadata_json.content_hash`, then by `persona_id + title + source_type`.
- Skips duplicates by default. Use `--update-existing` to update matching rows.
- Prints totals for files found, valid files, inserted/updated rows, skipped duplicates, invalid files, imported characters, and post-run source counts.

## Source Document Processing

Step 4 attaches local `.txt` or `.md` content to an existing `sources.id`. It cleans the text conservatively, stores a `source_documents` row, and creates ordered `document_chunks` rows.

Add a document:

```bash
npm run add:document -- --source-id=<uuid> --file=./data/transcripts/example.txt --type=transcript
```

Dry-run without writing to the database:

```bash
npm run add:document -- --source-id=<uuid> --file=./data/transcripts/example.txt --type=transcript --dry-run
```

Customize chunking:

```bash
npm run add:document -- --source-id=<uuid> --file=./data/essays/example.md --type=essay --target-words=1000 --overlap-words=100
```

Generate embeddings for chunks:

```bash
npm run add:document -- --source-id=<uuid> --file=./data/transcripts/example.txt --type=transcript --embed
```

Accepted content types:

- `transcript`
- `blog`
- `essay`
- `article`
- `notes`
- `other`

Cleaning behavior:

- Normalizes line endings.
- Trims leading/trailing whitespace.
- Collapses repeated spaces and excessive blank lines.
- Preserves paragraph boundaries.
- Removes isolated `[Music]` and `[Applause]` lines.
- Removes timestamp-only lines like `00:12` and `01:23:45`.
- Keeps speaker names and does not summarize or rewrite meaning.

Chunking behavior:

- Paragraph-aware chunks with a default target of `1000` words and `100` words of overlap.
- Avoids splitting inside paragraphs when possible.
- Splits very long paragraphs by words when necessary.
- Preserves chunk order with `chunk_index`.
- Stores rough token estimates and metadata including `source_id`, `content_type`, `chunking_strategy`, `character_count`, and `word_count`.

Embedding behavior:

- `--embed` uses the Step 2 `ModelProvider.embedText` path.
- Embeddings are stored in `document_chunks.embedding_json` with `embedding_model`.
- If one chunk embedding fails, the chunk remains stored and the failure appears in the CLI report.
- Dry-run never calls embeddings, even if `--embed` is provided.

Current limitations:

- No webpage scraping.
- No YouTube transcript fetching.
- No source summarization.
- No vector search yet. Embeddings are stored as JSON placeholders; `pgvector` can be added later.

## Persona File Generation

Step 5 generates structured, source-grounded Sama persona markdown files from existing `document_chunks`, then stores them in `persona_files`.

Import existing local persona markdown files without generating new ones:

```bash
npm run import:persona-files -- "/Users/cosmicq/Documents/My Projects/Founder Mitra/sam_altman_persona_files" --persona-id=sama --dry-run
npm run import:persona-files -- "/Users/cosmicq/Documents/My Projects/Founder Mitra/sam_altman_persona_files" --persona-id=sama
```

Update existing rows with matching slugs only when explicitly requested:

```bash
npm run import:persona-files -- "/Users/cosmicq/Documents/My Projects/Founder Mitra/sam_altman_persona_files" --persona-id=sama --update-existing
```

Verify imported persona markdown rows:

```bash
npm run db:verify:persona-files
```

Local persona markdown import behavior:

- Recursively scans `.md` files.
- Stores the full markdown body in `persona_files.main_text`.
- Mirrors the body to `content_markdown` for compatibility with generated persona code.
- Derives stable `slug` values from filenames.
- Infers retrieval-friendly titles, categories, and foundational flags from filenames.
- Stores `original_file_path`, `file_name`, `file_size_bytes`, `content_hash`, `imported_from=local_persona_md`, `imported_at`, and `detected_category` in `raw_metadata_json`.
- Deduplicates by `slug` and `content_hash`.
- Skips existing rows by default; `--update-existing` updates only matching slugs.

Generate one persona category:

```bash
npm run generate:persona -- --category=sama_ambition
```

Dry-run one category:

```bash
npm run generate:persona -- --category=sama_ambition --dry-run
```

Overwrite an existing persona file:

```bash
npm run generate:persona -- --category=sama_ambition --overwrite
```

Generate every configured category one by one:

```bash
npm run generate:persona -- --all
npm run generate:persona -- --all --dry-run
```

If one category fails during `--all`, the CLI continues with the remaining categories and reports failures at the end.

Persona categories:

- `sama_foundational`
- `sama_worldview`
- `sama_startup_judgment`
- `sama_founder_advice`
- `sama_ambition`
- `sama_team_talent`
- `sama_product`
- `sama_fundraising`
- `sama_communication_style`
- `sama_contradictions`
- `sama_situation_responses`

Generated markdown is required to include:

- `# Title`
- `## Purpose`
- `## Core Claims`
- `## Behavioral Patterns`
- `## Do Rules`
- `## Don't Rules`
- `## Situation Triggers`
- `## Contradictions / Tensions`
- `## Source Evidence`
- `## Confidence Notes`

Source selection is currently simple and inspectable:

- Prefers `include_in_corpus = yes`.
- Prefers higher `relevance_score`.
- Prefers category topic tag matches.
- Prefers configured source types.
- Includes primary and secondary sources when selected.
- Limits chunks per source so one source cannot dominate.

Current limitations:

- No final mentor runtime yet.
- No context engine yet.
- Source selection is SQL/tag/scoring based, not vector search.
- Persona generation uses existing chunks only and does not scrape, fetch, summarize, or extract memory.

## User Memory System

Step 6 adds long-term memory for the founder/user and Cosmic Q. It is not wired into the final mentor runtime yet.

Memory categories:

- `personal_character`: nature, likes/dislikes, attitude, emotional patterns, communication preference.
- `founder_character`: strengths, weaknesses, ambition, beliefs, worldview, working style, problem-solving style, blind spots.
- `current_state`: current work, bottlenecks, emotional/focus state, current priorities.
- `cosmicq_company`: Cosmic Q vision, product, users, team, market, investors, positioning, strategy, roadmap.
- `decision`: important founder/startup decisions, reasoning, advice, status/outcome.
- `commitment`: promises/actions, due dates when available, status.
- `blindspot`: repeated avoidance, weak patterns, recurring founder mistakes.
- `preference`: response style, working preference, product taste.
- `belief`: durable beliefs about startups, AI, learning, Cosmic Q, ambition, and related topics.

Memory service capabilities:

- Create, update, get, and mark memory outdated.
- List active memory and memory by type.
- Simple text search over title/content with type/status filters.
- Build a compact memory summary for future context use.

Run extraction from a conversation in the database:

```bash
npm run memory:extract -- --conversation-id=<uuid>
```

Run extraction from a JSON fixture/file:

```bash
npm run memory:extract -- --file=./tests/fixtures/conversation-sample.json
```

The command defaults to dry-run. To write memory:

```bash
npm run memory:extract -- --file=./tests/fixtures/conversation-sample.json --apply
```

You can also pass `--dry-run` explicitly. Dry-run extracts and reports candidates but does not create or update memory.

Extraction behavior:

- Uses `ModelProvider.generateStructured`.
- Extracts only durable, useful founder/product/company memory.
- Avoids trivial temporary emotions and random chat noise.
- Stores explicit commitments, important decisions, Cosmic Q facts, and meaningful founder patterns.
- Marks uncertain candidates as `needs_review`.
- Prefers updating existing memory over duplicate creation.

Deduplication behavior:

- Detects exact title duplicates.
- Detects simple similar title/content overlap.
- Same `memory_type` increases duplicate weight.
- Suggests update instead of create for duplicates.
- Marks cross-type conflicts as `needs_review`.
- Never deletes old memory automatically.

Commitment and decision candidates:

- A `commitment` candidate creates a `user_memory` record and a `commitments` row when applied.
- A `decision` candidate creates a `user_memory` record and a `decisions` row when applied.

Current limitations:

- Not wired into the mentor runtime yet.
- No proactive follow-up engine.
- Search is simple text matching, not vector memory.
- Extraction quality depends on the configured model provider.

## Context Engine

Step 7 builds context assembly only. It does not generate the final mentor response.

The Context Engine accepts:

- `user_message`
- optional `conversation_id`
- optional `debug`
- optional `include_sources`

It returns a structured `ContextBundle` containing:

- `intent`
- `core_system_identity`
- `foundational_persona_files`
- `relevant_persona_files`
- `relevant_user_memories`
- `cosmicq_context`
- `active_commitments`
- `recent_decisions`
- `recent_conversation_messages`
- `relevant_source_chunks`
- `response_rules`
- `budget_report`
- optional `debug_info`

Intent classification is rule-based for now. Allowed intents:

- `decision`
- `strategy`
- `execution`
- `emotional_reset`
- `fundraising`
- `product`
- `hiring`
- `ambition`
- `focus`
- `weekly_review`
- `memory_review`
- `source_grounding`
- `generic`

Build a context bundle from the CLI:

```bash
npm run context:build -- --message="Should I raise now?"
```

Include recent conversation messages:

```bash
npm run context:build -- --message="Should I raise now?" --conversation-id=<uuid>
```

Print the full bundle:

```bash
npm run context:build -- --message="According to Sam, what should I do about ambition?" --debug
```

Force original source chunks into the bundle:

```bash
npm run context:build -- --message="What would Sam say about fundraising?" --include-sources
```

Persona selection behavior:

- Foundational persona files are always included.
- If no foundational persona files exist, a safe fallback summary is included.
- Extra persona files are selected by intent.
- For example, `fundraising` selects `sama_fundraising`, `sama_founder_advice`, and `sama_communication_style`.
- Duplicate persona files are avoided when a file is already foundational.

Memory selection behavior:

- Always considers active `current_state`, `founder_character`, and `cosmicq_company` memory.
- Keeps Cosmic Q memory separate in `cosmicq_context`.
- Uses intent-specific memory types for fundraising, product, strategy, emotional reset, execution, focus, and memory review.
- Pulls open commitments and recent decisions from their dedicated tables.
- Filters to active memory and ranks by type relevance, text match, importance, and recency.

Source chunk behavior:

- Original source chunks are included only for `source_grounding`, explicit source requests, `--include-sources`, or debug mode.
- Search is simple SQL/text matching over chunk text and source metadata.
- Source chunks are capped aggressively because persona files should carry most routine mentor guidance.

Budget behavior:

- Default context budget is about `6000` words.
- Core identity is preserved.
- Lower-priority sections are dropped before higher-priority context.
- The budget report shows included item counts, approximate words, truncation, and dropped item counts.

Current limitations:

- Context assembly itself does not generate responses.
- Context assembly itself does not write memory.
- No vector retrieval.
- No model-based intent classifier by default.
- No UI.

## Mentor Runtime

Step 8 added the first working "Talk to Sama" backend behavior. Step 9 added a quality-control pass before the response is returned. Step 10 adds controlled memory writeback after the final response is saved.

Runtime flow:

1. Validate the user message.
2. Create a conversation if `conversation_id` is missing.
3. Save the user message.
4. Build a `ContextBundle` with the Context Engine.
5. Build the final mentor prompt.
6. Call `ModelProvider.generateText` to create a draft response.
7. Run the Critic / Verifier pass unless disabled.
8. If the critic passes, use the draft response.
9. If the critic fails, revise once and only once.
10. Save the final assistant response.
11. Run controlled memory writeback unless disabled.
12. Return the final response, intent, and compact context summary.

Run from the CLI:

```bash
npm run mentor:chat -- --message="Should I raise now?"
```

Continue an existing conversation:

```bash
npm run mentor:chat -- --conversation-id=<uuid> --message="Review my positioning"
```

Include context summary details:

```bash
npm run mentor:chat -- --message="Should I raise now?" --debug
```

Skip the critic for local debugging:

```bash
npm run mentor:chat -- --message="Should I raise now?" --no-critic
```

Skip memory writeback for local debugging:

```bash
npm run mentor:chat -- --message="Should I raise now?" --no-memory-writeback
```

HTTP endpoint:

```bash
curl -X POST http://localhost:3000/api/chat \
  -H "content-type: application/json" \
  -d '{"message":"Should I raise now?","debug":false}'
```

Request body:

```json
{
  "conversation_id": "optional uuid",
  "message": "Should I raise now?",
  "debug": false,
  "runCritic": true,
  "memoryWriteback": true
}
```

Response body:

```json
{
  "conversation_id": "...",
  "response": "...",
  "intent": {
    "primary_intent": "fundraising"
  },
  "context_summary": {
    "primary_intent": "fundraising",
    "cosmicq_memory_count": 1,
    "active_commitment_count": 2
  }
}
```

`runCritic` defaults to `true`. Set it to `false` to skip the verifier for debugging. `memoryWriteback` also defaults to `true`; set it to `false` to skip memory extraction/writeback. When `debug=true`, the API includes `debug_info`. Normal responses expose only a compact `context_summary`, not the full `ContextBundle`, critic details, or memory writeback report.

Prompt builder behavior:

- Includes core identity from the Context Engine.
- Includes foundational and relevant Sama persona files.
- Includes selected user/founder memory.
- Includes separate Cosmic Q context.
- Includes open commitments and recent decisions.
- Includes recent conversation messages.
- Includes source chunks only when the Context Engine selected them.
- Includes default and intent-specific response rules.
- Does not include debug metadata in the normal prompt.

Response behavior:

- Direct and concise by default.
- Challenges weak thinking and avoidance.
- Uses Cosmic Q and founder memory when relevant.
- Avoids generic motivation and long essays unless asked.
- Usually ends with a concrete next move.
- Adapts behavior for decision, strategy, execution/focus, emotional reset, fundraising, product, hiring, ambition, and source-grounded requests.

Current limitations:

- No hidden multi-agent orchestration.
- No voice interface.
- No push notifications or scheduled delivery.

## Critic / Verifier Pass

The critic exists to catch weak mentor responses before they reach the founder. It is model-based, but the runtime also enforces local pass/fail rules so the model cannot mark a low-scoring response as passing.

The critic scores six dimensions from `1` to `10`:

- `persona_consistency`: direct, high-agency, challenging, aligned with selected Sama persona files.
- `specificity`: uses user and Cosmic Q context when relevant instead of generic founder advice.
- `usefulness`: helps the founder make progress and clarifies the problem or decision.
- `actionability`: gives a concrete next move and reduces ambiguity.
- `concision`: avoids rambling and over-explaining.
- `grounding`: avoids unsupported claims and respects source chunks when present.

Pass rule:

- `persona_consistency >= 7`
- `specificity >= 7`
- `usefulness >= 7`
- `actionability >= 7`
- `concision >= 6`
- `grounding >= 6`
- no critical issue in the critic issues list

If the critic passes, the draft response is saved and returned. If it fails, the runtime builds a revision prompt with the original user message, `ContextBundle`, draft response, critic issues, and suggested revision direction. It then calls `ModelProvider.generateText` once. There is no loop.

If the revision succeeds, the revised answer is saved as the final assistant response. If revision fails or returns empty text, the original usable draft is saved and returned with a debug warning when `debug=true`.

Debug mode includes:

- `critic_result`
- `revision_attempted`
- `final_response_source`: `draft`, `revised`, or `draft_after_revision_failed`
- `revision_warning` when revision fails

Current limitation: the critic itself is model-based and can be imperfect. It is a practical quality gate, not a formal proof system.

## Controlled Memory Writeback

Step 10 runs memory extraction after the final assistant response has been saved. The chat response should not fail if memory writeback fails; debug mode includes a warning instead.

Memory writeback receives only the latest interaction segment:

- user message
- final assistant response
- `conversation_id`
- source user message ID for commitment/decision sync

What gets stored:

- Explicit commitments such as "I'll finish the investor narrative tonight" or "Tomorrow I'll talk to 5 users."
- Important decisions such as "We will delay fundraising until prototype proof is stronger."
- Cosmic Q company facts, including positioning, product direction, user segment, team, investor, roadmap, or risk updates.
- Current founder state such as active bottleneck, current priority, current struggle, or current focus.
- Meaningful founder patterns/blindspots when useful later, especially repeated avoidance or over-abstraction.
- Durable preferences and beliefs only when clearly long-term and useful.

What does not get stored:

- Random small talk.
- One-off mood unless it matters for execution.
- Temporary frustration.
- Generic statements.
- Duplicate memories.
- Mentor advice unless the founder explicitly accepts it, commits to it, or makes a decision.

Deduplication/update behavior:

- Exact same type/title updates existing active memory.
- Similar same-type memory updates instead of creating duplicates.
- Cross-type similarity is marked `needs_review`.
- `current_state` prefers updating the existing active current state record.
- `cosmicq_company` prefers updating an existing memory when the company topic overlaps.
- Duplicate commitment/decision memory updates do not create duplicate commitment/decision rows.

Commitment and decision sync:

- `commitment` memory candidates create/update `user_memory` and create a `commitments` row when the memory is newly created.
- Commitment rows use `status=open` and `created_from_message_id` from the user message when available.
- Vague due dates such as "tonight" or "tomorrow" are left out of `due_at` and stored in metadata instead.
- `decision` memory candidates create/update `user_memory` and create a `decisions` row when the memory is newly created.
- Decision rows use `status=decided` for active high-confidence decisions and `status=open` for `needs_review`.

API flag:

```json
{
  "message": "I'll finish the investor narrative tonight.",
  "memoryWriteback": true
}
```

CLI flag:

```bash
npm run mentor:chat -- --message="I'll finish the investor narrative tonight." --no-memory-writeback
```

Debug mode may include:

- `memory_writeback.candidatesCount`
- `memory_writeback.createdCount`
- `memory_writeback.updatedCount`
- `memory_writeback.ignoredCount`
- `memory_writeback.needsReviewCount`
- `memory_writeback.createdMemoryIds`
- `memory_writeback.updatedMemoryIds`
- `memory_writeback.ignoredReasons`
- commitment/decision side-effect counts
- `memory_writeback_warning` if writeback fails

Current limitation: extraction is model-based and intentionally conservative.

## Proactive Mentor Engine

Step 11 generates and saves proactive Sama Mentor messages. It does not deliver notifications and does not run on a real scheduler yet.

Supported event types:

- `morning_checkin`
- `evening_review`
- `weekly_review`
- `missed_commitment`
- `strategic_drift_warning`
- `fundraising_followup`
- `product_focus_push`

The proactive context builder uses:

- active `current_state` memories
- open, overdue, due-soon, and missed commitments
- active Cosmic Q company memory
- recent and open decisions
- active blindspot and founder character memories
- recent messages from the selected conversation when provided
- foundational and event-relevant Sama persona files

Generation flow:

1. Validate the proactive event type.
2. Build proactive context.
3. Build an event-specific prompt.
4. Call `ModelProvider.generateText`.
5. Validate a non-empty message.
6. If `--dry-run`, return the message without saving.
7. If not dry-run, create a conversation when needed.
8. Save the proactive assistant message.

Saved proactive message metadata includes:

- `proactive: true`
- `event_type`
- `generated_at`
- `context_summary`

Run a proactive message:

```bash
npm run proactive -- --type=morning_checkin
```

Save into an existing conversation:

```bash
npm run proactive -- --type=evening_review --conversation-id=<uuid>
```

Dry-run with debug context:

```bash
npm run proactive -- --type=weekly_review --dry-run --debug
```

Prompt behavior:

- direct
- concise
- specific to current context
- not generic motivation
- not fake-friendly
- action-oriented
- ends with one hard question or one concrete next move

Current limitations:

- Messages are generated and saved only.
- No push/email/WhatsApp delivery yet.
- No complex scheduler infrastructure.

## Proactive Scheduler

Step 14 adds a simple scheduler layer for generating proactive mentor messages automatically. It is designed to be run by system cron, deployment cron, or another external scheduler. It does not send notifications yet.

Scheduled jobs:

- `morning_checkin`: daily, default local time `09:00`, calls `morning_checkin`.
- `evening_review`: daily, default local time `21:00`, calls `evening_review`.
- `weekly_review`: weekly, default `Sunday 20:00`, calls `weekly_review`.
- `commitment_check`: daily/all-due friendly, checks open commitments and calls `missed_commitment` only when commitments are overdue or due within 24 hours.
- `product_focus_push`: available manually; disabled in all-due by default.
- `fundraising_followup`: available manually; disabled in all-due by default.
- `strategic_drift_warning`: available manually; disabled in all-due by default.

Scheduler env vars:

```env
SAMA_TIMEZONE=Asia/Kolkata
ENABLE_PROACTIVE_SCHEDULER=false
MORNING_CHECKIN_TIME=09:00
EVENING_REVIEW_TIME=21:00
WEEKLY_REVIEW_DAY=Sunday
WEEKLY_REVIEW_TIME=20:00
ENABLE_MORNING_CHECKIN=true
ENABLE_EVENING_REVIEW=true
ENABLE_WEEKLY_REVIEW=true
ENABLE_COMMITMENT_CHECK=true
```

Run one job manually:

```bash
npm run scheduler:run -- --job=morning_checkin
npm run scheduler:run -- --job=evening_review
npm run scheduler:run -- --job=weekly_review
npm run scheduler:run -- --job=commitment_check
```

Dry-run with debug:

```bash
npm run scheduler:run -- --job=commitment_check --dry-run --debug
```

Run all jobs due at the current local time:

```bash
npm run scheduler:run -- --job=all_due
```

External cron example:

```cron
*/15 * * * * cd /path/to/sama-mentor && npm run scheduler:run -- --job=all_due
```

Duplicate protection:

- `morning_checkin`: skips if already generated in the same local day.
- `evening_review`: skips if already generated in the same local day.
- `weekly_review`: skips if already generated in the same local week.
- `commitment_check` / `missed_commitment`: skips if the same commitment was already checked in the same local day when scheduler metadata is available.
- `fundraising_followup`: skips if already generated in the same local week.
- `product_focus_push`: skips if already generated within 48 hours.
- `strategic_drift_warning`: skips if already generated in the same local day.

The scheduler uses existing `messages.metadata_json` for duplicate protection. No scheduler table is added.

Optional admin API:

```bash
curl -X POST http://localhost:3000/api/scheduler/run \
  -H "content-type: application/json" \
  -d '{"job":"all_due","dryRun":true,"debug":true}'
```

Current limitations:

- No push/email/WhatsApp delivery yet.
- No auth is implemented for `/api/scheduler/run`; do not expose it publicly without an auth layer or network protection.
- No always-running in-process scheduler is started by default.

## Minimal UI

Step 12 adds a deliberately small, navigation-based interface served by the existing Node backend. There is no React, Next.js, Tailwind, or heavy UI library yet; the app is a TypeScript-rendered shell with static CSS/JS and thin JSON API calls.

Run it locally:

```bash
npm run dev
```

Then open:

```bash
http://localhost:3000/
```

Navigation pages:

- Talk: primary chat surface for `/api/chat`, with local `conversation_id` persistence, loading/error states, and optional debug details.
- Today: founder control room for open commitments, current state, Cosmic Q priority, and manual proactive generation.
- Cosmic Q: active `cosmicq_company` memory, with simple create/edit/outdated flows.
- Memory: founder/user memory visibility, type filtering, simple create/edit/outdated flows.
- Sources: source metadata list plus persona file list and markdown preview.

UI-backed HTTP endpoints:

- `POST /api/chat`: mentor runtime.
- `POST /api/proactive`: manual proactive message generation.
- `GET /api/memory`: active memory, optionally filtered by `type`.
- `POST /api/memory`: create memory.
- `PATCH /api/memory/:id`: update memory.
- `POST /api/memory/:id/outdated`: mark memory outdated.
- `GET /api/commitments?status=open`: open commitments.
- `GET /api/decisions`: decisions.
- `GET /api/sources`: source metadata with simple filters.
- `GET /api/persona-files`: persona file list.
- `GET /api/persona-files/:slug`: persona markdown content.

Runtime requirements:

- `DATABASE_URL` is needed for real memory, source, persona, commitment, and decision data.
- `MODEL_PROVIDER=openai` is the default.
- `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_STRUCTURED_MODEL`, and `OPENAI_EMBEDDING_MODEL` are needed only when Talk or proactive generation actually calls OpenAI.
- `GEMINI_API_KEY`, `GEMINI_MODEL`, and `GEMINI_EMBEDDING_MODEL` remain supported when `MODEL_PROVIDER=gemini`.
- Normal tests still mock service calls and do not require a real model API key.

Current limitations:

- No voice yet.
- No push notifications yet.
- No real scheduler UI yet.
- The UI is intentionally minimal and text-first; Talk remains the main product surface.

## Evaluation Suite

Step 13 adds a small evaluation system for measuring whether Sama Mentor is actually useful. It is not a product feature and does not change runtime behavior.

The eval suite checks:

- persona consistency
- directness
- specificity
- founder usefulness
- actionability
- Cosmic Q context usage
- memory usage
- lack of generic fluff
- whether the response challenges weak thinking
- whether the response gives concrete next moves

Initial eval categories cover:

- founder focus and strategic drift
- avoiding users
- fundraising timing
- emotional reset
- ambition
- overbuilding
- weak positioning
- hiring
- missed commitments
- product direction
- source-grounded Sam ambition questions
- memory/pattern review

Scoring dimensions are `1` to `10`:

- `directness`
- `specificity`
- `usefulness`
- `actionability`
- `persona_consistency`
- `context_usage`
- `memory_usage`
- `concision`
- `challenge_level`
- `no_generic_fluff`

Run all evals with the default deterministic mock runtime:

```bash
npm run eval
```

Run one eval case:

```bash
npm run eval -- --case=founder-avoiding-users
```

Run against the real mentor runtime:

```bash
npm run eval -- --real-model
```

Real-model evals require the normal runtime environment, including `DATABASE_URL` and the selected model provider configuration. The eval runner disables memory writeback during real eval calls.

Save JSON and Markdown reports:

```bash
npm run eval -- --save-report
```

Reports are written to:

```text
reports/evals/eval-report-{timestamp}.json
reports/evals/eval-report-{timestamp}.md
```

Debug mode includes per-case runtime and setup details:

```bash
npm run eval -- --debug
```

Scoring modes:

- Rule-based scoring is the default. It checks concrete next action, generic phrases, excessive length, required Cosmic Q/context/memory/commitment usage, and basic directness/challenge signals.
- Model-based scoring is optional with `--real-model --model-scoring`, using `ModelProvider.generateStructured`.

Use eval failures to improve:

- mentor prompts when responses are vague or too soft
- context selection when Cosmic Q, memory, source, or commitment context is missing
- persona files when the response loses Sama Mentor character
- critic thresholds when weak responses pass
- memory extraction when durable founder patterns are missing

Current limitations:

- This is a lightweight eval suite, not a full eval platform.
- Rule-based scoring is intentionally approximate.
- Default evals use a mock runtime so local checks do not require OpenAI, Gemini, or Postgres.

## Model Provider Layer

The model provider layer lives in `src/modules/models`. Application code should depend on the `ModelProvider` interface, not provider-specific SDK types. OpenAI GPT-5 is now the default provider; Gemini remains available as a legacy fallback.

Current provider capabilities:

- `generateText(input)`: stateless text generation.
- `generateStructured<T>(input)`: structured JSON generation with JSON parsing and a clean parse error.
- `embedText(input)`: text embeddings returned as `number[]`.
- `streamText(input)`: optional streaming support exposed by providers that support it.

Factory:

```ts
import { createModelProvider } from "./src/modules/models";

const modelProvider = createModelProvider();
```

`MODEL_PROVIDER` defaults to `openai`. Set `MODEL_PROVIDER=gemini` to use the legacy Gemini provider. Unsupported providers throw during factory creation.

OpenAI configuration:

```env
MODEL_PROVIDER=openai
OPENAI_API_KEY=
OPENAI_MODEL=gpt-5
OPENAI_STRUCTURED_MODEL=gpt-5
OPENAI_EMBEDDING_MODEL=text-embedding-3-large
```

Gemini fallback configuration:

```env
MODEL_PROVIDER=gemini
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash
GEMINI_EMBEDDING_MODEL=text-embedding-004
```

`OPENAI_API_KEY` and `GEMINI_API_KEY` are read from environment variables such as `.env.local`; do not paste or commit real keys.

### Text Generation Example

```ts
const output = await modelProvider.generateText({
  systemInstruction: "You are concise and practical.",
  messages: [{ role: "user", content: "What should I focus on today?" }],
  temperature: 0.2
});

console.log(output.text);
```

### Structured Generation Example

```ts
const output = await modelProvider.generateStructured<{ priority: string }>({
  messages: [{ role: "user", content: "Return the top priority as JSON." }],
  schema: {
    type: "object",
    properties: {
      priority: { type: "string" }
    },
    required: ["priority"]
  }
});

console.log(output.data.priority);
```

### Embedding Example

```ts
const output = await modelProvider.embedText({
  text: "Founder clarity compounds when commitments are explicit."
});

console.log(output.embedding.length);
```

## Tests and Quality Checks

Build:

```bash
npm run build
```

Run tests:

```bash
npm run test
```

Run lint/type check:

```bash
npm run lint
```

Run all checks:

```bash
npm run check
```

Run mentor quality evals:

```bash
npm run eval
```

Run due proactive scheduler jobs:

```bash
npm run scheduler:run -- --job=all_due
```

## Four-Document Memory Architecture

Sama Mentor now uses four living markdown memory documents as the primary runtime memory system:

- `personal_persona_memory`: how the founder thinks, communicates, feels, and operates personally
- `founder_persona_memory`: founder beliefs, ambition, execution, judgment, and blindspots
- `cosmicq_progress_memory`: Cosmic Q company evolution, product, users, funding, hiring, and strategy
- `current_working_memory`: active priorities, bottlenecks, advice, commitments, execution, and open loops

Raw conversations and messages remain the source of truth. The older row-level `user_memory` table remains untouched for compatibility, but runtime context now prefers the four markdown memory documents. These documents are compressed, editable understanding, not a replacement for raw conversations.

Create the default documents:

```bash
npm run memory-docs:init
```

Verify document readiness, section coverage, versions, and update logs:

```bash
npm run memory-docs:verify
npm run memory-docs:verify -- --conversation-id=<uuid>
```

Show all memory docs or one document:

```bash
npm run memory-docs:show
npm run memory-docs:show -- --type=current_working
```

Run the memory document update agent against an existing conversation:

```bash
npm run memory-docs:update-test -- --conversation-id=<uuid>
npm run memory-docs:update-test -- --conversation-id=<uuid> --no-model
```

Memory document writeback runs after the assistant response is saved. If structured JSON parsing fails, it fails open, logs a `memory_update_logs` row, and the chat response still returns. Each successful document rewrite creates a `memory_document_versions` row.

## Runtime Debugging and Verification

`POST /api/chat` and `npm run mentor:chat` now follow this critical path:

1. create or load a conversation
2. save the user message
3. build context from persona, memory, commitments, decisions, and sources
4. build the mentor prompt
5. call the text model
6. run the critic if enabled
7. save the final assistant message
8. run memory document writeback if enabled
9. update assistant message metadata with the memory document writeback summary

Critic and memory document updates use structured JSON. The provider now trims responses, removes JSON markdown fences, extracts the first JSON object/array from surrounding text, and retries once with a stricter JSON-only instruction. If the critic or memory update still cannot parse JSON, the chat fails open: the mentor response is still returned and the failure is recorded in debug output. Main mentor text generation is still critical; if no assistant response can be generated, the chat fails with a useful error.

Run a debug chat:

```bash
npm run mentor:chat -- --message="Should I raise now?" --debug
```

Print the prompt only when needed:

```bash
npm run mentor:chat -- --message="Should I raise now?" --debug --show-prompt
```

List recent conversations:

```bash
npm run chat:latest
```

Verify one conversation:

```bash
npm run chat:verify -- --conversation-id=<uuid>
```

Verify memory writeback for one conversation:

```bash
npm run memory:verify -- --conversation-id=<uuid>
npm run memory-docs:verify -- --conversation-id=<uuid>
```

Run no-model traces to verify provider selection, persona loading, memory document loading, and prompt size without calling the model:

```bash
npm run agent:trace -- --message="What should I focus on today?" --debug --no-model
npm run agent:trace -- --message="Should I raise now?" --debug --no-model
npm run agent:trace -- --message="I feel stuck and unfocused." --debug --no-model
npm run agent:trace -- --message="Review Cosmic Q positioning." --debug --no-model
```

Run an end-to-end runtime smoke test without a real model call:

```bash
npm run runtime:smoke -- --no-model
```

In debug output, `runtime_trace` shows each internal step and status. `failed_open` means a non-critical step failed after the mentor response was already usable, so the runtime kept the chat response instead of crashing.

Run a real GPT-5 smoke test when `OPENAI_API_KEY` is loaded:

```bash
npm run mentor:chat -- --message="I’ll finish the investor narrative tonight. I keep changing Cosmic Q positioning. What should I do?" --debug
```

Then verify persistence and memory document writeback:

```bash
npm run chat:latest
npm run chat:verify -- --conversation-id=<uuid>
npm run memory-docs:verify -- --conversation-id=<uuid>
npm run memory-docs:show -- --type=current_working
npm run memory-docs:show -- --type=founder_persona
```

Run the optional Gemini smoke test when using the legacy Gemini provider:

```bash
npm run test:gemini
```

If `GEMINI_API_KEY` is missing, the smoke test exits gracefully with a skip message. If the key is present, set `GEMINI_MODEL` and `GEMINI_EMBEDDING_MODEL` as well.

PostgreSQL integration tests are opt-in so normal test runs do not mutate a real development database. To run them, create a separate test database and provide `TEST_DATABASE_URL`:

```bash
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/sama_mentor_test npm run test
```

The integration tests run migrations and truncate the Step 1 tables in that test database.

## Repository Layer

The repository layer currently exposes simple CRUD-style functions for:

- Sources: `createSource`, `getSourceById`, `getSourceByUrl`, `listSources`, `updateSource`, `deleteSource`
- Source documents: `createSourceDocument`, `getSourceDocumentById`, `listSourceDocumentsBySourceId`
- Document chunks: `createDocumentChunk`, `bulkCreateDocumentChunks`, `listChunksByDocumentId`, `updateChunkEmbedding`
- Persona files: `createPersonaFile`, `getPersonaFileBySlug`, `getPersonaFileByCategory`, `listPersonaFiles`, `listPersonaFilesByCategory`, `listFoundationalPersonaFiles`, `updatePersonaFile`, `upsertPersonaFile`
- Memory documents: `createMemoryDocument`, `getMemoryDocumentBySlug`, `getMemoryDocumentsByOwner`, `getActiveMemoryDocuments`, `getMemoryDocumentByType`, `updateMemoryDocumentText`, `createMemoryDocumentVersion`, `getLatestVersionNumber`, `listMemoryDocumentVersions`, `createMemoryUpdateLog`, `listMemoryUpdateLogsForConversation`
- User memory: `createMemory`, `getMemoryById`, `listMemoryByType`, `listActiveMemory`, `updateMemory`, `markMemoryOutdated`
- Conversations/messages: `createConversation`, `getConversation`, `addMessage`, `updateMessageMetadata`, `listMessagesForConversation`, `listLatestConversations`, `listRecentProactiveMessages`
- Commitments: `createCommitment`, `listOpenCommitments`, `listCommitments`, `updateCommitmentStatus`
- Decisions: `createDecision`, `listDecisions`, `updateDecisionStatus`

These functions are intentionally thin. They do not contain mentor behavior, ranking, memory extraction, or agent logic.

## Intentionally Not Implemented Yet

- No webpage scraping or transcript fetching.
- No automatic source discovery or URL fetching.
- No vector search.
- No voice.
- No notification delivery.
- No complex scheduler infrastructure.

## Suggested Step 15

Add a delivery abstraction for proactive mentor messages. Keep it small: delivery channels behind interfaces, dry-run mode, delivery logs in metadata, and tests before any real email/WhatsApp/push integration.
