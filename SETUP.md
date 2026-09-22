# Watch Tonight — setup

Everything a fresh clone needs, and the gotchas that each cost a failed build.

## 1. Install

```bash
npm install          # postinstall applies patches/expo-modules-jsi+57.0.6.patch
```

**Node 22 or later is required.** `@supabase/supabase-js` reaches for a native WebSocket at
`createClient()`, which Node 20 does not have — every script in `scripts/` then dies on import
before running a line of its own. Development is on Node 24.

⚠ **A fresh clone is missing artwork.** Two directories hold licensed poster images and are
gitignored, so they are never committed:

```bash
npm run assets:welcome     # the welcome screen's poster wall. Needs cwebp (brew install webp)
```

Without it the welcome screen renders an empty wall. `site/posters/` is the same situation for
the website — re-download before deploying from a clean checkout, or you publish empty boxes.

## 2. Environment

Copy `.env.example` to `.env` and fill it in. `.env` is gitignored and must stay that way —
**this repository is public.**

| Variable | Where it comes from |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | Supabase → Settings → API Keys → Project URL |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | the `sb_publishable_…` key. Safe in the app bundle |
| `SUPABASE_SECRET_KEY` | the `sb_secret_…` key. **Never prefix it `EXPO_PUBLIC_`** |
| `STREAMING_AVAILABILITY_API_KEY` | Movie of the Night → console → API key |
| `STREAMING_AVAILABILITY_BASE_URL` | `https://api.movieofthenight.com/v4` |
| `ANTHROPIC_API_KEY` | console.anthropic.com. Pay-as-you-go, separate from Claude Code |
| `SYNC_ALERT_EMAIL` | where a failed nightly sync reports to |
| `RESEND_API_KEY` | Resend → API Keys → **Sending access**. Only used for sync alerts |
| `SUPABASE_ACCESS_TOKEN` | only for `supabase link` / `db push` outside an interactive shell |

⚠ **Use the new publishable/secret keys, not the legacy `anon`/`service_role` JWTs** — those
are deprecated and removed at the end of 2026.

⚠ **The API is Movie of the Night DIRECT, not RapidAPI.** Header `X-API-Key`. A RapidAPI key
will not work.

⚠ **The Resend key here is a SECOND key**, separate from the one in Supabase's SMTP settings,
so either can be revoked without taking the other down. It is optional: without it a failed
sync still records itself in `sync_run` and still exits non-zero, it just emails nobody.

### Why London (`eu-west-2`), and why it matters

A Supabase project's region is **fixed at creation**. Changing it later means a second project
and a migration (`supabase db dump` → `db push`) — doable, but not a toggle.

Latency is not the deciding factor; a quiz makes a handful of DB round trips and the Anthropic
call dominates regardless. **GDPR is.** The first users are EU and UK, and the UK holds an EU
adequacy decision, so London serves both cleanly while sitting ~78ms from US East.

| Region | UK | EU | US East |
|---|---|---|---|
| **eu-west-2 London** | ~8ms | ~30ms | ~78ms |
| eu-central-1 Frankfurt | ~15ms | ~18ms | ~92ms |
| us-east-1 Virginia | ~75ms | ~100ms | ~10ms |

If one region is ever not enough, Pro-plan read replicas serve reads from a second region
without migrating.

## 3. Database

```bash
supabase link --project-ref <ref>
./supabase/tests/run.sh             # ⚠ RUN THIS BEFORE EVERY db push
supabase db push
```

`run.sh` spins up a throwaway `postgres:17-alpine`, applies `auth-stub.sql` (a stand-in for
the GoTrue schema the migrations reference), runs every migration in order, then every test.
It touches nothing real — no project, no credentials, no network. Needs Docker via OrbStack.

⚠ **A push to this repo also applies migrations.** Supabase's GitHub integration is wired to
it, so pushing `supabase/migrations/` deploys schema.

## 4. Catalog

