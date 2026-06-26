export type UiPage = "discuss" | "today" | "cosmicq" | "memory" | "sources";

export const NAV_ITEMS: Array<{ id: UiPage; label: string }> = [
  { id: "today", label: "Today" },
  { id: "discuss", label: "Discuss" },
  { id: "cosmicq", label: "Cosmic Q" }
];

export interface ChatMessageView {
  role: "user" | "assistant";
  content: string;
}

export interface MemoryView {
  id: string;
  memoryType: string;
  title: string;
  content: string;
  importanceScore?: number;
  confidenceScore?: number | null;
  status?: string;
  updatedAt?: string;
}

export interface SourceView {
  title: string;
  url: string;
  sourceName?: string | null;
  sourceType?: string | null;
  primaryOrSecondary?: string | null;
  relevanceScore?: number | null;
  includeInCorpus?: string;
  topicTags?: string[];
}

export interface PersonaFileView {
  slug: string;
  title: string;
  category: string;
  isFoundational: boolean;
  confidenceScore?: number | null;
  updatedAt?: string;
  contentMarkdown?: string;
}

export function renderAppShell(activePage: UiPage = "discuss"): string {
  return [
    "<div class=\"app-identity\" aria-label=\"App identity\">My Mentor</div>",
    "<div class=\"floating-nav-wrap\" aria-label=\"Main navigation\">",
    "<nav class=\"floating-nav\">",
    NAV_ITEMS.map((item) =>
      `<button class=\"nav-item${item.id === activePage ? " active" : ""}\" data-page=\"${item.id}\">${escapeHtml(item.label)}</button>`
    ).join(""),
    "</nav>",
    "</div>",
    "<main class=\"main\" id=\"app-main\">",
    renderPage(activePage),
    "</main>"
  ].join("");
}

export function renderPage(page: UiPage): string {
  switch (page) {
    case "today":
      return renderTodayPage();
    case "cosmicq":
      return renderCosmicQPage();
    case "memory":
      return renderMemoryPage();
    case "sources":
      return renderSourcesPage();
    case "discuss":
    default:
      return renderDiscussPage();
  }
}

export function renderDiscussPage(messages: ChatMessageView[] = []): string {
  const messageHtml = messages.length > 0
    ? messages.map((message) => {
      if (message.role === "user") {
        return `<div class=\"message-row user\"><div class=\"message-bubble user\"><p>${escapeHtml(message.content)}</p></div></div>`;
      }

      return renderAssistantMessageSegments(message.content);
    }).join("")
    : "<p class=\"empty\">Start with the hardest founder question on your mind.</p>";

  return [
    "<section class=\"page discuss-page\">",
    "<header class=\"discuss-header\"><h1>Discuss</h1><p>What’s the most important founder problem right now?</p></header>",
    `<div class=\"messages\" data-testid=\"message-list\">${messageHtml}</div>`,
    "<form id=\"chat-form\" class=\"composer\">",
    "<div class=\"composer-shell\">",
    "<textarea id=\"chat-input\" placeholder=\"What’s the most important founder problem right now?\" rows=\"1\"></textarea>",
    "<div class=\"composer-actions\">",
    `<button type=\"submit\" class=\"send-button\" aria-label=\"Send message\">${renderSendIcon()}</button>`,
    "</div>",
    "</div>",
    "</form>",
    "<div id=\"chat-status\" class=\"status\"></div>",
    "</section>"
  ].join("");
}

function renderAssistantMessageSegments(content: string): string {
  return splitAssistantSegments(content)
    .map((segment) => `<div class=\"message-row assistant\"><div class=\"message-bubble assistant\"><div class=\"markdown-body\">${renderMarkdownToHtml(segment)}</div></div></div>`)
    .join("");
}

export function splitAssistantSegments(content: string): string[] {
  const segments = content.split(/<segment_break>/giu).map((segment) => segment.trim()).filter(Boolean);
  return segments.length > 0 ? segments.slice(0, 3) : [content];
}

