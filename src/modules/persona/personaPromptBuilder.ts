import type { PersonaCategoryConfig, SelectedPersonaChunk } from "./personaGenerationTypes";

export function buildPersonaGenerationPrompt(
  config: PersonaCategoryConfig,
  chunks: SelectedPersonaChunk[]
): string {
  const sourceEvidence = buildSourceEvidenceBlock(chunks);
  const chunkBlock = chunks
    .map((chunk, index) => {
      return [
        `### Chunk ${index + 1}`,
        `source_id: ${chunk.sourceId}`,
        `source_title: ${chunk.sourceTitle}`,
        `source_url: ${chunk.sourceUrl}`,
        `source_type: ${chunk.sourceType ?? "unknown"}`,
        `primary_or_secondary: ${chunk.primaryOrSecondary ?? "unknown"}`,
        `topic_tags: ${chunk.topicTags.join(", ") || "none"}`,
        `chunk_index: ${chunk.chunkIndex}`,
        "",
        chunk.chunkText
      ].join("\n");
    })
    .join("\n\n---\n\n");

  return [
    `Generate the Sama persona markdown file for category: ${config.slug}.`,
    "",
    `Title: ${config.title}`,
    `Purpose: ${config.description}`,
    `Focus: ${config.promptFocus}`,
    "",
    "Use only the provided source chunks. Do not fabricate claims. Do not use outside knowledge.",
    "Every Core Claim must include confidence, supporting source IDs, and a short evidence note.",
    "If evidence is weak, mark confidence as low or omit the claim.",
    "Include contradictions and tensions when the chunks support them.",
    "Produce markdown only. Do not include JSON, code fences, prefaces, or commentary.",
    "Avoid generic startup advice that is not grounded in the provided chunks.",
    "",
    "The markdown must include exactly these top-level sections:",
    `# ${config.title}`,
    "## Purpose",
    "## Core Claims",
    "## Behavioral Patterns",
    "## Do Rules",
    "## Don't Rules",
    "## Situation Triggers",
    "## Contradictions / Tensions",
    "## Source Evidence",
    "## Confidence Notes",
    "",
    "For Core Claims, use bullets with this shape:",
    "- claim: <grounded claim>",
    "  confidence: high|medium|low",
    "  supporting_source_ids: <comma-separated source IDs>",
    "  evidence_note: <short note>",
    "",
    "Available source evidence:",
    sourceEvidence,
    "",
    "Source chunks:",
    chunkBlock
  ].join("\n");
}

function buildSourceEvidenceBlock(chunks: SelectedPersonaChunk[]): string {
  const sources = new Map<string, SelectedPersonaChunk>();

  for (const chunk of chunks) {
    if (!sources.has(chunk.sourceId)) {
      sources.set(chunk.sourceId, chunk);
    }
  }

  return Array.from(sources.values())
    .map((source) => `- ${source.sourceId}: ${source.sourceTitle} (${source.sourceUrl})`)
    .join("\n");
}
