import { supabase } from './supabase';

export type ServiceCount = {
  serviceId: string;
  name: string;
  eligible: number;
  /** The catalog's dark-theme wordmark. Null falls the UI back to the name as text. */
  logoUrl: string | null;
};

/**
 * How many movies are waiting on each of the user's services, counted under exactly the
 * same rules as the total in the ring — see count_eligible_by_service().
 *
 * These do not sum to the total, and should not: a movie on both Netflix and Prime is
 * one movie to watch but counts once for each service.
 */
export async function serviceCounts(): Promise<ServiceCount[]> {
  const { data, error } = await supabase.rpc('count_eligible_by_service');
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as { service_id: string; service_name: string; eligible: number }[];
  if (rows.length === 0) return [];

  // Logos are not on the function's return, so they are looked up by the ids it gave —
  // which keeps the counting and the branding in separate, replaceable places.
  const { data: logos, error: logoError } = await supabase
    .from('service')
    .select('id, logo_url')
    .in(
      'id',
      rows.map((r) => r.service_id),
    );
  if (logoError) throw new Error(logoError.message);

  const byId = new Map((logos ?? []).map((s) => [s.id as string, s.logo_url as string | null]));

  return rows.map((r) => ({
    serviceId: r.service_id,
    name: r.service_name,
    eligible: Number(r.eligible),
    logoUrl: byId.get(r.service_id) ?? null,
  }));
}

/**
 * The wall is only worth having if the movies on it are ones people recognise, so it is
 * drawn from the best-rated slice of what the user can actually watch rather than from
 * an arbitrary page of the catalog.
 *
 * 70 is the floor because the catalog's aggregated rating is the only fame signal it
 * carries, and 70 is where naff stops: on Netflix and Prime in Italy it leaves 652
 * movies, headed by The Dark Knight, LOTR, Fight Club, Interstellar and The Matrix.
 * Ace Ventura sits at 68, 63 and 24 — below the floor by Adam's explicit instruction,
 * and it can never climb back over it.
 */
const MIN_RATING = 70;

/** Ranked pool the wall is sampled from. Wide enough to vary, tight enough to stay famous. */
const POOL = 120;

/**
 * Poster art for the home screen's ground, from movies available to this user on their
 * services in their country.
 *
 * Decoration only. These are not suggestions, nothing here reaches the matching engine,
 * and the user is never invited to pick one — the point of the screen is that they do
 * not have to. One Postgres read, no API call.
 */
export async function posterWall(
  countryCode: string,
  serviceIds: string[],
  take = 12,
): Promise<string[]> {
  /*
   * No services chosen means every service the country carries — the same rule
   * 20260922140000_all_services_fallback.sql applies to the ring, the service row and the
   * quiz. Here that is simply the absence of the service filter: availability rows exist
   * only for services the catalog carries, so country alone is the whole country.
   *
   * Returning [] instead, as this did, left the band empty on a screen whose numbers had
   * already filled in — which read as the art failing to load rather than as a setting
   * nobody had chosen.
   */
  const query = supabase
    .from('movie')
    .select('poster_url, rating, availability!inner(service_id, country_code)')
    .eq('availability.country_code', countryCode);

  const { data, error } = await (serviceIds.length > 0
    ? query.in('availability.service_id', serviceIds)
    : query
  )
    .not('poster_url', 'is', null)
    .gte('rating', MIN_RATING)
    .order('rating', { ascending: false })
    .limit(POOL);
  if (error) throw new Error(error.message);

  const urls = [...new Set((data ?? []).map((r) => r.poster_url as string))];

  // Shuffled so the wall differs between opens rather than being the same twelve every
  // night — the pool is already ranked, so any sample of it is a famous one.
  for (let i = urls.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [urls[i], urls[j]] = [urls[j], urls[i]];
  }

  return urls.slice(0, take);
}