```bash
npm run catalog:bootstrap -- --country=GB              # services + genres, ~2 requests
npm run catalog:populate  -- --country=GB --top=2000   # exactly N/20 requests
```

`--top=N` orders by rating and stops when it has N, so the cost is exact and knowable. This is
the launch-country method; `--rating-min` is not, because the API reports no total count for a
filter and the run spends an unknown number of requests to return an unknown number of movies.

**The quota is a hard monthly cap with no overage.** The API reports your position on every
response (`x-quota-granted` / `x-quota-used` / `x-quota-reset`) and the populate summary prints
it. `--max-requests=N` is enforced inside the API client, not trusted to the loop; on hitting
the ceiling it checkpoints its cursor and exits `partial`, and rerunning resumes. `--restart`
ignores the checkpoint.

**GB and US at the top 2,000 each cost 200 requests** against the 1,000/month free tier.

⚠ **A movie is not usable until it is scored.** `suggest_candidates` charges a −5 no-match
penalty to any movie with no `fx_*` scores, so it can never reach a shortlist. After a populate:

```bash
npm run catalog:enrich                        # pace / attention / fame
npm run catalog:effects                       # the nine fx_* axes
npm run catalog:series                        # franchise links from Wikidata. Free
npm run catalog:synopses -- --out=syn.json    # then --import=syn.json
```

The nightly sync does all four automatically for what it adds.

## 5. Commands

| Command | What it does |
|---|---|
| `npm run web` | Expo on web, localhost:8081 |
| `npm run ios` | Builds and installs on a connected iPhone. **Not Expo Go** |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ⚠ 15 pre-existing problems. Not caused by your change |
| `npm run catalog:sync -- --country=GB` | Incremental sync, by hand. Runs nightly on its own |
| `npm run quiz -- --persona=tired` | Full main quiz, end to end |
| `npm run quiz -- --persona=gripping --refresh=3` | Proves refreshes 1 and 2 cost nothing |
| `npm run quiz:lab -- --noise=3` | The model's own churn — the yardstick every measurement is read against |
| `npm run verify:reset` | Password reset end to end against the live project. Free, self-cleaning |
| `npm run verify:delete` | Account deletion: every cascade fired, and `ai_usage` survived |
| `npm run verify:flow5` | Flow 5 through RLS as a real signed-in user |
| `npm run verify:errors` | `humanError`'s rule table. Offline, no database |

Personas: `tired`, `gripping`, `family`, `datenight`, `curious`, `friends`.

## 6. The nightly sync

Runs on **GitHub Actions**, `.github/workflows/catalog-sync.yml`, 04:00 UTC, GB then US.

It needs these as **repository secrets** (Settings → Secrets and variables → Actions), same
names as `.env`:

```
EXPO_PUBLIC_SUPABASE_URL          ANTHROPIC_API_KEY
SUPABASE_SECRET_KEY               RESEND_API_KEY
STREAMING_AVAILABILITY_API_KEY    SYNC_ALERT_EMAIL
STREAMING_AVAILABILITY_BASE_URL
```

⚠ **Do not add a `pull_request` trigger to that workflow.** Repository secrets are never
exposed to workflows triggered from forks, and `schedule` + `workflow_dispatch` keep it that
way. A `pull_request` trigger is what breaks it.

Cost: ~19 API requests a night for both countries (~570/month of the 1,000 free tier) and
roughly **$12–25/year** in AI spend.

## 7. Running on a physical iPhone

**Expo Go cannot run this project.** The App Store build supports up to **SDK 54**; this is
**SDK 57**. Expo publishes an Expo Go for 57 but only as a simulator build. A physical device
needs a development build — which is also the only way Apple sign-in and the
`watchtonight://` redirect can work.

Requires Xcode (SDK 57 targets **iOS 16.4+**) and CocoaPods.

```bash
# one-time
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
sudo xcodebuild -license accept
xcodebuild -downloadPlatform iOS     # Xcode 26 ships without the iOS SDK
brew install cocoapods

# each build
xcrun xctrace list devices           # copy the UDID of your iPhone
npx expo run:ios --device <UDID> --no-bundler
```

