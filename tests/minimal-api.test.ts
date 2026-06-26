import test from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";

import { createApp } from "../src/app";
import type { Commitment, Decision, Memory, PersonaFile, Queryable, Source } from "../src/db";
import type { MemoryType } from "../src/modules/memory";

const fakeDb = {} as Queryable;

test("GET / serves minimal UI shell and client assets", async () => {
  const server = createApp({ db: fakeDb });
  await listen(server);

  try {
    const address = server.address() as AddressInfo;
    const html = await fetchText(`http://127.0.0.1:${address.port}/`);
    const css = await fetchText(`http://127.0.0.1:${address.port}/ui/styles.css`);
    const js = await fetchText(`http://127.0.0.1:${address.port}/ui/client.js`);

    assert.match(html, /My Mentor/);
    assert.match(html, /dotted-canvas-bg/);
    assert.match(html, /Discuss/);
    assert.match(html, /floating-nav/);
    assert.doesNotMatch(html, />Memory</);
    assert.doesNotMatch(html, />Sources</);
    assert.match(css, /app-shell/);
    assert.match(css, /rgba\(0, 0, 0, 0\.035\)/);
    assert.match(css, /background-size: 22px 22px/);
    assert.doesNotMatch(css, /sidebar/);
    assert.match(js, /api\/chat/);
    assert.match(js, /typing-dot/);
    assert.match(js, /scrollIntoView/);
    assert.match(js, /understanding message/);
    assert.doesNotMatch(js, /debug-toggle/);
  } finally {
    await close(server);
  }
});

test("POST /api/proactive calls proactive service", async () => {
  let sawType = "";
  const server = createApp({
    db: fakeDb,
    proactiveService: {
      generateProactiveMessage: async (input) => {
        sawType = input.event_type;
        return {
          event_type: input.event_type,
          conversation_id: "conversation-1",
          assistant_message_id: "message-1",
          message: "Proactive message.",
          context_summary: {},
          dryRun: Boolean(input.dryRun)
        };
      }
    }
  });
  await listen(server);

  try {
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/api/proactive`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "morning_checkin", dryRun: true })
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(sawType, "morning_checkin");
    assert.equal(body.message, "Proactive message.");
    assert.equal(body.dryRun, true);
  } finally {
    await close(server);
  }
});

test("memory endpoints list, create, update, and mark outdated", async () => {
  const service = new FakeMemoryService();
  const server = createApp({ db: fakeDb, memoryService: service });
  await listen(server);

  try {
    const address = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${address.port}`;

    const list = await (await fetch(`${base}/api/memory?type=cosmicq_company`)).json();
    assert.equal(list.memories[0].memoryType, "cosmicq_company");
    assert.equal(service.lastListType, "cosmicq_company");

    const created = await (await fetch(`${base}/api/memory`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memoryType: "belief", title: "Belief", content: "Durable belief." })
    })).json();
    assert.equal(created.memory.title, "Belief");

    const updated = await (await fetch(`${base}/api/memory/memory-1`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "Updated" })
    })).json();
    assert.equal(updated.memory.title, "Updated");

    const outdated = await (await fetch(`${base}/api/memory/memory-1/outdated`, { method: "POST" })).json();
    assert.equal(outdated.memory.status, "outdated");
  } finally {
    await close(server);
  }
});

test("commitment, decision, source, and persona endpoints return repository data", async () => {
  const server = createApp({
    db: fakeDb,
    repositories: {
      listOpenCommitments: async () => [makeCommitment({ title: "Call users" })],
      listCommitments: async () => [makeCommitment({ title: "Any commitment" })],
      listDecisions: async () => [makeDecision({ title: "Wedge decision" })],
      listSources: async () => [
        makeSource({ title: "Sam Interview", sourceType: "interview", includeInCorpus: "yes", topicTags: ["fundraising"] }),
        makeSource({ title: "Other", sourceType: "essay", includeInCorpus: "no", topicTags: ["product"] })
      ],
      listPersonaFiles: async () => [makePersonaFile({ slug: "sama_foundational" })],
      getPersonaFileBySlug: async (_db, slug) => slug === "sama_foundational" ? makePersonaFile({ slug }) : null
    }
  });
  await listen(server);

  try {
    const address = server.address() as AddressInfo;
    const base = `http://127.0.0.1:${address.port}`;

    const commitments = await (await fetch(`${base}/api/commitments?status=open`)).json();
    assert.equal(commitments.commitments[0].title, "Call users");

    const decisions = await (await fetch(`${base}/api/decisions`)).json();
    assert.equal(decisions.decisions[0].title, "Wedge decision");

    const sources = await (await fetch(`${base}/api/sources?source_type=interview&include_in_corpus=yes&q=sam`)).json();
    assert.equal(sources.sources.length, 1);
    assert.equal(sources.sources[0].title, "Sam Interview");

    const personaFiles = await (await fetch(`${base}/api/persona-files`)).json();
    assert.equal(personaFiles.personaFiles[0].slug, "sama_foundational");

    const personaFile = await (await fetch(`${base}/api/persona-files/sama_foundational`)).json();
    assert.match(personaFile.personaFile.contentMarkdown, /Persona/);
  } finally {
    await close(server);
  }
});

