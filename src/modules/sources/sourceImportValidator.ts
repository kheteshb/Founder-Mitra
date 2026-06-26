import type {
  InvalidSourceImportRow,
  ParsedSourceImportRow,
  SourceImportValidationResult,
  ValidSourceImportRow
} from "./sourceImportTypes";
import { isValidSourceUrl, normalizeSourceUrl } from "./sourceUrlNormalizer";

const PRIMARY_OR_SECONDARY_VALUES = new Set(["primary", "secondary", "unknown"]);
const INCLUDE_IN_CORPUS_VALUES = new Set(["yes", "maybe", "no"]);

export function validateSourceImportRows(rows: ParsedSourceImportRow[]): SourceImportValidationResult {
  const validRows: ValidSourceImportRow[] = [];
  const invalidRows: InvalidSourceImportRow[] = [];

  for (const row of rows) {
    const validation = validateSourceImportRow(row);

    if ("sourceInput" in validation) {
      validRows.push(validation);
    } else {
      invalidRows.push(validation);
    }
  }

  return {
    validRows,
    invalidRows
  };
}

export function validateSourceImportRow(row: ParsedSourceImportRow): ValidSourceImportRow | InvalidSourceImportRow {
  const errors: string[] = [];
  const raw = row.raw;

  if (!isRecord(raw)) {
    return {
      rowNumber: row.rowNumber,
      raw,
      errors: ["row must be an object"]
    };
  }

  const title = normalizeRequiredString(getField(raw, "title"));
  const rawUrl = normalizeRequiredString(getField(raw, "url"));
  let normalizedUrl = rawUrl;

  if (!title) {
    errors.push("title is required");
  }

  if (!rawUrl) {
    errors.push("url is required");
  } else if (!isValidSourceUrl(rawUrl)) {
    errors.push("url must be a valid http or https URL");
  } else {
    normalizedUrl = normalizeSourceUrl(rawUrl);
  }

  const primaryOrSecondary = normalizeEnumField(
    getField(raw, "primary_or_secondary", "primaryOrSecondary"),
    PRIMARY_OR_SECONDARY_VALUES,
    "primary_or_secondary",
    errors
  );
  const includeInCorpus = normalizeEnumField(
    getField(raw, "include_in_corpus", "includeInCorpus"),
    INCLUDE_IN_CORPUS_VALUES,
    "include_in_corpus",
    errors
  );
  const relevanceScore = normalizeRelevanceScore(getField(raw, "relevance_score", "relevanceScore"), errors);
  const transcriptAvailable = normalizeBooleanField(
    getField(raw, "transcript_available", "transcriptAvailable"),
    "transcript_available",
    errors
  );
  const topicTags = normalizeTopicTags(getField(raw, "topic_tags", "topicTags"));
  const publishedAt = normalizePublishedAt(getField(raw, "published_at", "publishedAt"), errors);
  const rawMetadataJson = normalizeRawMetadataJson(getField(raw, "raw_metadata_json", "rawMetadataJson"), errors);

  if (errors.length > 0) {
    return {
      rowNumber: row.rowNumber,
      raw,
      title: title || undefined,
      url: rawUrl || undefined,
      errors
    };
  }

  return {
    rowNumber: row.rowNumber,
    raw,
    title,
    url: normalizedUrl,
    sourceInput: {
      title,
      url: normalizedUrl,
      sourceName: normalizeOptionalString(getField(raw, "source_name", "sourceName")),
      authorOrHost: normalizeOptionalString(getField(raw, "author_or_host", "authorOrHost")),
      publishedAt,
      sourceType: normalizeOptionalString(getField(raw, "source_type", "sourceType")),
      primaryOrSecondary,
      transcriptAvailable: transcriptAvailable ?? false,
      transcriptUrl: normalizeOptionalString(getField(raw, "transcript_url", "transcriptUrl")),
      videoAudioUrl: normalizeOptionalString(getField(raw, "video_audio_url", "videoAudioUrl")),
      approximateLength: normalizeOptionalString(getField(raw, "approximate_length", "approximateLength")),
      topicTags,
      relevanceScore,
      includeInCorpus: includeInCorpus ?? "maybe",
      inclusionReason: normalizeOptionalString(getField(raw, "inclusion_reason", "inclusionReason")),
      rawMetadataJson
    }
  };
}

function normalizeRequiredString(value: unknown): string {
  return typeof value === "string" ? value.trim() : value == null ? "" : String(value).trim();
}

function normalizeOptionalString(value: unknown): string | null {
  const normalized = normalizeRequiredString(value);
  return normalized ? normalized : null;
}

function normalizeEnumField(
  value: unknown,
  allowedValues: Set<string>,
  fieldName: string,
  errors: string[]
): string | null {
  const normalized = normalizeRequiredString(value).toLowerCase();

  if (!normalized) {
    return null;
  }

  if (!allowedValues.has(normalized)) {
    errors.push(`${fieldName} must be one of ${Array.from(allowedValues).join(", ")}`);
    return null;
  }

  return normalized;
}

function normalizeRelevanceScore(value: unknown, errors: string[]): number | null {
  const normalized = normalizeRequiredString(value);

  if (!normalized) {
    return null;
  }

  const score = Number(normalized);

  if (!Number.isInteger(score) || score < 1 || score > 10) {
    errors.push("relevance_score must be an integer from 1 to 10");
    return null;
  }

  return score;
}

function normalizeBooleanField(value: unknown, fieldName: string, errors: string[]): boolean | null {
  if (typeof value === "boolean") {
    return value;
  }

  const normalized = normalizeRequiredString(value).toLowerCase();

  if (!normalized) {
    return null;
  }

  if (["true", "yes", "y", "1"].includes(normalized)) {
    return true;
  }

  if (["false", "no", "n", "0"].includes(normalized)) {
    return false;
  }

  errors.push(`${fieldName} must be true/false or yes/no`);
  return null;
}

function normalizeTopicTags(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeRequiredString(item)).filter(Boolean);
  }

  const normalized = normalizeRequiredString(value);

  if (!normalized) {
    return [];
  }

  return normalized
    .split(/[;,]/u)
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function normalizePublishedAt(value: unknown, errors: string[]): Date | null {
  const normalized = normalizeRequiredString(value);

  if (!normalized) {
    return null;
  }

  const date = new Date(normalized);

  if (Number.isNaN(date.getTime())) {
    errors.push("published_at must be a valid date");
    return null;
  }

  return date;
}

function normalizeRawMetadataJson(value: unknown, errors: string[]): Record<string, unknown> {
  if (value == null || value === "") {
    return {};
  }

  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;

      if (isRecord(parsed)) {
        return parsed;
      }

      errors.push("raw_metadata_json must be a JSON object");
      return {};
    } catch {
      errors.push("raw_metadata_json must be valid JSON");
      return {};
    }
  }

  if (isRecord(value)) {
    return value;
  }

  errors.push("raw_metadata_json must be a JSON object");
  return {};
}

function getField(raw: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(raw, key)) {
      return raw[key];
    }
  }

  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
