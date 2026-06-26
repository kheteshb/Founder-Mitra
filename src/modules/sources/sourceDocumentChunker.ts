import type {
  ChunkSourceDocumentOptions,
  PreparedDocumentChunk
} from "./sourceDocumentTypes";

const DEFAULT_TARGET_WORDS = 1000;
const DEFAULT_OVERLAP_WORDS = 100;
const CHUNKING_STRATEGY = "paragraph-aware-v1";

export function chunkSourceDocumentText(
  cleanedText: string,
  options: ChunkSourceDocumentOptions
): PreparedDocumentChunk[] {
  const targetWords = normalizePositiveInteger(options.targetWords, DEFAULT_TARGET_WORDS);
  const overlapWords = normalizeNonNegativeInteger(options.overlapWords, DEFAULT_OVERLAP_WORDS);
  const paragraphs = cleanedText
    .split(/\n{2,}/u)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let currentParagraphs: string[] = [];
  let currentWordCount = 0;

  for (const paragraph of paragraphs) {
    const paragraphWordCount = countWords(paragraph);

    if (paragraphWordCount > targetWords) {
      flushCurrentChunk(chunks, currentParagraphs);
      currentParagraphs = [];
      currentWordCount = 0;

      for (const splitChunk of splitLongParagraph(paragraph, targetWords, overlapWords)) {
        chunks.push(splitChunk);
      }
      continue;
    }

    if (currentParagraphs.length > 0 && currentWordCount + paragraphWordCount > targetWords) {
      const previousText = joinParagraphs(currentParagraphs);
      chunks.push(previousText);
      currentParagraphs = makeOverlapParagraphs(previousText, overlapWords);
      currentWordCount = countWords(joinParagraphs(currentParagraphs));
    }

    currentParagraphs.push(paragraph);
    currentWordCount += paragraphWordCount;
  }

  flushCurrentChunk(chunks, currentParagraphs);

  if (chunks.length === 0 && cleanedText.trim()) {
    chunks.push(cleanedText.trim());
  }

  return chunks.map((text, index) => {
    const wordCount = countWords(text);

    return {
      chunkIndex: index,
      text,
      tokenCountEstimate: estimateTokenCount(text),
      metadataJson: {
        source_id: options.sourceId,
        content_type: options.contentType,
        chunking_strategy: CHUNKING_STRATEGY,
        character_count: text.length,
        word_count: wordCount
      }
    };
  });
}

export function estimateTokenCount(text: string): number {
  const wordCount = countWords(text);
  return Math.max(1, Math.ceil(wordCount * 1.33));
}

export function countWords(text: string): number {
  const matches = text.trim().match(/\S+/gu);
  return matches?.length ?? 0;
}

export function getDefaultChunkingOptions(): { targetWords: number; overlapWords: number } {
  return {
    targetWords: DEFAULT_TARGET_WORDS,
    overlapWords: DEFAULT_OVERLAP_WORDS
  };
}

function splitLongParagraph(paragraph: string, targetWords: number, overlapWords: number): string[] {
  const words = paragraph.split(/\s+/u).filter(Boolean);
  const chunks: string[] = [];
  const step = Math.max(1, targetWords - overlapWords);

  for (let start = 0; start < words.length; start += step) {
    const chunkWords = words.slice(start, start + targetWords);

    if (chunkWords.length === 0) {
      break;
    }

    chunks.push(chunkWords.join(" "));

    if (start + targetWords >= words.length) {
      break;
    }
  }

  return chunks;
}

function flushCurrentChunk(chunks: string[], currentParagraphs: string[]): void {
  if (currentParagraphs.length > 0) {
    chunks.push(joinParagraphs(currentParagraphs));
  }
}

function makeOverlapParagraphs(previousText: string, overlapWords: number): string[] {
  if (overlapWords <= 0) {
    return [];
  }

  const words = previousText.split(/\s+/u).filter(Boolean);
  const overlapText = words.slice(-overlapWords).join(" ").trim();

  return overlapText ? [overlapText] : [];
}

function joinParagraphs(paragraphs: string[]): string {
  return paragraphs.join("\n\n").trim();
}

function normalizePositiveInteger(value: number | undefined, fallback: number): number {
  return Number.isInteger(value) && value !== undefined && value > 0 ? value : fallback;
}

function normalizeNonNegativeInteger(value: number | undefined, fallback: number): number {
  return Number.isInteger(value) && value !== undefined && value >= 0 ? value : fallback;
}
