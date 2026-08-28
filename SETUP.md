# Watch Tonight — setup

## What you need to do

### 1. Create the Supabase project
1. <https://supabase.com/dashboard> → **New project**
2. Region: **London (`eu-west-2`)** — see below. **This cannot be changed later.**
3. Save the database password somewhere safe
4. **Settings → API Keys**, copy these into `.env`:
   - `Project URL` → `EXPO_PUBLIC_SUPABASE_URL`
   - **Publishable** key (`sb_publishable_…`) → `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   - **Secret** key (`sb_secret_…`) → `SUPABASE_SECRET_KEY`  ← never `EXPO_PUBLIC_`

   Use the new publishable/secret keys, **not** the legacy `anon`/`service_role` JWTs —
   those are deprecated and removed at the end of 2026.

> **Why London, and why it matters:** a Supabase project's region is fixed at creation.
> Changing it later means creating a second project and migrating (`supabase db dump` →
> `db push`), which is doable but not a toggle.
>
> Latency is not the deciding factor — a quiz makes only a handful of DB round trips, and
> the Anthropic call dominates regardless. **GDPR is.** You're in Italy, first users are EU,
> and the UK holds an EU adequacy decision, so London serves EU and UK users cleanly while
> sitting ~78ms from US East (vs ~92ms for Frankfurt).
>
> | Region | UK | Italy | US East |
> |---|---|---|---|
> | **eu-west-2 London** | ~8ms | ~30ms | ~78ms |
> | eu-central-1 Frankfurt | ~15ms | ~18ms | ~92ms |
> | us-east-1 Virginia | ~75ms | ~100ms | ~10ms |
>
> Pick `us-east-1` instead only if the US will be the dominant market rather than the third
> one — that trades EU data residency away. If one region is ever not enough, Pro-plan read
> replicas serve reads from a second region without migrating.

### 2. Add your two API keys to `.env`
- `STREAMING_AVAILABILITY_API_KEY` — your RapidAPI key
- `ANTHROPIC_API_KEY` — from console.anthropic.com

### 3. Google OAuth — not needed until Phase 3
Skip for now.

## What happens then

```bash
supabase link --project-ref <ref>   # connect the CLI
supabase db push                    # apply the 4 migrations

npm run catalog:bootstrap -- --country=IT              # ~2 requests
npm run catalog:populate  -- --country=IT --max-requests=100   # measured, resumable
```

The populate run prints how many API requests it consumed. That number decides when
the UK and US get added, and whether the free tier stretches or the $49 tier is needed.

## Commands

| Command | What it does |
|---|---|
| `npm run web` | Expo on web |
| `npm run ios` | Expo on iOS (Expo Go on your phone — no Xcode needed) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run catalog:bootstrap -- --country=IT` | Services + genres. ~2 requests. |
| `npm run catalog:populate -- --country=IT --max-requests=N` | Initial catalog. Capped, resumable. |
| `npm run catalog:sync -- --country=IT` | Incremental sync. Not on a cron yet — run manually during dev. |
| `npm run quiz -- --persona=tired` | Full main quiz, end to end. |
| `npm run quiz -- --persona=gripping --refresh=3` | Proves refreshes 1 and 2 cost nothing. |
| `npm run quiz:similar -- --title="Fight Club"` | Movie-based quiz (Flow 2). |

Personas: `tired`, `gripping`, `family`, `datenight`, `curious`, `friends`.

## Language whitelist

`en, it, es, fr, ko, ja, de` — set in `scripts/lib/config.ts`. The API's
`show_original_language` is an *inclusion* filter taking one language per call, so
populate walks the list once per language and records which one each film came back
under. Anything outside the list is never fetched, so it costs no quota.

**Pending:** the Italian catalog was populated before this existed, so its 15,435 films
are untagged. On Sept 1 (quota reset) re-run the full populate — every whitelisted film
gets tagged, and whatever remains untagged is by definition outside the list.

`/changes` has no language parameter, so nightly sync can't tag new films. A monthly
whitelist re-populate (~700 requests) keeps the tags accurate.

## Quota safety

The API quota is a hard cap with no overage — exceeding it blocks access until the next
cycle. So `populate` never runs unbounded:

- `--max-requests=N` is enforced inside the API client, not trusted to the loop
- on hitting the ceiling it checkpoints its cursor and exits as `partial`
- rerunning the same command resumes from that checkpoint
- `--restart` ignores the checkpoint and starts over
