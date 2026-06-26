import test from "node:test";
import assert from "node:assert/strict";

import { createUiApiClient } from "../src/ui/lib/api";
import { UI_CLIENT_JS, UI_CSS } from "../src/ui/appShell";
import {
  NAV_ITEMS,
  groupCosmicQMemory,
  renderDiscussPage,
  renderMarkdownToHtml,
  renderAppShell,
  renderCosmicQPage,
  renderMemoryPage,
  renderSourcesPage,
  renderTodayPage,
  splitAssistantSegments
} from "../src/ui/views";

test("app shell renders floating navigation items without the old sidebar", () => {
  const html = renderAppShell("discuss");

  assert.deepEqual(NAV_ITEMS.map((item) => item.label), ["Today", "Discuss", "Cosmic Q"]);

  for (const item of NAV_ITEMS) {
    assert.match(html, new RegExp(`>${item.label}<`));
  }

  assert.match(html, /My Mentor/);
  assert.match(html, /floating-nav/);
  assert.doesNotMatch(html, /class="sidebar"/);
  assert.match(html, /nav-item active" data-page="discuss">Discuss/);
  assert.doesNotMatch(html, />Talk</);
  assert.doesNotMatch(html, />Memory</);
  assert.doesNotMatch(html, />Sources</);
});

test("Discuss page renders input, icon send button, and aligned messages without speaker labels or debug control", () => {
  const html = renderDiscussPage([
    { role: "user", content: "Should I raise now?" },
    { role: "assistant", content: "**Not yet.**\n\n- Get more proof.\n- Tighten the story." }
  ]);

  assert.match(html, /<h1>Discuss<\/h1>/);
  assert.match(html, /chat-input/);
  assert.match(html, /aria-label="Send message"/);
  assert.match(html, /send-icon/);
  assert.doesNotMatch(html, />Send</);
  assert.doesNotMatch(html, /Debug/);
  assert.doesNotMatch(html, /debug-toggle/);
  assert.doesNotMatch(html, /message-label/);
  assert.doesNotMatch(html, />You</);
  assert.doesNotMatch(html, />Sama</);
  assert.match(html, /chat-status/);
  assert.match(html, /message-row user/);
  assert.match(html, /message-row assistant/);
  assert.match(html, /Should I raise now/);
  assert.match(html, /<strong>Not yet\.<\/strong>/);
  assert.match(html, /<ul><li>Get more proof\.<\/li><li>Tighten the story\.<\/li><\/ul>/);
});

test("UI CSS defines subtle dotted background, floating nav, sticky input, alignment, and blinking dot", () => {
  assert.match(UI_CSS, /\.dotted-canvas-bg/);
  assert.match(UI_CSS, /radial-gradient\(circle at 1px 1px, rgba\(0, 0, 0, 0\.035\) 1px, transparent 0\)/);
  assert.match(UI_CSS, /background-size: 22px 22px/);
  assert.match(UI_CSS, /\.floating-nav-wrap/);
  assert.match(UI_CSS, /\.floating-nav/);
  assert.match(UI_CSS, /\.app-identity/);
  assert.doesNotMatch(UI_CSS, /\.sidebar/);
  assert.doesNotMatch(UI_CSS, /\.message-label/);
  assert.match(UI_CSS, /background-color: #ffffff/);
  assert.match(UI_CSS, /\.composer \{\s*position: fixed;/);
  assert.match(UI_CSS, /\.message-row\.user \{\s*justify-content: flex-end;/);
  assert.match(UI_CSS, /\.message-row\.assistant \{\s*justify-content: flex-start;/);
  assert.match(UI_CSS, /\.typing-dot/);
  assert.match(UI_CSS, /\.activity-line/);
  assert.match(UI_CSS, /@keyframes blink-dot/);
});

test("UI client supports Enter send, Shift+Enter newline, pending activity, clearing, and smooth scroll", () => {
  assert.match(UI_CLIENT_JS, /event\.key === "Enter"/);
  assert.match(UI_CLIENT_JS, /!event\.shiftKey/);
  assert.match(UI_CLIENT_JS, /form\.requestSubmit\(\)/);
  assert.match(UI_CLIENT_JS, /state\.draft = ""/);
  assert.match(UI_CLIENT_JS, /state\.loading = true/);
  assert.match(UI_CLIENT_JS, /lastSubmittedMessageId/);
  assert.match(UI_CLIENT_JS, /data-message-id/);
  assert.match(UI_CLIENT_JS, /scrollMessageIntoView/);
  assert.match(UI_CLIENT_JS, /scrollIntoView\(\{ behavior: "smooth", block, inline: "nearest" \}\)/);
  assert.match(UI_CLIENT_JS, /scrollMessageIntoView\(state\.lastSubmittedMessageId, "center"\)/);
  assert.match(UI_CLIENT_JS, /scrollMessageIntoView\(state\.lastAssistantMessageId, "nearest"\)/);
  assert.match(UI_CLIENT_JS, /state\.userScrolledAway/);
  assert.match(UI_CLIENT_JS, /isNearPageBottom/);
  assert.match(UI_CLIENT_JS, /typing-dot/);
  assert.match(UI_CLIENT_JS, /state\.activityLabel = "starting\.\.\."/);
  assert.match(UI_CLIENT_JS, /traceLabel/);
  assert.match(UI_CLIENT_JS, /understanding message/);
  assert.match(UI_CLIENT_JS, /loading context/);
  assert.match(UI_CLIENT_JS, /thinking/);
  assert.match(UI_CLIENT_JS, /activity-status/);
  assert.doesNotMatch(UI_CLIENT_JS, /activityStatuses/);
  assert.doesNotMatch(UI_CLIENT_JS, /setInterval/);
  assert.match(UI_CLIENT_JS, /requestAnimationFrame/);
  assert.match(UI_CLIENT_JS, /event: ready/);
  assert.match(UI_CLIENT_JS, /unlockComposerAfterGeneration/);
  assert.match(UI_CLIENT_JS, /syncStreamingBubble/);
  assert.doesNotMatch(UI_CLIENT_JS, /scrollTo\(\{ top: list\.scrollHeight/);
  assert.match(UI_CLIENT_JS, /renderMarkdown/);
  assert.match(UI_CLIENT_JS, /chatStream/);
  assert.match(UI_CLIENT_JS, /\/api\/chat\/stream/);
  assert.match(UI_CLIENT_JS, /parseSseFrame/);
  assert.match(UI_CLIENT_JS, /segment_break/);
  assert.match(UI_CLIENT_JS, /onSegmentBreak/);
  assert.match(UI_CLIENT_JS, /firstTokenReceived/);
  assert.match(UI_CLIENT_JS, /state\.streamingAssistantId/);
  assert.match(UI_CLIENT_JS, /if \(streamedMessage && !streamedMessage\.content && result\.response\) streamedMessage\.content = result\.response/);
  assert.doesNotMatch(UI_CLIENT_JS, /if \(streamedMessage && result\.response\) streamedMessage\.content = result\.response/);
  assert.match(UI_CLIENT_JS, /state\.loading\) return/);
  assert.match(UI_CLIENT_JS, /state\.draft/);
  assert.match(UI_CLIENT_JS, /write next message/);
  assert.match(UI_CLIENT_JS, /if \(state\.loading\) \{\s*event\.preventDefault\(\);\s*return;/);
  assert.doesNotMatch(UI_CLIENT_JS, /textarea id="chat-input"[^']*disabled/);
  assert.match(UI_CLIENT_JS, /console\.warn\("Streaming chat failed; falling back to \/api\/chat"/);
  assert.match(UI_CLIENT_JS, /aria-label="Send message"/);
  assert.match(UI_CLIENT_JS, /send-icon/);
  assert.doesNotMatch(UI_CLIENT_JS, /debug-toggle/);
  assert.doesNotMatch(UI_CLIENT_JS, /> Debug</);
});

test("assistant segment breaks render as separate visual bubbles without showing delimiter", () => {
  const html = renderDiscussPage([
    { role: "assistant", content: "first beat<segment_break>second beat" }
  ]);

  assert.equal(splitAssistantSegments("a<segment_break>b").length, 2);
  assert.doesNotMatch(html, /segment_break/);
  assert.match(html, /first beat/);
  assert.match(html, /second beat/);
  assert.equal((html.match(/message-row assistant/g) ?? []).length, 2);
});

test("markdown renderer supports bold, bullets, numbered lists, inline code, code blocks, and blockquotes", () => {
  const markdown = [
    "**Direct answer.**",
    "",
    "- First move",
    "- Second move",
    "",
    "1. One",
    "2. Two",
    "",
    "Use `proof`.",
    "",
    "> Push harder.",
    "",
    "```ts",
    "const x = 1;",
    "```"
  ].join("\n");

  const html = renderMarkdownToHtml(markdown);

  assert.match(html, /<strong>Direct answer\.<\/strong>/);
  assert.match(html, /<ul><li>First move<\/li><li>Second move<\/li><\/ul>/);
  assert.match(html, /<ol><li>One<\/li><li>Two<\/li><\/ol>/);
  assert.match(html, /<code>proof<\/code>/);
  assert.match(html, /<blockquote>Push harder\.<\/blockquote>/);
  assert.match(html, /<pre><code>const x = 1;<\/code><\/pre>/);
});

test("Today page renders control room sections and proactive buttons", () => {
  const html = renderTodayPage();

  assert.match(html, /Open commitments/);
  assert.match(html, /Current state/);
  assert.match(html, /Cosmic Q priority/);
  assert.match(html, /Morning check-in/);
  assert.match(html, /Product focus push/);
});

test("Memory page renders filters and memory list", () => {
  const html = renderMemoryPage([
    {
      id: "memory-1",
      memoryType: "blindspot",
      title: "Avoids users",
      content: "Founder avoids user conversations.",
      importanceScore: 8,
      confidenceScore: 0.8,
      status: "active"
    }
  ]);

  assert.match(html, /memory-type-filter/);
  assert.match(html, /Avoids users/);
  assert.match(html, /Mark outdated/);
});

test("Cosmic Q page renders grouped company memory", () => {
  const html = renderCosmicQPage([
    {
      id: "memory-1",
      memoryType: "cosmicq_company",
      title: "Positioning update",
      content: "Cosmic Q is focused on AI-native founders.",
      status: "active"
    }
  ]);

  assert.match(html, /Company memory/);
  assert.match(html, /Positioning/);
  assert.equal(groupCosmicQMemory({
    id: "memory-2",
    memoryType: "cosmicq_company",
    title: "Current risk",
    content: "Risk is vague wedge."
  }), "Risks");
});

test("Sources page renders source and persona sections", () => {
  const html = renderSourcesPage([
    {
      title: "Sample Interview",
      url: "https://example.com",
      sourceName: "Example",
      sourceType: "interview",
      primaryOrSecondary: "primary",
      relevanceScore: 8,
      includeInCorpus: "yes",
      topicTags: ["fundraising"]
    }
  ], [
    {
      slug: "sama_foundational",
      title: "Sama Foundational",
      category: "sama_foundational",
      isFoundational: true,
      confidenceScore: 0.8
    }
  ]);

  assert.match(html, /Sources/);
  assert.match(html, /Persona Files/);
  assert.match(html, /Sample Interview/);
  assert.match(html, /Sama Foundational/);
  assert.match(html, /persona-content/);
});

test("UI API client sends chat message and parses assistant response", async () => {
  const calls: Array<{ path: string; init?: RequestInit }> = [];
  const client = createUiApiClient({
    fetchImpl: async (path, init) => {
      calls.push({ path: String(path), init });
      return new Response(JSON.stringify({ response: "Assistant response." }), { status: 200 });
    }
  });

  const result = await client.sendChatMessage({
    message: "Should I raise now?",
    runCritic: true,
    memoryWriteback: true
  }) as { response: string };

  assert.equal(calls[0]?.path, "/api/chat");
  assert.equal(calls[0]?.init?.method, "POST");
  assert.match(String(calls[0]?.init?.body), /Should I raise now/);
  assert.equal(result.response, "Assistant response.");
});

test("UI API client streams chat tokens from SSE", async () => {
  const encoder = new TextEncoder();
  const client = createUiApiClient({
    fetchImpl: async (path, init) => {
      assert.equal(String(path), "/api/chat/stream");
      assert.equal(init?.method, "POST");
      return new Response(encoder.encode([
        "event: token",
        "data: {\"text\":\"hello \"}",
        "",
        "event: segment_break",
        "data: {\"segment\":2}",
        "",
        "event: token",
        "data: {\"text\":\"stream\"}",
        "",
        "event: ready",
        "data: {\"conversation_id\":\"conversation-1\"}",
        "",
        "event: final",
        "data: {\"response\":\"hello stream\"}",
        "",
        ""
      ].join("\n")), {
        status: 200,
        headers: { "content-type": "text/event-stream" }
      });
    }
  });
  const tokens: string[] = [];
  let segmentBreaks = 0;
  let readyConversationId: string | undefined;

  const result = await client.streamChatMessage({
    message: "hey"
  }, {
    onToken: (text) => tokens.push(text),
    onSegmentBreak: () => { segmentBreaks += 1; },
    onReady: (data) => { readyConversationId = data.conversation_id; }
  }) as { response: string };

  assert.deepEqual(tokens, ["hello ", "stream"]);
  assert.equal(segmentBreaks, 1);
  assert.equal(readyConversationId, "conversation-1");
  assert.equal(result.response, "hello stream");
});

test("UI API client handles errors", async () => {
  const client = createUiApiClient({
    fetchImpl: async () => new Response(JSON.stringify({ message: "Nope" }), { status: 500 })
  });

  await assert.rejects(() => client.listMemory(), /Nope/);
});

test("UI API client covers memory, proactive, sources, persona, commitments, and decisions", async () => {
  const paths: string[] = [];
  const client = createUiApiClient({
    fetchImpl: async (path) => {
      paths.push(String(path));
      return new Response("{}", { status: 200 });
    }
  });

  await client.generateProactiveMessage({ type: "morning_checkin" });
  await client.listMemory("current_state");
  await client.createMemory({ memoryType: "belief", title: "Belief", content: "Content" });
  await client.updateMemory("memory-1", { title: "New" });
  await client.markMemoryOutdated("memory-1");
  await client.listCommitments();
  await client.listDecisions();
  await client.listSources({ q: "sam" });
  await client.listPersonaFiles();
  await client.getPersonaFile("sama_foundational");

  assert.deepEqual(paths, [
    "/api/proactive",
    "/api/memory?type=current_state",
    "/api/memory",
    "/api/memory/memory-1",
    "/api/memory/memory-1/outdated",
    "/api/commitments?status=open",
    "/api/decisions",
    "/api/sources?q=sam",
    "/api/persona-files",
    "/api/persona-files/sama_foundational"
  ]);
});