export function renderTodayPage(): string {
  return [
    "<section class=\"page today-page content-page\">",
    "<header><h1>Today</h1><p>A small control room for focus, commitments, and useful pressure.</p></header>",
    "<div class=\"actions\" id=\"proactive-actions\">",
    proactiveButton("morning_checkin", "Morning check-in"),
    proactiveButton("evening_review", "Evening review"),
    proactiveButton("weekly_review", "Weekly review"),
    proactiveButton("product_focus_push", "Product focus push"),
    proactiveButton("fundraising_followup", "Fundraising follow-up"),
    "</div>",
    "<section><h2>Open commitments</h2><div id=\"today-commitments\"><p class=\"empty\">No open commitments yet. Ask Sama what matters today.</p></div></section>",
    "<section><h2>Current state</h2><div id=\"today-current-state\"><p class=\"empty\">No current state memory yet.</p></div></section>",
    "<section><h2>Cosmic Q priority / risk</h2><div id=\"today-cosmicq\"><p class=\"empty\">No Cosmic Q memory yet.</p></div></section>",
    "<section><h2>Recent proactive messages</h2><div id=\"today-proactive\"><p class=\"empty\">Generated proactive messages will appear here.</p></div></section>",
    "</section>"
  ].join("");
}

export function renderCosmicQPage(memories: MemoryView[] = []): string {
  return [
    "<section class=\"page cosmicq-page content-page\">",
    "<header><h1>Cosmic Q</h1><p>Company memory: vision, product, market, positioning, team, investors, roadmap, risks.</p></header>",
    renderMemoryForm("cosmicq_company"),
    memories.length > 0 ? renderMemoryList(memories) : "<p class=\"empty\">No Cosmic Q memory yet. Add the current company context.</p>",
    "</section>"
  ].join("");
}

export function renderMemoryPage(memories: MemoryView[] = []): string {
  return [
    "<section class=\"page memory-page content-page\">",
    "<header><h1>Memory</h1><p>Founder and user memory. Keep it useful. Keep it current.</p></header>",
    "<label>Filter <select id=\"memory-type-filter\">",
    ["personal_character", "founder_character", "current_state", "blindspot", "decision", "commitment", "preference", "belief"]
      .map((type) => `<option value=\"${type}\">${type}</option>`).join(""),
    "</select></label>",
    renderMemoryForm("current_state"),
    memories.length > 0 ? renderMemoryList(memories) : "<p class=\"empty\">No memories in this category yet.</p>",
    "</section>"
  ].join("");
}

export function renderSourcesPage(sources: SourceView[] = [], personaFiles: PersonaFileView[] = []): string {
  return [
    "<section class=\"page sources-page content-page\">",
    "<header><h1>Sources</h1><p>Visibility into source metadata and generated persona files.</p></header>",
    "<div class=\"tabs\"><button data-source-tab=\"sources\">Sources</button><button data-source-tab=\"persona\">Persona Files</button></div>",
    "<section><h2>Sources</h2>",
    sources.length > 0 ? renderSourceList(sources) : "<p class=\"empty\">No sources imported yet. Run source import first.</p>",
    "</section>",
    "<section><h2>Persona Files</h2>",
    personaFiles.length > 0 ? renderPersonaList(personaFiles) : "<p class=\"empty\">No persona files generated yet. Run generate:persona.</p>",
    "<pre id=\"persona-content\" class=\"markdown-preview\"></pre>",
    "</section>",
    "</section>"
  ].join("");
}

export function groupCosmicQMemory(memory: MemoryView): string {
  const text = `${memory.title} ${memory.content}`.toLowerCase();

  for (const group of ["Vision", "Product", "Users", "Market", "Positioning", "Team", "Investors", "Roadmap", "Risks"]) {
    if (text.includes(group.toLowerCase()) || (group === "Risks" && text.includes("risk"))) {
      return group;
    }
  }

  return "Other";
}

function renderMemoryForm(defaultType: string): string {
  return [
    "<form class=\"memory-form\" id=\"memory-form\">",
    `<input name=\"memoryType\" value=\"${defaultType}\" aria-label=\"Memory type\">`,
    "<input name=\"title\" placeholder=\"Title\" aria-label=\"Memory title\">",
    "<textarea name=\"content\" placeholder=\"Memory content\" aria-label=\"Memory content\"></textarea>",
    "<button type=\"submit\">Save memory</button>",
    "</form>"
  ].join("");
}

