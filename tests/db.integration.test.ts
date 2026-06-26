import test, { after, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { Pool } from "pg";

import {
  addMessage,
  createCommitment,
  createConversation,
  createDatabasePool,
  createDecision,
  createMemory,
  createMemoryDocument,
  createMemoryDocumentVersion,
  createMemoryUpdateLog,
  createPersonaFile,
  getActiveMemoryDocuments,
  getLatestVersionNumber,
  getMemoryDocumentBySlug,
  createSource,
  getSourceById,
  getSourceByUrl,
  listActiveMemory,
  listDecisions,
  listFoundationalPersonaFiles,
  listMemoryByType,
  listMessagesForConversation,
  listOpenCommitments,
  listPersonaFiles,
  runMigrations
} from "../src/db";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  test("database integration tests", { skip: "Set TEST_DATABASE_URL to run PostgreSQL integration tests." }, () => {
    assert.ok(true);
  });
} else {
  let pool: Pool;

  before(async () => {
    pool = createDatabasePool(testDatabaseUrl);
    await runMigrations(pool);
  });

  beforeEach(async () => {
    await pool.query(`
      truncate table
        decisions,
        commitments,
        messages,
        conversations,
        user_memory,
        memory_update_logs,
        memory_document_versions,
        memory_documents,
        persona_files,
        document_chunks,
        source_documents,
        sources
      restart identity cascade
    `);
  });

  after(async () => {
    await pool.end();
  });

  test("connects to PostgreSQL", async () => {
    const result = await pool.query<{ ok: number }>("select 1 as ok");
    assert.equal(result.rows[0]?.ok, 1);
  });

  test("migrations create the expected schema", async () => {
    const expectedTables = [
      "commitments",
      "conversations",
      "decisions",
      "document_chunks",
      "messages",
      "memory_document_versions",
      "memory_documents",
      "memory_update_logs",
      "persona_files",
      "source_documents",
      "sources",
      "user_memory"
    ];

    const result = await pool.query<{ table_name: string }>(
      `
        select table_name
        from information_schema.tables
        where table_schema = 'public'
          and table_name = any($1)
        order by table_name
      `,
      [expectedTables]
    );

    assert.deepEqual(
      result.rows.map((row) => row.table_name),
      expectedTables
    );
  });

  test("creates and gets a source", async () => {
    const source = await createSource(pool, {
      title: "Test Source",
      url: "https://example.com/test-source",
      sourceType: "interview",
      primaryOrSecondary: "primary",
      topicTags: ["startups", "strategy"]
    });

    const byId = await getSourceById(pool, source.id);
    assert.ok(source.url);
    const byUrl = await getSourceByUrl(pool, source.url);

    assert.equal(byId?.title, "Test Source");
    assert.equal(byUrl?.id, source.id);
    assert.deepEqual(byUrl?.topicTags, ["startups", "strategy"]);
  });

  test("rejects duplicate source URLs", async () => {
    const input = {
      title: "Duplicate Source",
      url: "https://example.com/duplicate-source"
    };

    await createSource(pool, input);
    await assert.rejects(() => createSource(pool, input));
  });

  test("creates and lists persona files", async () => {
    await createPersonaFile(pool, {
      slug: "test-founder-mode",
      title: "Test Founder Mode",
      category: "foundational",
      contentMarkdown: "# Test\n\nPlaceholder.",
      isFoundational: true
    });

    const allPersonaFiles = await listPersonaFiles(pool);
    const foundationalPersonaFiles = await listFoundationalPersonaFiles(pool);

    assert.equal(allPersonaFiles.length, 1);
    assert.equal(foundationalPersonaFiles[0]?.slug, "test-founder-mode");
  });

  test("creates and lists user memory", async () => {
    await createMemory(pool, {
      memoryType: "founder_character",
      title: "Ships quickly",
      content: "The founder values visible progress.",
      importanceScore: 8
    });

    const byType = await listMemoryByType(pool, "founder_character");
    const active = await listActiveMemory(pool);

    assert.equal(byType.length, 1);
    assert.equal(active[0]?.title, "Ships quickly");
  });

  test("creates memory documents, versions, and update logs", async () => {
    const document = await createMemoryDocument(pool, {
      memoryType: "current_working",
      slug: "current_working_memory",
      title: "Current Working Memory",
      mainText: "# Current Working Memory\n\n## Current Priority\n"
    });
    await createMemoryDocumentVersion(pool, {
      memoryDocumentId: document.id,
      versionNumber: 1,
      mainText: document.mainText,
      changeSummary: "Initial test version."
    });
    await createMemoryUpdateLog(pool, {
      conversationId: null,
      status: "updated",
      memoryTypesConsidered: ["current_working"],
      memoryTypesUpdated: ["current_working"],
      updateSummary: "Test update."
    });

    const bySlug = await getMemoryDocumentBySlug(pool, "current_working_memory");
    const active = await getActiveMemoryDocuments(pool);
    const latest = await getLatestVersionNumber(pool, document.id);

    assert.equal(bySlug?.id, document.id);
    assert.equal(active.length, 1);
    assert.equal(latest, 1);
  });

  test("creates a conversation and lists messages", async () => {
    const conversation = await createConversation(pool, {
      title: "Test Conversation"
    });

    await addMessage(pool, {
      conversationId: conversation.id,
      role: "user",
      content: "What should I focus on?"
    });
    await addMessage(pool, {
      conversationId: conversation.id,
      role: "assistant",
      content: "Start with the highest-leverage constraint."
    });

    const messages = await listMessagesForConversation(pool, conversation.id);

    assert.equal(messages.length, 2);
    assert.deepEqual(
      messages.map((message) => message.role),
      ["user", "assistant"]
    );
  });

  test("creates and lists open commitments", async () => {
    await createCommitment(pool, {
      title: "Send weekly update",
      description: "Sample test commitment."
    });

    const openCommitments = await listOpenCommitments(pool);

    assert.equal(openCommitments.length, 1);
    assert.equal(openCommitments[0]?.status, "open");
  });

  test("creates and lists decisions", async () => {
    await createDecision(pool, {
      title: "Choose first wedge",
      decision: "Focus on founder memory before proactive features.",
      status: "open"
    });

    const decisions = await listDecisions(pool);

    assert.equal(decisions.length, 1);
    assert.equal(decisions[0]?.title, "Choose first wedge");
  });
}
