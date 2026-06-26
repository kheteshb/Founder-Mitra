import {
  getPersonaFileBySlug,
  listFoundationalPersonaFiles,
  listPersonaFiles,
  listPersonaFilesByCategory
} from "../../db/repositories/personaFiles";
import type { PersonaFile } from "../../db/repositories/personaFiles";
import type { Queryable } from "../../db/repositories/types";
import type { ContextPersonaFile, PersonaSelectionResult } from "./contextTypes";
import { mapPersonaFile } from "./contextTypes";
import type { IntentClassification, Intent } from "./intentTypes";

export interface PersonaContextRepository {
  listFoundationalPersonaFiles(db: Queryable): Promise<PersonaFile[]>;
  listPersonaFiles(db: Queryable): Promise<PersonaFile[]>;
  getPersonaFileBySlug(db: Queryable, slug: string): Promise<PersonaFile | null>;
  listPersonaFilesByCategory(db: Queryable, category: string): Promise<PersonaFile[]>;
}

const defaultRepository: PersonaContextRepository = {
  listFoundationalPersonaFiles,
  listPersonaFiles,
  getPersonaFileBySlug,
  listPersonaFilesByCategory
};

export const ALWAYS_FOUNDATIONAL_SLUGS = [
  "sama_core_character",
  "sama_operating_principles",
  "sama_communication_style",
  "sama_worldview",
  "sama_on_founders"
];

export const FALLBACK_FOUNDATIONAL_PERSONA: ContextPersonaFile = {
  slug: "sama_foundational_fallback",
  title: "Sama Foundational Fallback",
  category: "foundational",
  main_text:
    "# Sama Foundational Fallback\n\nSama Mentor should be direct, concise, specific, ambitious, realistic, and action-oriented. It should push the founder toward clarity, speed, user contact, and hard decisions without pretending to be Sam Altman.",
  content_markdown:
    "# Sama Foundational Fallback\n\nSama Mentor should be direct, concise, specific, ambitious, realistic, and action-oriented. It should push the founder toward clarity, speed, user contact, and hard decisions without pretending to be Sam Altman.",
  is_foundational: true,
  source_ids: [],
  text_length:
    "# Sama Foundational Fallback\n\nSama Mentor should be direct, concise, specific, ambitious, realistic, and action-oriented. It should push the founder toward clarity, speed, user contact, and hard decisions without pretending to be Sam Altman.".length,
  fallback: true
};

export class PersonaContextSelector {
  private readonly db: Queryable;

  private readonly repository: PersonaContextRepository;

  public constructor(db: Queryable, repository: PersonaContextRepository = defaultRepository) {
    this.db = db;
    this.repository = repository;
  }

  public async selectPersonaFiles(intent: IntentClassification): Promise<PersonaSelectionResult> {
    const allPersonaFiles = await this.repository.listPersonaFiles(this.db);
    const foundational = selectAllowlistedFoundationalPersonaFiles(allPersonaFiles);
    const foundationalPersonaFiles = foundational.length > 0
      ? foundational.map((file) => ({
          ...mapPersonaFile(file),
          selection_reason: "allowlisted_foundational"
        }))
      : [FALLBACK_FOUNDATIONAL_PERSONA];
    const seenSlugs = new Set(foundationalPersonaFiles.map((file) => file.slug));
    const relevantCategories = getPersonaCategoriesForIntent(intent);
    const relevantPersonaFiles: ContextPersonaFile[] = [];

    for (const category of relevantCategories) {
      const personaFiles = selectPersonaFilesForCategory(allPersonaFiles, category);

      for (const personaFile of personaFiles) {
        if (!seenSlugs.has(personaFile.slug) && !isCombinedMasterPersonaFile(personaFile)) {
          relevantPersonaFiles.push({
            ...mapPersonaFile(personaFile),
            selection_reason: `intent_category:${category}`
          });
          seenSlugs.add(personaFile.slug);
        }
      }
    }

    const combinedMasterReason = getCombinedMasterReason(intent, relevantPersonaFiles);

    if (combinedMasterReason) {
      const combinedMasterFile = findCombinedMasterPersonaFile(allPersonaFiles);

      if (combinedMasterFile && !seenSlugs.has(combinedMasterFile.slug)) {
        relevantPersonaFiles.push({
          ...mapPersonaFile(combinedMasterFile),
          selection_reason: combinedMasterReason
        });
        seenSlugs.add(combinedMasterFile.slug);
      }
    }

    const combinedMasterLoaded = relevantPersonaFiles.some((file) => isCombinedMasterPersonaFile(file));

    return {
      foundational_persona_files: foundationalPersonaFiles,
      relevant_persona_files: relevantPersonaFiles,
      combined_master_loaded: combinedMasterLoaded,
      combined_master_reason: combinedMasterLoaded ? combinedMasterReason : undefined
    };
  }
}

