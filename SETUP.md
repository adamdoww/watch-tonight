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

npm run catalog:bootstrap -- --country=GB              # ~2 requests
npm run catalog:populate  -- --country=GB --top=2000   # the N best-rated. Exactly N/20 requests
```

The populate run prints how many API requests it consumed. That number decides when
the UK and US get added, and whether the free tier stretches or the $49 tier is needed.

## Commands

| Command | What it does |
|---|---|
| `npm run web` | Expo on web |
| `npm run ios` | Builds and installs on a connected iPhone. **Not Expo Go** — see below |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run catalog:bootstrap -- --country=GB` | Services + genres. ~2 requests. |
| `npm run catalog:populate -- --country=GB --top=2000` | The N best-rated movies. Costs exactly N/20 requests. |
| `npm run catalog:sync -- --country=GB` | Incremental sync. Not on a cron yet — run manually during dev. |
| `npm run quiz -- --persona=tired` | Full main quiz, end to end. |
| `npm run quiz -- --persona=gripping --refresh=3` | Proves refreshes 1 and 2 cost nothing. |
| `npm run quiz:similar -- --title="Fight Club"` | Movie-based quiz (Flow 2). |

Personas: `tired`, `gripping`, `family`, `datenight`, `curious`, `friends`.

## Running on a physical iPhone

**Expo Go cannot run this project.** The App Store build of Expo Go supports up to
**SDK 54**; this project is **SDK 57**. Expo publishes an Expo Go for 57, but only as a
simulator build. A physical device therefore needs a development build — which is also
the only way Apple sign-in and a custom OAuth redirect scheme can work.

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

On the phone: Settings → Privacy & Security → **Developer Mode** on, then restart. Plug it
in over USB and keep it unlocked — the install runs at the end of a ~10 minute compile.

Gotchas that each cost a failed build:

- **`xcode-select` pointing at `/Library/Developer/CommandLineTools`** makes `xcodebuild`
  fail even though Xcode is installed. It reads like Xcode is missing. It isn't.
- **Take the UDID from `xctrace`, not `devicectl`** — `devicectl` prints a CoreDevice UUID
  that Expo rejects with "No device UDID or name matching".
- **`--no-bundler`** attaches to the Metro server you already have running instead of
  starting a second one and prompting about the port.

Afterwards, JS changes hot-reload from `npm start` as normal. You only rebuild when a
native dependency changes.

### Known patch: `expo-modules-jsi`

The iOS build fails on Xcode 26.2 until two `SWIFT_RETURNS_RETAINED` annotations are
removed from the `RuntimeScheduler` constructors in
`node_modules/expo-modules-jsi/apple/Sources/ExpoModulesJSI-Cxx/include/RuntimeScheduler.h`.
Xcode 26.2's Swift/C++ interop checks them before it has seen the class's trailing
`SWIFT_SHARED_REFERENCE` attribute and rejects them. `expo-modules-jsi` 57.0.6 is the
newest release for SDK 57, so there is no upstream fix yet.

**This patch lives in `node_modules` and is destroyed by `npm install`**, after which the
build fails again with a C++ error that gives no hint of the cause. It should be made
durable with `patch-package`.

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
