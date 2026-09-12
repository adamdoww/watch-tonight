/**
 * Countries live here, not in a migration. Adding the UK and US was an edit to this array
 * plus a populate run — no schema change, which is architecture rule 4 paying off.
 *
 * Italy was removed 2026-09-12. It was a development fixture, never a launch market, and
 * its availability data had gone stale. GB and US are the launch markets, each populated
 * with `--top=2000` rather than in full — see populate-catalog's header for why that fits
 * inside the free tier when two full catalogs would not.
 */
export const SUPPORTED_COUNTRIES = ['GB', 'US'] as const;

/**
 * Spec: "Only major global streaming services are supported. No country-specific or
 * regional services." This is that whitelist, intersected at bootstrap with whatever
 * the API actually reports for the country — so listing a service that Italy lacks is
 * harmless.
 *
 * Deliberately excluded as regional: now (Sky IT), infinity, raiplay, timvision, discovery.
 */
export const GLOBAL_SERVICE_IDS = [
  'netflix',
  'prime',
  'disney',
  'apple',
  'paramount',
  'hbo',
  'hulu',
] as const;

/**
 * Language whitelist. `show_original_language` is an INCLUSION filter accepting one
 * language per call, so the catalog is populated once per entry here and anything
 * outside the list is never fetched — which also means it costs no quota.
 *
 * Chosen to exclude Indian and Chinese cinema while keeping the acclaimed
 * international movies the quiz already surfaces (Spanish and Korean thrillers).
 */
export const LANGUAGE_WHITELIST = ['en', 'it', 'es', 'fr', 'ko', 'ja', 'de'] as const;

/** Only these two are ever stored. rent, buy and addon are discarded at sync. */
export const STORED_OPTION_TYPES = ['subscription', 'free'] as const;

/** Catalog filter syntax the API expects: `<service_id>.<type>`, max 32 per query. */
export function catalogsFor(serviceIds: string[]): string[] {
  return serviceIds.flatMap((id) => STORED_OPTION_TYPES.map((t) => `${id}.${t}`));
}

export function parseArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of argv) {
    const m = a.match(/^--([^=]+)(?:=(.*))?$/);
    if (m) out[m[1]] = m[2] ?? 'true';
  }
  return out;
}