export function getPersonaCategoriesForIntent(intent: IntentClassification): string[] {
  const primary = intent.primary_intent;
  const sourceGroundingSecondary = intent.secondary_intents[0];

  if (primary === "source_grounding" && sourceGroundingSecondary) {
    return uniqueCategories([
      ...personaCategoriesForSingleIntent(sourceGroundingSecondary),
      "communication_style"
    ]);
  }

  const categories = personaCategoriesForSingleIntent(primary);

  if (primary === "product" && looksLikeOverbuildingRequest(intent)) {
    return uniqueCategories([...categories, "strategy_focus", "situation_responses"]);
  }

  return categories;
}

export function getPersonaSlugsForIntent(intent: IntentClassification): string[] {
  return getPersonaCategoriesForIntent(intent).map((category) => `sama_${category}`);
}

function personaCategoriesForSingleIntent(intent: Intent): string[] {
  switch (intent) {
    case "fundraising":
      return ["fundraising", "investors", "founder_advice", "communication_style"];
    case "product":
      return ["product", "users", "startup_judgment", "founder_advice"];
    case "strategy":
      return ["strategy", "focus", "startup_judgment", "ambition", "contradictions"];
    case "hiring":
      return ["team_talent", "hiring", "leadership", "founder_advice"];
    case "ambition":
      return ["ambition", "scale", "worldview"];
    case "emotional_reset":
      return ["situation_responses", "communication_style", "founder_advice"];
    case "execution":
    case "focus":
      return ["situation_responses", "strategy_focus", "founder_advice", "startup_judgment"];
    default:
      return [];
  }
}

function uniqueCategories(categories: string[]): string[] {
  return categories.filter((category, index) => categories.indexOf(category) === index);
}

export function selectAllowlistedFoundationalPersonaFiles(personaFiles: PersonaFile[]): PersonaFile[] {
  const selected: PersonaFile[] = [];
  const seenSlugs = new Set<string>();

  for (const slug of ALWAYS_FOUNDATIONAL_SLUGS) {
    const exact = personaFiles.find((file) => file.slug === slug && !isCombinedMasterPersonaFile(file));

    if (exact) {
      selected.push(exact);
      seenSlugs.add(exact.slug);
    }
  }

  for (const spec of FOUNDATIONAL_FALLBACK_SPECS) {
    if (selected.some((file) => spec.matches(file))) {
      continue;
    }

    const fallback = personaFiles.find((file) =>
      !seenSlugs.has(file.slug) &&
      !isCombinedMasterPersonaFile(file) &&
      !isExcludedAlwaysFoundationalPersonaFile(file) &&
      spec.matches(file)
    );

    if (fallback) {
      selected.push(fallback);
      seenSlugs.add(fallback.slug);
    }
  }

  return selected;
}

function selectPersonaFilesForCategory(personaFiles: PersonaFile[], category: string): PersonaFile[] {
  const exact = personaFiles.filter((file) => file.category === category);

  if (exact.length > 0) {
    return exact;
  }

  const keywords = CATEGORY_KEYWORDS[category] ?? [category];
  return personaFiles.filter((file) => {
    const haystack = personaSearchText(file);
    return keywords.some((keyword) => haystack.includes(keyword));
  });
}