On the phone: Settings → Privacy & Security → **Developer Mode** on, then restart. Plug it in
and keep it unlocked — the install runs at the end of a ~10 minute compile.

Gotchas that each cost a failed build:

- **`xcode-select` pointing at `/Library/Developer/CommandLineTools`** makes `xcodebuild` fail
  even though Xcode is installed. It reads like Xcode is missing. It isn't.
- **Take the UDID from `xctrace`, not `devicectl`** — `devicectl` prints a CoreDevice UUID
  that Expo rejects with "No device UDID or name matching".
- **`--no-bundler`** attaches to the Metro server you already have rather than starting a
  second one and prompting about the port.
- **A Debug build needs Metro running.** Without it the app dies with *"No script URL
  provided… unsanitizedScriptURLString = (null)"*. That is not a broken build. Check
  `lsof -nP -iTCP:8081 -sTCP:LISTEN` before debugging anything else — the crash text mentions
  RCTFatal and says nothing about the actual cause.

Add `--configuration Release` for a standalone build that embeds the JS bundle and needs no
dev server. JS changes then require a full rebuild, so keep the Debug build for development.

### The `expo-modules-jsi` patch

The iOS build fails on Xcode 26.2 until two `SWIFT_RETURNS_RETAINED` annotations are removed
from the `RuntimeScheduler` constructors. Xcode's Swift/C++ interop checks them before it has
seen the class's trailing `SWIFT_SHARED_REFERENCE` attribute. **57.0.6 is the newest release
for SDK 57, so there is no upstream fix.**

**This is handled** — `patches/expo-modules-jsi+57.0.6.patch` is reapplied by `postinstall`.

⚠ **If that patch file is ever not ~1 KB and one file, it is wrong.** `node_modules` holds
Xcode build output and patch-package diffs against a clean install, so a naive regenerate
produces a 5.7 MB, 342-file patch:

```bash
npx patch-package expo-modules-jsi --exclude '(^|/)(\.generated|Products|\.DerivedData|build)/'
```

## 8. Archiving for the App Store

```bash
xed ios      # the WORKSPACE, not the .xcodeproj — that one misses the pods
```

Scheme → Run → Build configuration **Release**; destination **Any iOS Device**;
Product → Archive; Organizer → Distribute App → App Store Connect → Upload.

⚠ **Bump the build number in three places first.** `ios/` is generated but already exists, so
`app.json` alone does not reach the binary: `CFBundleVersion` in `ios/WatchTonight/Info.plist`
and `CURRENT_PROJECT_VERSION` in the pbxproj must move too. A full `expo prebuild` would do it
from `app.json`, but SDK 57's prebuild **clears and regenerates `ios/` by default**.

⚠ **Verify the archive, not the build log.** "Build Succeeded" is true of a build missing the
thing the exercise was for:

```bash
ARCH=$(ls -td ~/Library/Developer/Xcode/Archives/*/*.xcarchive | head -1)
plutil -extract CFBundleVersion raw "$ARCH/Products/Applications/WatchTonight.app/Info.plist"
```

An embedded `main.jsbundle` is the proof a build is genuinely Release; a Debug archive has
none. `get-task-allow: true` in an archive is normal — Organizer strips it when it re-signs.

## Notes on the data

**The language whitelist is effectively inert and nothing reads it.** `--top` passes no
`show_original_language`, so `movie.original_language` is null on rows it writes, and no query
in the app or in `suggest_candidates` has ever referenced that column. At the top of the rating
order it would be close to a no-op anyway: Indian and Chinese cinema sits on regional services
that `GLOBAL_SERVICE_IDS` already excludes.

⚠ **Poster URLs are CloudFront-signed and expire around July–August 2027.** The signature
covers the path, so a stored URL cannot be re-pointed at another size — `/480.jpg` → `/720.jpg`
returns 403. Every poster in the app breaks on expiry unless a re-populate refreshes them
first. This is the one scheduled outage in the project.
