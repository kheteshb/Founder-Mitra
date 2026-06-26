import type {
  BudgetSectionReport,
  ContextBudgetReport,
  ContextBundle
} from "./contextTypes";
import { getPersonaMainText } from "./contextTypes";

export class ContextBudgetManager {
  public applyBudget(bundle: ContextBundle, maxWords = 6000): ContextBundle {
    const workingBundle = cloneBundle(bundle);
    truncateTextBearingItems(workingBundle);
    let reports = buildReports(workingBundle);

    if (getTotalWords(reports) > maxWords) {
      for (const section of LOW_TO_HIGH_PRIORITY_SECTIONS) {
        while (getTotalWords(reports) > maxWords && getSectionItems(workingBundle, section).length > 0) {
          getSectionItems(workingBundle, section).pop();
          reports = buildReports(workingBundle, reports);
        }
      }
    }

    workingBundle.budget_report = {
      max_words: maxWords,
      total_words: getTotalWords(reports),
      sections: reports
    };

    return workingBundle;
  }
}

const REPORT_SECTIONS: Array<keyof ContextBundle> = [
  "core_system_identity",
  "foundational_persona_files",
  "memory_documents",
  "relevant_user_memories",
  "active_commitments",
  "cosmicq_context",
  "relevant_persona_files",
  "recent_conversation_messages",
  "recent_decisions",
  "relevant_source_chunks"
];

const LOW_TO_HIGH_PRIORITY_SECTIONS: Array<keyof ContextBundle> = [
  "relevant_source_chunks",
  "recent_conversation_messages",
  "recent_decisions",
  "active_commitments",
  "relevant_persona_files",
  "cosmicq_context",
  "relevant_user_memories",
  "memory_documents",
  "foundational_persona_files"
];

export function approximateWordCount(value: unknown): number {
  if (typeof value === "string") {
    return countWords(value);
  }

  if (Array.isArray(value)) {
    return value.reduce((sum, item) => sum + approximateWordCount(item), 0);
  }

  if (value && typeof value === "object") {
    return countWords(JSON.stringify(value));
  }

  return 0;
}

function buildReports(
  bundle: ContextBundle,
  previousReports: BudgetSectionReport[] = []
): BudgetSectionReport[] {
  return REPORT_SECTIONS.map((section) => {
    const value = bundle[section];
    const itemCount = Array.isArray(value) ? value.length : value ? 1 : 0;
    const previous = previousReports.find((report) => report.section === section);
    const originalItemCount = previous ? previous.item_count + previous.dropped_item_count : itemCount;

    return {
      section,
      item_count: itemCount,
      approximate_words: approximateWordCount(value),
      truncated: itemCount < originalItemCount || hasTruncatedItems(value),
      dropped_item_count: Math.max(0, originalItemCount - itemCount)
    };
  });
}

function getTotalWords(reports: BudgetSectionReport[]): number {
  return reports.reduce((sum, report) => sum + report.approximate_words, 0);
}

function getSectionItems(bundle: ContextBundle, section: keyof ContextBundle): unknown[] {
  const value = bundle[section];
  return Array.isArray(value) ? value : [];
}

function hasTruncatedItems(value: unknown): boolean {
  return Array.isArray(value) && value.some((item) =>
    Boolean(item && typeof item === "object" && "truncated" in item && item.truncated)
  );
}

function cloneBundle(bundle: ContextBundle): ContextBundle {
  return {
    ...bundle,
    foundational_persona_files: [...bundle.foundational_persona_files],
    relevant_persona_files: [...bundle.relevant_persona_files],
    memory_documents: [...(bundle.memory_documents ?? [])],
    relevant_user_memories: [...bundle.relevant_user_memories],
    cosmicq_context: [...bundle.cosmicq_context],
    active_commitments: [...bundle.active_commitments],
    recent_decisions: [...bundle.recent_decisions],
    recent_conversation_messages: [...bundle.recent_conversation_messages],
    relevant_source_chunks: [...bundle.relevant_source_chunks],
    response_rules: [...bundle.response_rules],
    combined_master_loaded: bundle.combined_master_loaded,
    combined_master_reason: bundle.combined_master_reason,
    budget_report: {
      ...bundle.budget_report,
      sections: [...bundle.budget_report.sections]
    }
  };
}

function countWords(value: string): number {
  return value.trim().split(/\s+/u).filter(Boolean).length;
}

function truncateTextBearingItems(bundle: ContextBundle): void {
  bundle.foundational_persona_files = bundle.foundational_persona_files.map((file) =>
    truncatePersonaFile(file, 220)
  );
  bundle.relevant_persona_files = bundle.relevant_persona_files.map((file) =>
    truncatePersonaFile(file, 450)
  );
  bundle.memory_documents = (bundle.memory_documents ?? []).map((document) => {
    const truncated = truncateWords(document.main_text, 650);

    return {
      ...document,
      main_text: truncated.text,
      text_length: truncated.text.length,
      truncated: document.truncated || truncated.truncated,
      original_text_length: document.original_text_length ?? document.main_text.length
    };
  });
  bundle.relevant_source_chunks = bundle.relevant_source_chunks.map((chunk) => {
    const truncated = truncateWords(chunk.text, 350);

    return {
      ...chunk,
      text: truncated.text,
      excerpt_length: truncated.text.length,
      truncated: chunk.truncated || truncated.truncated,
      original_text_length: chunk.original_text_length ?? chunk.text.length
    };
  });
}

function truncatePersonaFile<T extends { main_text?: string; content_markdown?: string; text_length?: number; truncated?: boolean; original_text_length?: number }>(
  file: T,
  maxWords: number
): T {
  const text = getPersonaMainText(file);
  const truncated = truncateWords(text, maxWords);

  return {
    ...file,
    main_text: truncated.text,
    content_markdown: truncated.text,
    text_length: truncated.text.length,
    truncated: file.truncated || truncated.truncated,
    original_text_length: file.original_text_length ?? text.length
  };
}

function truncateWords(text: string, maxWords: number): { text: string; truncated: boolean } {
  const words = text.trim().split(/\s+/u).filter(Boolean);

  if (words.length <= maxWords) {
    return { text, truncated: false };
  }

  return {
    text: `${words.slice(0, maxWords).join(" ")}\n\n[Truncated for context budget.]`,
    truncated: true
  };
}