test("minimal API returns useful errors", async () => {
  const server = createApp({ db: fakeDb, memoryService: new FakeMemoryService() });
  await listen(server);

  try {
    const address = server.address() as AddressInfo;
    const response = await fetch(`http://127.0.0.1:${address.port}/api/memory`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memoryType: "not_real", title: "", content: "" })
    });
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.error, "bad_request");
  } finally {
    await close(server);
  }
});

class FakeMemoryService {
  public lastListType?: MemoryType;

  public async createMemory(input: { memoryType: string; title: string; content: string }): Promise<Memory> {
    return makeMemory({
      id: "memory-created",
      memoryType: input.memoryType,
      title: input.title,
      content: input.content
    });
  }

  public async updateMemory(id: string, input: { title?: string; content?: string }): Promise<Memory | null> {
    return makeMemory({
      id,
      title: input.title ?? "Memory",
      content: input.content ?? "Content"
    });
  }

  public async listActiveMemory(): Promise<Memory[]> {
    return [makeMemory()];
  }

  public async listActiveMemoryByType(type: MemoryType): Promise<Memory[]> {
    this.lastListType = type;
    return [makeMemory({ memoryType: type })];
  }

  public async markMemoryOutdated(id: string): Promise<Memory | null> {
    return makeMemory({ id, status: "outdated" });
  }
}

function makeMemory(overrides: Partial<Memory> = {}): Memory {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "memory-1",
    memoryType: overrides.memoryType ?? "cosmicq_company",
    title: overrides.title ?? "Cosmic Q memory",
    content: overrides.content ?? "Cosmic Q focuses on founders.",
    importanceScore: overrides.importanceScore ?? 8,
    confidenceScore: overrides.confidenceScore ?? 0.9,
    status: overrides.status ?? "active",
    sourceConversationId: overrides.sourceConversationId ?? null,
    metadataJson: overrides.metadataJson ?? {},
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}

function makeCommitment(overrides: Partial<Commitment> = {}): Commitment {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "commitment-1",
    title: overrides.title ?? "Commitment",
    description: overrides.description ?? "Description",
    status: overrides.status ?? "open",
    dueAt: overrides.dueAt ?? null,
    createdFromMessageId: overrides.createdFromMessageId ?? null,
    completedAt: overrides.completedAt ?? null,
    metadataJson: overrides.metadataJson ?? {},
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}

function makeDecision(overrides: Partial<Decision> = {}): Decision {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "decision-1",
    title: overrides.title ?? "Decision",
    context: overrides.context ?? null,
    decision: overrides.decision ?? "Focus founders first.",
    reasoning: overrides.reasoning ?? null,
    samaAdvice: overrides.samaAdvice ?? null,
    outcome: overrides.outcome ?? null,
    status: overrides.status ?? "open",
    createdFromMessageId: overrides.createdFromMessageId ?? null,
    metadataJson: overrides.metadataJson ?? {},
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}

function makeSource(overrides: Partial<Source> = {}): Source {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "source-1",
    personaId: overrides.personaId ?? "sama",
    title: overrides.title ?? "Source",
    url: overrides.url ?? "https://example.com/source",
    sourceName: overrides.sourceName ?? "Example",
    authorOrHost: overrides.authorOrHost ?? null,
    publishedAt: overrides.publishedAt ?? null,
    sourceType: overrides.sourceType ?? "interview",
    primaryOrSecondary: overrides.primaryOrSecondary ?? "primary",
    transcriptAvailable: overrides.transcriptAvailable ?? false,
    transcriptUrl: overrides.transcriptUrl ?? null,
    videoAudioUrl: overrides.videoAudioUrl ?? null,
    approximateLength: overrides.approximateLength ?? null,
    topicTags: overrides.topicTags ?? [],
    relevanceScore: overrides.relevanceScore ?? 8,
    includeInCorpus: overrides.includeInCorpus ?? "yes",
    inclusionReason: overrides.inclusionReason ?? null,
    mainText: overrides.mainText ?? null,
    rawMetadataJson: overrides.rawMetadataJson ?? {},
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}

function makePersonaFile(overrides: Partial<PersonaFile> = {}): PersonaFile {
  const now = new Date("2024-01-01T00:00:00Z");

  return {
    id: overrides.id ?? "persona-1",
    personaId: overrides.personaId ?? "sama",
    slug: overrides.slug ?? "sama_foundational",
    title: overrides.title ?? "Sama Foundational",
    category: overrides.category ?? "sama_foundational",
    mainText: overrides.mainText ?? overrides.contentMarkdown ?? "# Persona\n\nDirect and useful.",
    contentMarkdown: overrides.contentMarkdown ?? "# Persona\n\nDirect and useful.",
    isFoundational: overrides.isFoundational ?? true,
    sourceType: overrides.sourceType ?? "generated_persona_md",
    confidenceScore: overrides.confidenceScore ?? 0.8,
    sourceIds: overrides.sourceIds ?? [],
    rawMetadataJson: overrides.rawMetadataJson ?? {},
    metadataJson: overrides.metadataJson ?? {},
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  assert.equal(response.status, 200);
  return response.text();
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
