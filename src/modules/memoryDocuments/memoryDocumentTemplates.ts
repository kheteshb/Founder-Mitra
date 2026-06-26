import type { MemoryDocumentTemplate, MemoryDocumentType } from "./memoryDocumentTypes";

export const DEFAULT_MEMORY_OWNER_ID = "cosmicq_founder";

export const DEFAULT_MEMORY_DOCUMENTS: MemoryDocumentTemplate[] = [
  {
    memoryType: "personal_persona",
    slug: "personal_persona_memory",
    title: "Personal Persona Memory — How the Founder Thinks, Communicates, Feels, and Operates Personally",
    mainText: `# Personal Persona Memory

## Nature and Temperament

## Thinking Style

## Communication Preferences

## Likes and Dislikes

## Habits and Energy Patterns

## Emotional Patterns Under Pressure

## Personal Strengths

## Personal Frictions

## Open Questions

## Last Updated
`
  },
  {
    memoryType: "founder_persona",
    slug: "founder_persona_memory",
    title: "Founder Persona Memory — Founder Beliefs, Ambition, Execution, Judgment, and Blindspots",
    mainText: `# Founder Persona Memory

## Core Founder Traits

## Beliefs and Worldview

## Ambition Pattern

## Execution Pattern

## Strategic Judgment

## Storytelling and Fundraising

## Ruthlessness and Speed

## Strengths

## Weaknesses and Blindspots

## Repeated Patterns

## Open Questions

## Last Updated
`
  },
  {
    memoryType: "cosmicq_progress",
    slug: "cosmicq_progress_memory",
    title: "Cosmic Q Progress Memory — Company Evolution, Product, Users, Funding, Hiring, and Strategy",
    mainText: `# Cosmic Q Progress Memory

## Vision

## Product

## Users and Customer Segments

## Wedge and Positioning

## Market

## Team and Hiring

## Fundraising and Investors

## Roadmap

## Major Decisions

## Progress and Learnings

## Risks

## Open Questions

## Last Updated
`
  },
  {
    memoryType: "current_working",
    slug: "current_working_memory",
    title: "Current Working Memory — Active Priorities, Bottlenecks, Advice, Execution, and Open Loops",
    mainText: `# Current Working Memory

## Current Priority

## Current Bottleneck

## Active Problems

## Recent Sama Advice

## Active Commitments

## Execution Status

## What Is Working

## What Is Not Working

## Open Loops

## Next Actions

## Last Updated
`
  }
];

export function getDefaultMemoryDocument(memoryType: MemoryDocumentType): MemoryDocumentTemplate {
  const template = DEFAULT_MEMORY_DOCUMENTS.find((document) => document.memoryType === memoryType);

  if (!template) {
    throw new Error(`Unknown memory document type "${memoryType}".`);
  }

  return template;
}

export function getRequiredSectionHeadings(memoryType: MemoryDocumentType): string[] {
  return getDefaultMemoryDocument(memoryType).mainText
    .split(/\r?\n/u)
    .filter((line) => line.startsWith("## "))
    .map((line) => line.trim());
}