function getCombinedMasterReason(intent: IntentClassification, relevantPersonaFiles: ContextPersonaFile[]): string | undefined {
  if (isBroadFullPersonaRequest(intent)) {
    return "broad_full_persona_request";
  }

  const requestedSpecificPersona = getPersonaCategoriesForIntent(intent).length > 0;

  if (requestedSpecificPersona && relevantPersonaFiles.length === 0) {
    return "specific_persona_fallback";
  }

  return undefined;
}

function isBroadFullPersonaRequest(intent: IntentClassification): boolean {
  const hints = intent.retrieval_hints.map((hint) => hint.toLowerCase());
  return (
    hints.includes("full") ||
    hints.includes("complete") ||
    hints.includes("entire") ||
    hints.includes("broad") ||
    hints.includes("comprehensive") ||
    hints.includes("combined")
  ) && (hints.includes("persona") || hints.includes("model") || hints.includes("sam") || hints.includes("altman"));
}

function looksLikeOverbuildingRequest(intent: IntentClassification): boolean {
  const hints = intent.retrieval_hints.map((hint) => hint.toLowerCase());
  return ["overbuild", "build", "features", "launch", "dashboard", "tools"].some((hint) => hints.includes(hint));
}

function findCombinedMasterPersonaFile(personaFiles: PersonaFile[]): PersonaFile | undefined {
  return personaFiles.find(isCombinedMasterPersonaFile);
}

export function isCombinedMasterPersonaFile(personaFile: PersonaFile | ContextPersonaFile): boolean {
  const slug = personaFile.slug.toLowerCase();
  const title = personaFile.title.toLowerCase();
  const category = personaFile.category.toLowerCase();
  return (
    slug.includes("combined") ||
    slug.includes("comprehensive") ||
    title.includes("combined") ||
    title.includes("comprehensive") ||
    category === "comprehensive_master"
  );
}

function isExcludedAlwaysFoundationalPersonaFile(personaFile: PersonaFile): boolean {
  const haystack = personaSearchText(personaFile);
  return EXCLUDED_ALWAYS_FOUNDATIONAL_KEYWORDS.some((keyword) => haystack.includes(keyword));
}

function personaSearchText(personaFile: PersonaFile | ContextPersonaFile): string {
  return `${personaFile.slug} ${personaFile.title} ${personaFile.category}`.toLowerCase().replace(/[_-]+/gu, " ");
}

const FOUNDATIONAL_FALLBACK_SPECS: Array<{ matches: (personaFile: PersonaFile) => boolean }> = [
  { matches: (file) => personaSearchText(file).includes("core character") || file.category === "core_character" },
  { matches: (file) => personaSearchText(file).includes("operating principles") || file.category === "operating_principles" },
  { matches: (file) => file.category === "communication_style" || personaSearchText(file).includes("communication style") },
  { matches: (file) => file.slug === "sama_worldview" || file.category === "worldview" || personaSearchText(file).includes("worldview") },
  { matches: (file) => file.category === "founder_advice" || personaSearchText(file).includes("founder") }
];

const CATEGORY_KEYWORDS: Record<string, string[]> = {
  investors: ["investor", "investors", "fundraising"],
  users: ["user", "users", "product"],
  strategy: ["strategy", "strategic"],
  focus: ["focus"],
  hiring: ["hiring", "hire", "team", "talent"],
  leadership: ["leadership", "leader"],
  scale: ["scale", "power law", "ambition"],
  strategy_focus: ["strategy", "focus", "startup judgment"]
};

const EXCLUDED_ALWAYS_FOUNDATIONAL_KEYWORDS = [
  "combined",
  "comprehensive",
  "extra notes",
  "contradiction",
  "ambition",
  "fundraising",
  "product",
  "team",
  "talent",
  "ai and future",
  "strategy",
  "focus",
  "situation response"
];
