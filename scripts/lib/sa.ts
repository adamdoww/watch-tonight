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
  imageSet?: { verticalPoster?: Record<string, string> };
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

  constructor(
    private readonly maxRequests: number,
    private readonly throttleMs = 250,
  ) {}

  private async get<T>(path: string, params: Record<string, string | undefined>): Promise<T> {
    if (this.requestCount >= this.maxRequests) throw new RequestBudgetExhausted(this.maxRequests);

    const url = new URL(`${serverEnv.saBaseUrl}${path}`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);

    // Retry only on transient conditions. A 4xx other than 429 is a bug, not a blip.
    for (let attempt = 0; ; attempt++) {
      this.requestCount++;
      const res = await fetch(url, { headers: { 'X-API-Key': serverEnv.saApiKey } });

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

  /** Initial catalog population. Movies only. 20 shows per page. */
  searchFilters(args: { country: string; catalogs: string[]; language?: string; cursor?: string }) {
    return this.get<{ shows: Show[]; hasMore: boolean; nextCursor?: string }>(
      '/shows/search/filters',
      {
        country: args.country,
        show_type: 'movie',
        catalogs: args.catalogs.join(','),
        show_original_language: args.language,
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
