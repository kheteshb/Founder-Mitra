import { renderAppShell } from "./views";

export function renderUiHtml(): string {
  return [
    "<!doctype html>",
    "<html lang=\"en\">",
    "<head>",
    "<meta charset=\"utf-8\">",
    "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">",
    "<title>My Mentor</title>",
    "<link rel=\"stylesheet\" href=\"/ui/styles.css\">",
    "</head>",
    "<body>",
    `<div id=\"app\" class=\"app-shell dotted-canvas-bg\">${renderAppShell("discuss")}</div>`,
    "<script src=\"/ui/client.js\"></script>",
    "</body>",
    "</html>"
  ].join("");
}

export const UI_CSS = `
:root {
  color-scheme: light;
  font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  background: #ffffff;
  color: #171717;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body {
  margin: 0;
  min-height: 100vh;
  background-color: #ffffff;
  background-image: radial-gradient(circle at 1px 1px, rgba(0, 0, 0, 0.035) 1px, transparent 0);
  background-size: 22px 22px;
}
button, input, textarea, select { font: inherit; }
button {
  border: 1px solid #dedede;
  border-radius: 999px;
  background: #171717;
  color: #ffffff;
  padding: 0.64rem 0.92rem;
  cursor: pointer;
  transition: background 150ms ease, border-color 150ms ease, color 150ms ease, transform 150ms ease;
}
button:hover:not(:disabled) { transform: translateY(-1px); }
button:disabled { cursor: not-allowed; opacity: 0.55; transform: none; }
button.secondary, .nav-item {
  background: transparent;
  color: #272727;
}
textarea, input, select {
  width: 100%;
  border: 1px solid #e5e5e5;
  border-radius: 16px;
  background: #ffffff;
  color: #171717;
  padding: 0.78rem 0.9rem;
  outline: none;
}
textarea:focus, input:focus, select:focus {
  border-color: #b8b8b8;
  box-shadow: 0 0 0 4px rgba(23, 23, 23, 0.05);
}
.app-shell {
  min-height: 100vh;
}
.dotted-canvas-bg {
  background-color: #ffffff;
  background-image: radial-gradient(circle at 1px 1px, rgba(0, 0, 0, 0.035) 1px, transparent 0);
  background-size: 22px 22px;
}
.app-identity {
  position: fixed;
  top: 1.16rem;
  left: 1.35rem;
  z-index: 45;
  font-size: 0.98rem;
  font-weight: 760;
  letter-spacing: 0;
  color: #171717;
}
.floating-nav-wrap {
  position: fixed;
  top: 1rem;
  left: 50%;
  transform: translateX(-50%);
  z-index: 40;
  width: min(390px, calc(100vw - 1.5rem));
  display: flex;
  justify-content: center;
  pointer-events: none;
}
.floating-nav {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 0.24rem;
  max-width: 100%;
  overflow-x: auto;
  padding: 0.34rem;
  border: 1px solid rgba(220, 220, 220, 0.78);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.78);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  box-shadow: 0 10px 32px rgba(0, 0, 0, 0.06);
}
.nav-item {
  flex: 0 0 auto;
  border-color: transparent;
  padding: 0.54rem 0.88rem;
  font-size: 0.92rem;
  white-space: nowrap;
}
.nav-item.active {
  background: #171717;
  border-color: #171717;
  color: #ffffff;
}
.main {
  width: 100%;
  min-height: 100vh;
  padding: 6.4rem 1.25rem 2rem;
}
.page {
  width: min(1040px, 100%);
  margin: 0 auto;
}
.content-page {
  padding-bottom: 3rem;
}
.page header {
  margin-bottom: 1.6rem;
}
.content-page header {
  max-width: 760px;
}
h1 {
  font-size: clamp(1.85rem, 3vw, 2.55rem);
  line-height: 1.08;
  margin: 0 0 0.45rem;
  letter-spacing: 0;
}
h2 {
  font-size: 1rem;
  margin: 1.6rem 0 0.75rem;
}
h3 {
  letter-spacing: 0;
}
p {
  line-height: 1.65;
}
a {
  color: #111111;
}
.discuss-page {
  width: min(880px, 100%);
  min-height: calc(100vh - 6.4rem);
  display: flex;
  flex-direction: column;
  padding-bottom: 8.8rem;
}
.discuss-header {
  text-align: center;
  margin-top: 0.5rem;
}
.discuss-header p {
  color: #6b6b6b;
  margin: 0;
}
.messages {
  flex: 1 1 auto;
  min-height: 360px;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 1rem 0 1.5rem;
  overflow-y: auto;
  scroll-behavior: smooth;
}
.message-row {
  display: flex;
  width: 100%;
}
.message-row.user {
  justify-content: flex-end;
}
.message-row.assistant {
  justify-content: flex-start;
}
.message-bubble {
  max-width: 80%;
  border-radius: 22px;
  line-height: 1.65;
}
.message-bubble.user {
  max-width: 74%;
  padding: 0.72rem 0.95rem;
  border: 1px solid #ebebeb;
  background: #f5f5f5;
}
.message-bubble.assistant {
  padding: 0.36rem 0.1rem;
  color: #171717;
}
.message-bubble p {
  margin: 0;
}
.markdown-body {
  font-size: 1rem;
}
.markdown-body p,
.markdown-body ul,
.markdown-body ol,
.markdown-body blockquote,
.markdown-body pre {
  margin: 0 0 0.9rem;
}
.markdown-body > :last-child {
  margin-bottom: 0;
}
.markdown-body ul,
.markdown-body ol {
  padding-left: 1.35rem;
}
.markdown-body li {
  margin: 0.28rem 0;
}
.markdown-body strong {
  font-weight: 760;
}
.markdown-body code {
  border-radius: 7px;
  background: #f2f2f2;
  padding: 0.13rem 0.35rem;
  font-size: 0.93em;
}
.markdown-body pre {
  overflow: auto;
  border: 1px solid #e8e8e8;
  border-radius: 16px;
  background: #f7f7f7;
  padding: 0.9rem;
}
.markdown-body pre code {
  display: block;
  background: transparent;
  padding: 0;
}
.markdown-body blockquote {
  border-left: 3px solid #d7d7d7;
  color: #525252;
  padding-left: 0.85rem;
}
.typing-row {
  min-height: 2rem;
  align-items: center;
}
.activity-line {
  display: inline-flex;
  align-items: center;
  gap: 0.48rem;
  min-height: 2rem;
  color: #5f5f5f;
  font-size: 0.92rem;
}
.typing-dot {
  width: 0.58rem;
  height: 0.58rem;
  border-radius: 999px;
  background: #111111;
  animation: blink-dot 1s ease-in-out infinite;
}
@keyframes blink-dot {
  0%, 100% { opacity: 0.2; transform: scale(0.82); }
  50% { opacity: 1; transform: scale(1); }
}
.composer {
  position: fixed;
  left: 50%;
  bottom: 1rem;
  transform: translateX(-50%);
  z-index: 30;
  width: min(880px, calc(100vw - 2rem));
  margin: 0;
}
.composer-shell {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: end;
  gap: 0.5rem;
  border: 1px solid rgba(214, 214, 214, 0.9);
  border-radius: 26px;
  background: rgba(255, 255, 255, 0.9);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  box-shadow: 0 18px 44px rgba(0, 0, 0, 0.09);
  padding: 0.62rem;
}
#chat-input {
  min-height: 2.8rem;
  max-height: 9.5rem;
  resize: none;
  border: 0;
  border-radius: 20px;
  box-shadow: none;
  padding: 0.72rem 0.78rem;
  line-height: 1.45;
}
#chat-input:focus {
  box-shadow: none;
}
.composer-actions {
  display: flex;
  align-items: center;
}
.send-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2.75rem;
  height: 2.75rem;
  padding: 0;
}
.send-icon {
  width: 1.08rem;
  height: 1.08rem;
}
.status,
.empty,
.error-banner {
  color: #6d6d6d;
}
.error-banner {
  width: fit-content;
  max-width: 100%;
  border: 1px solid #f0d0d0;
  border-radius: 16px;
  background: #fff7f7;
  padding: 0.72rem 0.9rem;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6rem;
  margin: 1rem 0 1.7rem;
}
.today-page > section,
.sources-page > section,
.memory-page .list,
.cosmicq-page .list {
  border: 1px solid #eeeeee;
  border-radius: 24px;
  background: #ffffff;
  padding: 1rem;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.035);
}
.list {
  display: grid;
  gap: 0.72rem;
}
.row {
  border: 1px solid #ededed;
  border-radius: 20px;
  background: #ffffff;
  padding: 0.95rem;
}
.row h3 {
  margin: 0 0 0.35rem;
  font-size: 1rem;
}
.row p {
  margin: 0.25rem 0;
}
.row small {
  display: block;
  color: #707070;
  margin: 0.45rem 0;
}
.tabs,
.filters,
.memory-form {
  display: grid;
  gap: 0.72rem;
  margin: 1rem 0;
}
.tabs {
  display: flex;
  flex-wrap: wrap;
}
.markdown-preview {
  white-space: pre-wrap;
  border: 1px solid #ededed;
  border-radius: 20px;
  background: #fbfbfb;
  padding: 1rem;
  overflow: auto;
}
@media (max-width: 760px) {
  .floating-nav-wrap {
    top: 0.65rem;
    width: calc(100vw - 0.8rem);
  }
  .floating-nav {
    justify-content: flex-start;
    border-radius: 24px;
  }
  .app-identity {
    top: 4.35rem;
    left: 1rem;
    font-size: 0.9rem;
  }
  .nav-item {
    padding: 0.5rem 0.68rem;
    font-size: 0.86rem;
  }
  .main {
    padding: 5.5rem 0.9rem 1.25rem;
  }
  .discuss-page {
    padding-bottom: 8.8rem;
  }
  .discuss-header {
    text-align: left;
  }
  .messages {
    min-height: calc(100vh - 17rem);
  }
  .message-bubble,
  .message-bubble.user {
    max-width: 88%;
  }
  .composer {
    width: calc(100vw - 1rem);
    bottom: 0.5rem;
  }
  .composer-shell {
    grid-template-columns: 1fr;
    border-radius: 22px;
  }
  .composer-actions {
    justify-content: space-between;
  }
}
`;

