/**
 * Display names for the countries we support. Which countries those ARE comes from
 * country_service in the database — this only puts a readable name on the code, so
 * adding the UK and US stays a config change plus a sync run, never a migration.
 */
const NAMES: Record<string, string> = {
  IT: 'Italy',
  GB: 'United Kingdom',
  US: 'United States',
};

export function countryName(code: string): string {
  return NAMES[code] ?? code;
}

