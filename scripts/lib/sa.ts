import { serverEnv } from './env';

/** Raised when the run hits its --max-requests ceiling. Caller should checkpoint and exit cleanly. */
export class RequestBudgetExhausted extends Error {
  constructor(public readonly limit: number) {
    super(`Request budget of ${limit} exhausted`);
    this.name = 'RequestBudgetExhausted';
  }
}

export type Genre = { id: string; name: string };

export type StreamingOption = {
  service: { id: string; name: string; imageSet?: Record<string, string> };
  type: 'subscription' | 'free' | 'rent' | 'buy' | 'addon';
  expiresOn?: number | null; // unix seconds
  /**
   * The title's page inside the provider. An ordinary https URL, and that is the point —
   * the providers register these hosts as universal/app links, so opening one lands in the
   * native app when it is installed.
   */
  link?: string | null;
  /** Straight into playback. Only some options carry one. */
  videoLink?: string | null;
};

export type Show = {
  itemType: string;
  showType: 'movie' | 'series';
  id: string;
  imdbId?: string | null;
  tmdbId?: string | null;
  title: string;
  originalTitle?: string | null;
  overview?: string | null;
  releaseYear?: number | null;
  runtime?: number | null;
  rating?: number | null;
  genres?: Genre[];
  imageSet?: {
    verticalPoster?: Record<string, string>;
    // Measured 2026-08-31: 1080x607 or 1080x810. Arrives in the same response the populate
    // already pays for, so capturing it costs no extra requests.
    horizontalBackdrop?: Record<string, string>;
  };
  streamingOptions?: Record<string, StreamingOption[]>;
};

export type ChangeItem = {
  changeType: 'new' | 'updated' | 'removed' | 'expiring' | 'upcoming';
  itemType: string;
  showId: string;
  showType?: 'movie' | 'series';
  service?: { id: string };
  streamingOptionType?: StreamingOption['type'];
  timestamp?: number | null;
};

/**
 * Streaming Availability API client.
 *
 * Every call is counted and hard-capped. The quota is a hard limit with no overage —
 * exceeding it blocks access until the next cycle — so the ceiling is enforced here
 * rather than trusted to the caller.
 */
export class StreamingAvailability {
  requestCount = 0;

  /**
   * The account's real monthly position, read off every response rather than tracked here.
   * `--max-requests` only bounds ONE run; this is the number that actually matters, because
   * the quota is a hard cap with no overage shared across every run in the month.
   *
   *   x-quota-granted: 1000   x-quota-used: 134   x-quota-reset: 2026-10-01T00:00:00Z
   */
  quota: { granted: number; used: number; reset: string } | null = null;

  constructor(
    private readonly maxRequests: number,
    private readonly throttleMs = 250,
  ) {}

  /** Requests left this month, or null if no response has been seen yet. */
  get quotaRemaining(): number | null {
    return this.quota ? this.quota.granted - this.quota.used : null;
  }

  private async get<T>(path: string, params: Record<string, string | undefined>): Promise<T> {
    if (this.requestCount >= this.maxRequests) throw new RequestBudgetExhausted(this.maxRequests);

    const url = new URL(`${serverEnv.saBaseUrl}${path}`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);

    // Retry only on transient conditions. A 4xx other than 429 is a bug, not a blip.
    for (let attempt = 0; ; attempt++) {
      this.requestCount++;
      const res = await fetch(url, { headers: { 'X-API-Key': serverEnv.saApiKey } });

      const granted = Number(res.headers.get('x-quota-granted'));
      const used = Number(res.headers.get('x-quota-used'));
      if (Number.isFinite(granted) && Number.isFinite(used) && granted > 0) {
        this.quota = { granted, used, reset: res.headers.get('x-quota-reset') ?? '' };
      }

      if (res.ok) {
        if (this.throttleMs) await sleep(this.throttleMs);
        return (await res.json()) as T;
      }

      const body = await res.text().catch(() => '');
      const transient = res.status === 429 || res.status >= 500;
      if (!transient || attempt >= 4) {
        throw new Error(`SA API ${res.status} on ${path}: ${body.slice(0, 300)}`);
      }
      await sleep(Math.min(2 ** attempt * 1000, 15_000));
    }
  }

  countries() {
    return this.get<Record<string, { countryCode: string; name: string; services: SvcRaw[] }>>(
      '/countries',
      {},
    );
  }

  genres() {
    return this.get<Genre[]>('/genres', {});
  }

  /**
   * One show by id. Costs ONE request, which is the point: it exists so a single movie can
   * be refreshed without paying for a whole populate pass. The full catalog must still go
   * through searchFilters — 15,535 of these would be fifteen times the monthly quota.
   */
  show(id: string) {
    return this.get<Show>(`/shows/${encodeURIComponent(id)}`, {});
  }

  /** Initial catalog population. Movies only. 20 shows per page. */
  searchFilters(args: {
    country: string;
    catalogs: string[];
    language?: string;
    cursor?: string;
    /**
     * Lower bound on the show's aggregated 0-100 rating.
     *
     * The reason this exists is quota. /shows/{id} takes ONE id per request and there is no
     * batch endpoint, so refreshing a named set of 2,000 movies costs 2,000 requests —
     * worse than re-populating the whole catalog. Narrowing the SEARCH instead keeps the
     * ~20-movies-per-request rate, which is the only way a targeted pass is cheaper than a
     * full one.
     */
    ratingMin?: number;
    /**
     * Sort order. `rating` with `orderDirection: 'desc'` is what makes a "top N movies"
     * pass possible at all: the API reports no total count, so without an ordering the
     * only way to bound a populate is a rating floor whose yield you cannot predict.
     * Ordered, the cost is exactly N / 20 requests and the run stops when it has N.
     *
     * Verified against the live API 2026-09-12 for gb and us — the cursor comes back as
     * `<id>:<rating>`, descending.
     */
    orderBy?: 'original_title' | 'rating' | 'popularity';
    orderDirection?: 'asc' | 'desc';
  }) {
    return this.get<{ shows: Show[]; hasMore: boolean; nextCursor?: string }>(
      '/shows/search/filters',
      {
        country: args.country,
        show_type: 'movie',
        catalogs: args.catalogs.join(','),
        show_original_language: args.language,
        rating_min: args.ratingMin?.toString(),
        order_by: args.orderBy,
        order_direction: args.orderDirection,
        cursor: args.cursor,
      },
    );
  }

  /**
   * Nightly incremental sync. 25 changes per page.
   * NOTE: change_type takes exactly ONE value per call, so new/updated/removed are three calls.
   */
  changes(args: {
    country: string;
    changeType: 'new' | 'updated' | 'removed';
    catalogs: string[];
    from: number;
    cursor?: string;
  }) {
    return this.get<{
      changes: ChangeItem[];
      shows: Record<string, Show>;
      hasMore: boolean;
      nextCursor?: string;
    }>('/changes', {
      country: args.country,
      change_type: args.changeType,
      item_type: 'show',
      show_type: 'movie',
      catalogs: args.catalogs.join(','),
      from: String(args.from),
      cursor: args.cursor,
    });
  }
}

export type SvcRaw = {
  id: string;
  name: string;
  imageSet?: { lightThemeImage?: string; darkThemeImage?: string; whiteImage?: string };
  streamingOptionTypes?: string[];
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