function renderMemoryList(memories: MemoryView[]): string {
  return `<div class=\"list\">${memories.map((memory) => {
    const group = memory.memoryType === "cosmicq_company" ? ` <span>${groupCosmicQMemory(memory)}</span>` : "";
    return `<article class=\"row\" data-memory-id=\"${escapeHtml(memory.id)}\"><h3>${escapeHtml(memory.title)}${group}</h3><p>${escapeHtml(memory.content)}</p><small>${escapeHtml(memory.memoryType)} · importance ${memory.importanceScore ?? 5} · confidence ${memory.confidenceScore ?? "n/a"} · ${escapeHtml(memory.status ?? "active")}</small><button data-outdated=\"${escapeHtml(memory.id)}\">Mark outdated</button></article>`;
  }).join("")}</div>`;
}

function renderSourceList(sources: SourceView[]): string {
  return `<div class=\"list\">${sources.map((source) => `<article class=\"row\"><h3><a href=\"${escapeHtml(source.url)}\" target=\"_blank\" rel=\"noreferrer\">${escapeHtml(source.title)}</a></h3><p>${escapeHtml(source.sourceName ?? "Unknown source")} · ${escapeHtml(source.sourceType ?? "unknown")} · ${escapeHtml(source.primaryOrSecondary ?? "unknown")}</p><small>relevance ${source.relevanceScore ?? "n/a"} · ${escapeHtml(source.includeInCorpus ?? "maybe")} · ${(source.topicTags ?? []).map(escapeHtml).join(", ")}</small></article>`).join("")}</div>`;
}

function renderPersonaList(personaFiles: PersonaFileView[]): string {
  return `<div class=\"list\">${personaFiles.map((file) => `<article class=\"row\"><h3>${escapeHtml(file.title)}</h3><p>${escapeHtml(file.slug)} · ${escapeHtml(file.category)}${file.isFoundational ? " · foundational" : ""}</p><small>confidence ${file.confidenceScore ?? "n/a"} · updated ${escapeHtml(file.updatedAt ?? "")}</small><button data-persona-slug=\"${escapeHtml(file.slug)}\">Open</button></article>`).join("")}</div>`;
}

function proactiveButton(type: string, label: string): string {
  return `<button data-proactive-type=\"${type}\">${escapeHtml(label)}</button>`;
}

function renderSendIcon(): string {
  return [
    "<svg class=\"send-icon\" aria-hidden=\"true\" viewBox=\"0 0 24 24\" focusable=\"false\">",
    "<path d=\"M4 11.5 19 4l-7.5 15-1.7-6.3L4 11.5Z\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linejoin=\"round\"/>",
    "<path d=\"m10 13 3.5-3.5\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\"/>",
    "</svg>"
  ].join("");
}

export function renderMarkdownToHtml(markdown: string): string {
  const lines = escapeHtml(markdown).replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim().split("\n");
  const html: string[] = [];
  let paragraph: string[] = [];
  let listItems: string[] = [];
  let listType: "ul" | "ol" | null = null;
  let codeLines: string[] = [];
  let inCode = false;

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    html.push(`<p>${renderInlineMarkdown(paragraph.join(" "))}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (!listType || listItems.length === 0) return;
    html.push(`<${listType}>${listItems.map((item) => `<li>${renderInlineMarkdown(item)}</li>`).join("")}</${listType}>`);
    listItems = [];
    listType = null;
  };
  const flushCode = () => {
    html.push(`<pre><code>${codeLines.join("\n")}</code></pre>`);
    codeLines = [];
  };

  for (const line of lines) {
    if (line.startsWith("```")) {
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

    const heading = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      flushList();
      const level = Math.min((heading[1] ?? "").length + 2, 6);
      html.push(`<h${level}>${renderInlineMarkdown(heading[2] ?? "")}</h${level}>`);
      continue;
    }

    const bullet = trimmed.match(/^[-*]\s+(.+)$/);
    if (bullet) {
      flushParagraph();
      if (listType !== "ul") flushList();
      listType = "ul";
      listItems.push(bullet[1] ?? "");
      continue;
    }

    const numbered = trimmed.match(/^\d+\.\s+(.+)$/);
    if (numbered) {
      flushParagraph();
      if (listType !== "ol") flushList();
      listType = "ol";
      listItems.push(numbered[1] ?? "");
      continue;
    }

    const quote = trimmed.match(/^&gt;\s?(.+)$/);
    if (quote) {
      flushParagraph();
      flushList();
      html.push(`<blockquote>${renderInlineMarkdown(quote[1] ?? "")}</blockquote>`);
      continue;
    }

    paragraph.push(trimmed);
  }

  if (inCode) flushCode();
  flushParagraph();
  flushList();

  return html.join("");
}

function renderInlineMarkdown(value: string): string {
  return value
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, "<a href=\"$2\" target=\"_blank\" rel=\"noreferrer\">$1</a>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;");
}
