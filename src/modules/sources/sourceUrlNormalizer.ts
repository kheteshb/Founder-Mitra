const TRACKING_QUERY_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "gclid",
  "fbclid",
  "mc_cid",
  "mc_eid"
]);

export function normalizeSourceUrl(value: string): string {
  const trimmed = value.trim();
  const url = new URL(trimmed);

  for (const param of TRACKING_QUERY_PARAMS) {
    url.searchParams.delete(param);
  }

  if (url.pathname.length > 1) {
    url.pathname = url.pathname.replace(/\/+$/u, "");
  }

  return url.toString();
}

export function isValidSourceUrl(value: string): boolean {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