export const UI_CLIENT_JS = `
(() => {
  const state = {
    page: "discuss",
    conversationId: undefined,
    messages: [],
    loading: false,
    error: "",
    draft: "",
    activityLabel: "starting...",
    streamingFallbackUsed: false,
    lastSubmittedMessageId: undefined,
    lastAssistantMessageId: undefined,
    streamingAssistantId: undefined,
    firstTokenReceived: false,
    userScrolledAway: false,
    proactiveMessages: []
  };
  const nav = [
    ["today", "Today"],
    ["discuss", "Discuss"],
    ["cosmicq", "Cosmic Q"]
  ];
  let messageSequence = 0;
  let programmaticScroll = false;
  let windowScrollGuardInstalled = false;
  let streamingSyncRaf = undefined;
  const memoryTypes = ["personal_character", "founder_character", "current_state", "blindspot", "decision", "commitment", "preference", "belief"];
  const api = {
    async request(path, init) {
      const response = await fetch(path, {
        ...init,
        headers: { "content-type": "application/json", ...(init && init.headers ? init.headers : {}) }
      });
      const text = await response.text();
      const body = text ? JSON.parse(text) : {};
      if (!response.ok) throw new Error(body.message || "Request failed");
      return body;
    },
    chat(input) { return this.request("/api/chat", { method: "POST", body: JSON.stringify(input) }); },
    async chatStream(input, handlers) {
      const response = await fetch("/api/chat/stream", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input)
      });
      if (!response.ok) {
        const text = await response.text();
        const body = text ? JSON.parse(text) : {};
        throw new Error(body.message || "Streaming request failed");
      }
      if (!response.body) {
        return await response.json();
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finalBody = undefined;
      while (true) {
        const read = await reader.read();
        buffer += decoder.decode(read.value || new Uint8Array(), { stream: !read.done });
        const frames = buffer.split("\\n\\n");
        buffer = frames.pop() || "";
        for (const frame of frames) {
          const parsed = parseSseFrame(frame);
          if (!parsed) continue;
          if (parsed.event === "token" && parsed.data && typeof parsed.data.text === "string") {
            handlers.onToken(parsed.data.text);
          } else if (parsed.event === "segment_break" && handlers.onSegmentBreak) {
            handlers.onSegmentBreak();
          } else if (parsed.event === "trace" && handlers.onTrace) {
            handlers.onTrace(parsed.data);
          } else if (parsed.event === "ready" && handlers.onReady) {
            handlers.onReady(parsed.data);
          } else if (parsed.event === "final") {
            finalBody = parsed.data;
          } else if (parsed.event === "error") {
            throw new Error(parsed.data && parsed.data.message ? parsed.data.message : "Streaming chat failed");
          }
        }
        if (read.done) break;
      }
      return finalBody || {};
    },
    proactive(input) { return this.request("/api/proactive", { method: "POST", body: JSON.stringify(input) }); },
    memory(type) { return this.request("/api/memory" + (type ? "?type=" + encodeURIComponent(type) : "")); },
    createMemory(input) { return this.request("/api/memory", { method: "POST", body: JSON.stringify(input) }); },
    updateMemory(id, input) { return this.request("/api/memory/" + encodeURIComponent(id), { method: "PATCH", body: JSON.stringify(input) }); },
    outdated(id) { return this.request("/api/memory/" + encodeURIComponent(id) + "/outdated", { method: "POST", body: "{}" }); },
    commitments() { return this.request("/api/commitments?status=open"); },
    decisions() { return this.request("/api/decisions"); },
    sources(params = {}) { const qs = new URLSearchParams(params).toString(); return this.request("/api/sources" + (qs ? "?" + qs : "")); },
    personaFiles() { return this.request("/api/persona-files"); },
    personaFile(slug) { return this.request("/api/persona-files/" + encodeURIComponent(slug)); }
  };
  function esc(value) {
    return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  }
  function renderInlineMarkdown(value) {
    return value
      .replace(/\\[([^\\]]+)\\]\\((https?:\\/\\/[^)\\s]+)\\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
      .replace(/\\\`([^\\\`]+)\\\`/g, "<code>$1</code>")
      .replace(/\\*\\*([^*]+)\\*\\*/g, "<strong>$1</strong>");
  }
  function renderMarkdown(markdown) {
    const fence = String.fromCharCode(96, 96, 96);
    const lines = esc(markdown).replace(/\\r\\n/g, "\\n").replace(/\\r/g, "\\n").trim().split("\\n");
    const html = [];
    let paragraph = [];
    let listItems = [];
    let listType = null;
    let codeLines = [];
    let inCode = false;
    function flushParagraph() {
      if (!paragraph.length) return;
      html.push("<p>" + renderInlineMarkdown(paragraph.join(" ")) + "</p>");
      paragraph = [];
    }
    function flushList() {
      if (!listType || !listItems.length) return;
      html.push("<" + listType + ">" + listItems.map((item) => "<li>" + renderInlineMarkdown(item) + "</li>").join("") + "</" + listType + ">");
      listItems = [];
      listType = null;
    }
    function flushCode() {
      html.push("<pre><code>" + codeLines.join("\\n") + "</code></pre>");
      codeLines = [];
    }
    for (const line of lines) {
      if (line.startsWith(fence)) {
        flushParagraph();
        flushList();
        if (inCode) {
          flushCode();
          inCode = false;
        } else {
          inCode = true;
        }
        continue;
      }
      if (inCode) {
        codeLines.push(line);
        continue;
      }
      const trimmed = line.trim();
      if (!trimmed) {
        flushParagraph();
        flushList();
        continue;
      }
      const heading = trimmed.match(/^(#{1,4})\\s+(.+)$/);
      if (heading) {
        flushParagraph();
        flushList();
        const level = Math.min(heading[1].length + 2, 6);
        html.push("<h" + level + ">" + renderInlineMarkdown(heading[2]) + "</h" + level + ">");
        continue;
      }
      const bullet = trimmed.match(/^[-*]\\s+(.+)$/);
      if (bullet) {
        flushParagraph();
        if (listType !== "ul") flushList();
        listType = "ul";
        listItems.push(bullet[1]);
        continue;
      }
      const numbered = trimmed.match(/^\\d+\\.\\s+(.+)$/);
      if (numbered) {
        flushParagraph();
        if (listType !== "ol") flushList();
        listType = "ol";
        listItems.push(numbered[1]);
        continue;
      }
      const quote = trimmed.match(/^&gt;\\s?(.+)$/);
      if (quote) {
        flushParagraph();
        flushList();
        html.push("<blockquote>" + renderInlineMarkdown(quote[1]) + "</blockquote>");
        continue;
      }
      paragraph.push(trimmed);
    }
    if (inCode) flushCode();
    flushParagraph();
    flushList();
    return html.join("");
  }
  function renderSendIcon() {
    return '<svg class="send-icon" aria-hidden="true" viewBox="0 0 24 24" focusable="false"><path d="M4 11.5 19 4l-7.5 15-1.7-6.3L4 11.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="m10 13 3.5-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  }
  function parseSseFrame(frame) {
    const lines = frame.split("\\n");
    const eventLine = lines.find((line) => line.startsWith("event: "));
    const dataLines = lines.filter((line) => line.startsWith("data: "));
    const event = eventLine ? eventLine.slice(7).trim() : "message";
    if (!dataLines.length) return { event };
    return { event, data: JSON.parse(dataLines.map((line) => line.slice(6)).join("\\n")) };
  }
  function traceLabel(trace) {
    if (trace && typeof trace.label === "string" && trace.label.trim()) return trace.label;
    const step = trace && typeof trace.step === "string" ? trace.step : "";
    const status = trace && typeof trace.status === "string" ? trace.status : "";
    if (step === "response_mode_resolver" || step === "intent_classification") return "understanding message";
    if (step === "escalation_gate") return "deciding how deep to go";
    if (step === "context_build") return status === "running" ? "loading context" : "context ready";
    if (step === "prompt_build") return "preparing response";
    if (step === "generation" || step === "mentor_model_call") return status === "running" ? "thinking" : "response generated";
    if (step === "critic" || step === "conversation_governor" || step === "response_constraint_gate" || step === "response_constraint_gate_final") return "checking response";
    if (step === "memory_writeback") return "updating memory";
    if (step === "save_assistant_message") return "saving conversation";
    return "working";
  }
  function splitAssistantSegments(content) {
    const segments = String(content || "").split(/<segment_break>/gi).map((segment) => segment.trim()).filter(Boolean);
    return segments.length ? segments.slice(0, 3) : [content || ""];
  }
  function nextMessageId(role) {
    messageSequence += 1;
    return role + "-" + Date.now().toString(36) + "-" + messageSequence;
  }
  function ensureStreamingAssistantMessage(assistantMessageId) {
    if (!state.streamingAssistantId) {
      state.streamingAssistantId = assistantMessageId;
      state.firstTokenReceived = true;
      state.messages.push({ id: assistantMessageId, role: "assistant", content: "" });
      renderDiscuss();
    }
  }
  function updateComposerInteractiveState() {
    const button = document.querySelector(".send-button");
    const input = document.getElementById("chat-input");
    if (button) button.disabled = state.loading;
    if (input) {
      input.placeholder = state.loading ? "write next message..." : "What’s the most important founder problem right now?";
    }
  }
  function syncStreamingBubble() {
    const message = state.messages.find((item) => item.id === state.streamingAssistantId);
    if (!message) return;
    const row = document.querySelector('[data-message-id="' + message.id + '"]');
    const body = row && row.querySelector(".markdown-body");
    if (!body) return;
    body.textContent = String(message.content || "").replace(/<segment_break>/gi, "\\n\\n");
    if (state.lastAssistantMessageId === message.id && !state.userScrolledAway) {
      scrollMessageIntoView(message.id, "nearest");
    }
  }
  function scheduleStreamingSync() {
    if (streamingSyncRaf) return;
    streamingSyncRaf = window.requestAnimationFrame(() => {
      streamingSyncRaf = undefined;
      state.lastAssistantMessageId = state.streamingAssistantId;
      syncStreamingBubble();
    });
  }
  function enqueueAssistantToken(text, assistantMessageId) {
    ensureStreamingAssistantMessage(assistantMessageId);
    const message = state.messages.find((item) => item.id === state.streamingAssistantId);
    if (!message || !text) return;
    message.content += text;
    scheduleStreamingSync();
  }
  function unlockComposerAfterGeneration(data) {
    state.loading = false;
    if (data && data.conversation_id) state.conversationId = data.conversation_id;
    updateComposerInteractiveState();
  }
  function shell(content) {
    document.getElementById("app").innerHTML = '<div class="app-identity" aria-label="App identity">My Mentor</div><div class="floating-nav-wrap" aria-label="Main navigation"><nav class="floating-nav">' + nav.map(([id, label]) => '<button class="nav-item ' + (state.page === id ? 'active' : '') + '" data-page="' + id + '">' + label + '</button>').join("") + '</nav></div><main class="main" id="app-main">' + content + '</main>';
    document.querySelectorAll("[data-page]").forEach((button) => button.addEventListener("click", () => { state.page = button.dataset.page; state.error = ""; render(); }));
  }
  function row(title, body, meta, action = "") {
    return '<article class="row"><h3>' + esc(title) + '</h3><p>' + esc(body || "") + '</p><small>' + esc(meta || "") + '</small>' + action + '</article>';
  }
  function autoSizeInput(input) {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 152) + "px";
  }
  function isNearPageBottom() {
    const doc = document.documentElement;
    return window.innerHeight + window.scrollY >= doc.scrollHeight - 260;
  }
  function markManualScroll() {
    if (programmaticScroll) return;
    state.userScrolledAway = !isNearPageBottom();
  }
  function installScrollGuard() {
    if (!windowScrollGuardInstalled) {
      window.addEventListener("scroll", markManualScroll, { passive: true });
      windowScrollGuardInstalled = true;
    }
    const list = document.querySelector(".messages");
    if (list) list.addEventListener("scroll", markManualScroll, { passive: true });
  }
  function scrollMessageIntoView(messageId, block) {
    const message = document.querySelector('[data-message-id="' + messageId + '"]');
    if (!message || !message.scrollIntoView) return;
    programmaticScroll = true;
    message.scrollIntoView({ behavior: "smooth", block, inline: "nearest" });
    window.setTimeout(() => { programmaticScroll = false; }, 700);
  }
  function syncChatScrollAfterRender() {
    requestAnimationFrame(() => {
      if (state.lastSubmittedMessageId) {
        scrollMessageIntoView(state.lastSubmittedMessageId, "center");
        state.lastSubmittedMessageId = undefined;
        state.userScrolledAway = false;
      } else if (state.lastAssistantMessageId && !state.userScrolledAway) {
        scrollMessageIntoView(state.lastAssistantMessageId, "nearest");
        state.lastAssistantMessageId = undefined;
      }
      const input = document.getElementById("chat-input");
      if (input) {
        input.focus();
        autoSizeInput(input);
      }
    });
  }
  function renderDiscuss() {
    const messageHtml = state.messages.length
      ? state.messages.map((m) => {
        const id = esc(m.id || "");
        if (m.role === "user") {
          return '<div class="message-row user" data-message-id="' + id + '" data-role="user"><div class="message-bubble user"><p>' + esc(m.content) + '</p></div></div>';
        }
        return splitAssistantSegments(m.content).map((segment, index) => '<div class="message-row assistant" data-message-id="' + id + (index ? '-' + index : '') + '" data-role="assistant"><div class="message-bubble assistant"><div class="markdown-body">' + renderMarkdown(segment) + '</div></div></div>').join("");
      }).join("")
      : '<p class="empty">Start with the hardest founder question on your mind.</p>';
    const typing = state.loading && !state.firstTokenReceived ? '<div class="message-row assistant typing-row"><div class="activity-line"><span class="typing-dot" aria-hidden="true"></span><span id="activity-status">' + esc(state.activityLabel || "starting...") + '</span></div></div>' : "";
    const error = state.error ? '<div class="error-banner" role="alert">' + esc(state.error) + '</div>' : "";
    shell('<section class="page discuss-page"><header class="discuss-header"><h1>Discuss</h1><p>What’s the most important founder problem right now?</p></header><div class="messages" data-testid="message-list">' + messageHtml + typing + error + '</div><form id="chat-form" class="composer"><div class="composer-shell"><textarea id="chat-input" placeholder="' + (state.loading ? "write next message..." : "What’s the most important founder problem right now?") + '" rows="1">' + esc(state.draft || "") + '</textarea><div class="composer-actions"><button type="submit" class="send-button" aria-label="Send message"' + (state.loading ? " disabled" : "") + '>' + renderSendIcon() + '</button></div></div></form><div id="chat-status" class="status"></div></section>');
    const form = document.getElementById("chat-form");
    const input = document.getElementById("chat-input");
    installScrollGuard();
    input.addEventListener("input", () => {
      state.draft = input.value;
      autoSizeInput(input);
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        if (state.loading) {
          event.preventDefault();
          return;
        }
        event.preventDefault();
        form.requestSubmit();
      }
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (state.loading) return;
      const message = state.draft.trim();
      if (!message) return;
      const userMessageId = nextMessageId("user");
      state.messages.push({ id: userMessageId, role: "user", content: message });
      state.lastSubmittedMessageId = userMessageId;
      state.lastAssistantMessageId = undefined;
      state.streamingAssistantId = undefined;
      state.firstTokenReceived = false;
      state.userScrolledAway = false;
      state.loading = true;
      state.error = "";
      state.draft = "";
      state.activityLabel = "starting...";
      state.streamingFallbackUsed = false;
      streamingSyncRaf = undefined;
      renderDiscuss();
      try {
        let assistantMessageId = nextMessageId("assistant");
        const result = await api.chatStream({ conversation_id: state.conversationId, message, debug: false, runCritic: true, memoryWriteback: true }, {
          onToken(text) {
            enqueueAssistantToken(text, assistantMessageId);
          },
          onSegmentBreak() {
            ensureStreamingAssistantMessage(assistantMessageId);
            const streamed = state.messages.find((item) => item.id === state.streamingAssistantId);
            if (streamed && !String(streamed.content).endsWith("<segment_break>")) {
              streamed.content += "<segment_break>";
              state.lastAssistantMessageId = state.streamingAssistantId;
              renderDiscuss();
            }
          },
          onTrace(trace) {
            state.activityLabel = traceLabel(trace);
            if (state.loading && !state.firstTokenReceived) {
              renderDiscuss();
            }
          },
          onReady(data) {
            unlockComposerAfterGeneration(data);
          }
        });
        state.conversationId = result.conversation_id;
        if (!state.streamingAssistantId) {
          state.streamingAssistantId = assistantMessageId;
          state.messages.push({ id: assistantMessageId, role: "assistant", content: result.response || "" });
        } else {
          const streamedMessage = state.messages.find((item) => item.id === state.streamingAssistantId);
          if (streamedMessage && !streamedMessage.content && result.response) streamedMessage.content = result.response;
        }
        state.lastAssistantMessageId = state.streamingAssistantId;
      } catch (error) {
        state.streamingFallbackUsed = true;
        console.warn("Streaming chat failed; falling back to /api/chat", error);
        try {
          const result = await api.chat({ conversation_id: state.conversationId, message, debug: false, runCritic: true, memoryWriteback: true });
          state.conversationId = result.conversation_id;
          const assistantMessageId = nextMessageId("assistant");
          state.messages.push({ id: assistantMessageId, role: "assistant", content: result.response });
          state.lastAssistantMessageId = assistantMessageId;
        } catch (fallbackError) {
          state.error = "Could not reach Sama. " + fallbackError.message;
        }
      } finally {
        if (streamingSyncRaf) {
          window.cancelAnimationFrame(streamingSyncRaf);
          streamingSyncRaf = undefined;
        }
        syncStreamingBubble();
        state.loading = false;
        state.firstTokenReceived = false;
        state.streamingAssistantId = undefined;
        state.activityLabel = "";
        renderDiscuss();
      }
    });
    syncChatScrollAfterRender();
  }
  async function renderToday() {
    shell('<section class="page today-page content-page"><header><h1>Today</h1><p>A small control room for focus, commitments, and useful pressure.</p></header><div class="actions">' + [["morning_checkin","Morning check-in"],["evening_review","Evening review"],["weekly_review","Weekly review"],["product_focus_push","Product focus push"],["fundraising_followup","Fundraising follow-up"]].map(([type,label]) => '<button data-proactive-type="' + type + '">' + label + '</button>').join("") + '</div><section><h2>Open commitments</h2><div id="today-commitments"><p class="empty">Loading...</p></div></section><section><h2>Current state</h2><div id="today-current-state"><p class="empty">Loading...</p></div></section><section><h2>Cosmic Q priority / risk</h2><div id="today-cosmicq"><p class="empty">Loading...</p></div></section><section><h2>Recent proactive messages</h2><div id="today-proactive">' + (state.proactiveMessages.length ? state.proactiveMessages.map((m) => row(m.event_type, m.message, m.conversation_id || "")).join("") : '<p class="empty">Generated proactive messages will appear here.</p>') + '</div></section></section>');
    document.querySelectorAll("[data-proactive-type]").forEach((button) => button.addEventListener("click", async () => {
      button.textContent = "Generating...";
      button.disabled = true;
      try {
        const result = await api.proactive({ type: button.dataset.proactiveType, conversation_id: state.conversationId, debug: false });
        state.proactiveMessages.unshift(result);
        state.conversationId = result.conversation_id || state.conversationId;
        renderToday();
      } catch (error) { button.textContent = "Try again"; button.disabled = false; }
    }));
    try {
      const [commitments, currentState, cosmicq] = await Promise.all([api.commitments(), api.memory("current_state"), api.memory("cosmicq_company")]);
      document.getElementById("today-commitments").innerHTML = commitments.commitments && commitments.commitments.length ? commitments.commitments.map((c) => row(c.title, c.description || "", c.status + (c.dueAt ? " · due " + c.dueAt : ""))).join("") : '<p class="empty">No open commitments yet. Ask Sama what matters today.</p>';
      document.getElementById("today-current-state").innerHTML = currentState.memories && currentState.memories.length ? currentState.memories.map((m) => row(m.title, m.content, m.updatedAt || "")).join("") : '<p class="empty">No current state memory yet.</p>';
      document.getElementById("today-cosmicq").innerHTML = cosmicq.memories && cosmicq.memories.length ? cosmicq.memories.slice(0, 3).map((m) => row(m.title, m.content, m.updatedAt || "")).join("") : '<p class="empty">No Cosmic Q memory yet.</p>';
    } catch { /* keep empty states */ }
  }
  function memoryForm(defaultType) {
    return '<form class="memory-form" id="memory-form"><input name="memoryType" value="' + defaultType + '"><input name="title" placeholder="Title"><textarea name="content" placeholder="Memory content"></textarea><button type="submit">Save memory</button></form>';
  }
  async function renderMemoryPage(type, cosmicq) {
    shell('<section class="page ' + (cosmicq ? "cosmicq-page" : "memory-page") + ' content-page"><header><h1>' + (cosmicq ? "Cosmic Q" : "Memory") + '</h1><p>' + (cosmicq ? "Company memory." : "Founder and user memory.") + '</p></header>' + (cosmicq ? "" : '<label>Filter <select id="memory-type-filter">' + memoryTypes.map((t) => '<option value="' + t + '"' + (t === type ? " selected" : "") + '>' + t + '</option>').join("") + '</select></label>') + memoryForm(cosmicq ? "cosmicq_company" : type) + '<div id="memory-list"><p class="empty">Loading...</p></div></section>');
    const load = async () => {
      try {
        const result = await api.memory(cosmicq ? "cosmicq_company" : type);
        document.getElementById("memory-list").innerHTML = result.memories && result.memories.length ? result.memories.map((m) => row(m.title, m.content, m.memoryType + " · importance " + m.importanceScore + " · " + m.status, '<button data-outdated="' + m.id + '">Mark outdated</button>')).join("") : '<p class="empty">' + (cosmicq ? "No Cosmic Q memory yet. Add the current company context." : "No memories in this category yet.") + '</p>';
        document.querySelectorAll("[data-outdated]").forEach((button) => button.addEventListener("click", async () => { await api.outdated(button.dataset.outdated); load(); }));
      } catch (error) { document.getElementById("memory-list").innerHTML = '<p class="empty">Could not load memory.</p>'; }
    };
    document.getElementById("memory-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      await api.createMemory({ memoryType: String(form.get("memoryType")), title: String(form.get("title")), content: String(form.get("content")), status: "active" });
      event.currentTarget.reset();
      load();
    });
    const filter = document.getElementById("memory-type-filter");
    if (filter) filter.addEventListener("change", () => { state.page = "memory"; renderMemoryPage(filter.value, false); });
    load();
  }
  async function renderSources() {
    shell('<section class="page sources-page content-page"><header><h1>Sources</h1><p>Source metadata and generated persona files.</p></header><div class="filters"><input id="source-search" placeholder="Search sources"><button id="source-search-button">Search</button></div><section><h2>Sources</h2><div id="source-list"><p class="empty">Loading...</p></div></section><section><h2>Persona Files</h2><div id="persona-list"><p class="empty">Loading...</p></div><pre id="persona-content" class="markdown-preview"></pre></section></section>');
    const loadSources = async () => {
      const q = document.getElementById("source-search").value;
      const result = await api.sources(q ? { q } : {});
      document.getElementById("source-list").innerHTML = result.sources && result.sources.length ? result.sources.map((s) => row(s.title, (s.sourceName || "Unknown") + " · " + (s.sourceType || "unknown"), (s.topicTags || []).join(", "))).join("") : '<p class="empty">No sources imported yet. Run source import first.</p>';
    };
    document.getElementById("source-search-button").addEventListener("click", loadSources);
    try {
      const result = await api.personaFiles();
      document.getElementById("persona-list").innerHTML = result.personaFiles && result.personaFiles.length ? result.personaFiles.map((p) => row(p.title, p.slug + " · " + p.category, p.isFoundational ? "foundational" : "", '<button data-persona="' + p.slug + '">Open</button>')).join("") : '<p class="empty">No persona files generated yet. Run generate:persona.</p>';
      document.querySelectorAll("[data-persona]").forEach((button) => button.addEventListener("click", async () => { const result = await api.personaFile(button.dataset.persona); document.getElementById("persona-content").textContent = result.personaFile.contentMarkdown || ""; }));
      loadSources();
    } catch { /* keep empty states */ }
  }
  function render() {
    if (state.page === "discuss") renderDiscuss();
    else if (state.page === "today") renderToday();
    else if (state.page === "cosmicq") renderMemoryPage("cosmicq_company", true);
    else if (state.page === "memory") renderMemoryPage("current_state", false);
    else renderSources();
  }
  render();
})();
`;
