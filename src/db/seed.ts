import { loadConfig } from "../config/env";
import { createDatabasePool } from "./client";
import { runMigrations } from "./migrations";
import type { Queryable } from "./repositories/types";

const ids = {
  sourceOne: "00000000-0000-4000-8000-000000000001",
  sourceTwo: "00000000-0000-4000-8000-000000000002",
  persona: "10000000-0000-4000-8000-000000000001",
  memoryOne: "20000000-0000-4000-8000-000000000001",
  memoryTwo: "20000000-0000-4000-8000-000000000002",
  conversation: "30000000-0000-4000-8000-000000000001",
  messageOne: "40000000-0000-4000-8000-000000000001",
  messageTwo: "40000000-0000-4000-8000-000000000002",
  commitment: "50000000-0000-4000-8000-000000000001",
  decision: "60000000-0000-4000-8000-000000000001"
};

export async function seedDatabase(db: Queryable): Promise<void> {
  await db.query(
    `
      insert into sources (
        id,
        title,
        url,
        source_name,
        author_or_host,
        published_at,
        source_type,
        primary_or_secondary,
        transcript_available,
        transcript_url,
        video_audio_url,
        approximate_length,
        topic_tags,
        relevance_score,
        include_in_corpus,
        inclusion_reason,
        raw_metadata_json
      )
      values
        ($1, 'Example Sam Altman Startup Interview', 'https://example.com/sam-altman-startup-interview', 'Example Podcast', 'Sample Host', '2020-01-01T00:00:00Z', 'interview', 'primary', true, 'https://example.com/transcript', 'https://example.com/audio', '45 minutes', array['startups', 'strategy'], 8, 'yes', 'Sample seed source for local development.', '{"sample": true}'::jsonb),
        ($2, 'Example Sam Altman Essay on Ambition', 'https://example.com/sam-altman-ambition-essay', 'Example Blog', 'Sam Altman', '2019-01-01T00:00:00Z', 'essay', 'primary', false, null, null, '8 minutes', array['ambition', 'founders'], 7, 'maybe', 'Sample seed source for local development.', '{"sample": true}'::jsonb)
      on conflict (url) do update set
        title = excluded.title,
        source_name = excluded.source_name,
        author_or_host = excluded.author_or_host,
        topic_tags = excluded.topic_tags,
        updated_at = now()
    `,
    [ids.sourceOne, ids.sourceTwo]
  );

  await db.query(
    `
      insert into persona_files (
        id,
        slug,
        title,
        category,
        content_markdown,
        is_foundational,
        confidence_score,
        source_ids,
        metadata_json
      )
      values ($1, 'sample-founder-clarity', 'Sample Founder Clarity', 'foundational', '# Sample Founder Clarity\n\nPlaceholder persona guidance for local development only.', true, 0.5, $2, '{"sample": true}'::jsonb)
      on conflict (slug) do update set
        title = excluded.title,
        content_markdown = excluded.content_markdown,
        is_foundational = excluded.is_foundational,
        source_ids = excluded.source_ids,
        updated_at = now()
    `,
    [ids.persona, [ids.sourceOne, ids.sourceTwo]]
  );

  await db.query(
    `
      insert into user_memory (
        id,
        memory_type,
        title,
        content,
        importance_score,
        confidence_score,
        status,
        metadata_json
      )
      values
        ($1, 'founder_character', 'Sample bias toward shipping', 'The founder prefers concrete progress over abstract planning.', 6, 0.6, 'active', '{"sample": true}'::jsonb),
        ($2, 'cosmicq_company', 'Sample Cosmic Q context', 'Cosmic Q is represented here with placeholder local seed context.', 7, 0.5, 'active', '{"sample": true}'::jsonb)
      on conflict (id) do update set
        title = excluded.title,
        content = excluded.content,
        updated_at = now()
    `,
    [ids.memoryOne, ids.memoryTwo]
  );

  await db.query(
    `
      insert into conversations (id, title, metadata_json)
      values ($1, 'Sample Step 1 Conversation', '{"sample": true}'::jsonb)
      on conflict (id) do update set
        title = excluded.title,
        updated_at = now()
    `,
    [ids.conversation]
  );

  await db.query(
    `
      insert into messages (id, conversation_id, role, content, metadata_json)
      values
        ($1, $3, 'user', 'Help me think through a sample founder decision.', '{"sample": true}'::jsonb),
        ($2, $3, 'assistant', 'Here is a placeholder mentor response for local development.', '{"sample": true}'::jsonb)
      on conflict (id) do update set
        content = excluded.content,
        metadata_json = excluded.metadata_json
    `,
    [ids.messageOne, ids.messageTwo, ids.conversation]
  );

  await db.query(
    `
      insert into commitments (
        id,
        title,
        description,
        status,
        due_at,
        created_from_message_id,
        metadata_json
      )
      values ($1, 'Draft a sample weekly founder review', 'Placeholder commitment created by the seed script.', 'open', now() + interval '7 days', $2, '{"sample": true}'::jsonb)
      on conflict (id) do update set
        title = excluded.title,
        status = excluded.status,
        updated_at = now()
    `,
    [ids.commitment, ids.messageTwo]
  );

  await db.query(
    `
      insert into decisions (
        id,
        title,
        context,
        decision,
        reasoning,
        sama_advice,
        status,
        created_from_message_id,
        metadata_json
      )
      values ($1, 'Sample positioning decision', 'Placeholder context for a future Cosmic Q decision.', 'Use this as a fake seed decision only.', 'Seed data needs one decision record.', 'Keep decisions explicit and reviewable.', 'open', $2, '{"sample": true}'::jsonb)
      on conflict (id) do update set
        title = excluded.title,
        decision = excluded.decision,
        updated_at = now()
    `,
    [ids.decision, ids.messageTwo]
  );
}

async function main(): Promise<void> {
  const config = loadConfig({ requireServices: ["database"] });
  const pool = createDatabasePool(config.databaseUrl);

  try {
    await runMigrations(pool);
    await seedDatabase(pool);
    console.log("Seed data inserted.");
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
