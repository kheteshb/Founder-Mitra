const ISOLATED_TRANSCRIPT_ARTIFACTS = new Set(["[music]", "[applause]"]);

export function cleanSourceDocumentText(rawText: string): string {
  return rawText
    .replace(/\r\n?/gu, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/gu, " ").trim())
    .filter((line) => !isSafeTranscriptArtifact(line))
    .join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}

function isSafeTranscriptArtifact(line: string): boolean {
  if (!line) {
    return false;
  }

  if (ISOLATED_TRANSCRIPT_ARTIFACTS.has(line.toLowerCase())) {
    return true;
  }

  return /^\[?\d{1,2}:\d{2}(?::\d{2})?\]?$/u.test(line);
}
