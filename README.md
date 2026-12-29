# Watch Tonight

Answer five quick questions and get three movies you can watch tonight, on the streaming services you already pay for, each with a reason it fits.

**[Download on the App Store](https://apps.apple.com/us/app/watch-tonight-app/id6811445373)** · [watchtonightapp.com](https://watchtonightapp.com)

I kept spending more time choosing a movie than watching one, so I built this. It covers the UK and US and runs on iOS and the web. I built it solo, with Claude Code as a core part of the workflow.

## How it works

```mermaid
flowchart LR
  A[Quiz answers] --> B[Postgres ranks every movie<br/>on the user's services]
  B --> C[Top 30]
  C --> D[Claude picks 9<br/>and writes the reasons]
  D --> E[Validate IDs,<br/>fill any gaps]
  E --> F[Show 3,<br/>store the other 6]
```

1. **Postgres does the narrowing.** A SQL function finds the movies the user can stream, removes the ones they've watched or turned down, and ranks the rest against their answers. Answers only change the order and never remove a movie, so picky answers can't lead to an empty screen.
2. **Claude does the choosing.** It sees the top 30, picks nine and explains each one.
3. **The code checks the AI.** Any movie ID that wasn't on the list is thrown out, and gaps are filled from the ranked list. The model can't recommend something the user can't watch.
4. **One AI call covers three screens.** The app shows three picks and stores six, so the first two refreshes are instant and free. A quiz costs about $0.0065.

## Measuring whether it works

**The problem:** genre is a bad way to predict how a movie makes people feel. *Up* is animation and *Life Is Beautiful* is a comedy, and both make people cry.

**The test:** I built a set of 83 movies with researched verdicts on whether audiences really cry at them, then compared ways of ranking them. The score is AUC: the chance that a real tearjerker ranks above a movie that isn't one. 0.5 is a coin flip and 1.0 is perfect.

| Method | AUC |
|---|---|
| Genre | 0.492 |
| Rating alone | 0.706 |
| Claude Haiku 4.5 | 0.817 |
| **Claude Sonnet 5 (used)** | **0.900** |
| Claude Opus 5 | 0.913 |

Opus was slightly better at 3.7 times the cost, so Sonnet scores the catalog. Those scores are saved in Postgres, so scoring adds no AI cost or wait to a quiz. Haiku makes the live picks.

What made the difference was asking for a 0 to 100 score instead of a yes or no. The app needs an order, not a verdict.

**Other things I measured**

- **Speed:** switching the live call from structured output to plain text lines cut the median response from 15.7 to 8.0 seconds with the same prompt. It's safe because every line is validated anyway.
- **Questions:** each quiz question was tested to see if it changed the picks. A sixth was cut because it pushed picks toward the wrong movies.

**What isn't proven yet:** only the "make me cry" score has a researched test set. The other eight moods use the same method but haven't been checked that way. The app now collects a good or bad rating on each pick, which `npm run feedback` breaks down by mood.

## Keeping the catalog right

Movies leave streaming services all the time, and one wrong pick breaks the app's promise. A GitHub Actions job runs every night to:

- pull new, changed and removed titles for each country
- score anything new, since an unscored movie ranks too low to be picked
- stop before using up the streaming API's monthly limit
- cap how many movies it pays to score, and carry the rest to the next night
- email me if a run fails or only partly finishes

## Privacy and security

- The Anthropic key stays on the server. The app calls an Edge Function that verifies the user's token and never trusts a user ID sent in the request.
- Row-level security controls access to user data.
- Guests can take the quiz without an account. An account is only needed to save movies.
- Deleting an account removes the user's data. AI cost records and pick ratings are kept with the user ID removed.

## Tech

| | |
|---|---|
| App | React Native, Expo, TypeScript |
| Backend | Supabase (Postgres, Auth, Edge Functions) |
| AI | Anthropic API |
| Jobs | GitHub Actions |
| Streaming data | [Movie of the Night](https://www.movieofthenight.com) |

## Where to look

| Path | What's there |
|---|---|
| [`src/quiz/`](src/quiz) | Questions, scoring, prompts and the pick logic |
| [`supabase/migrations/`](supabase/migrations) | Schema, security policies and the ranking function |
| [`supabase/tests/`](supabase/tests) | Database tests |
| [`supabase/functions/quiz/`](supabase/functions/quiz) | The server side of the quiz |
| [`scripts/score-effects.ts`](scripts/score-effects.ts) | Mood scoring and the AUC evaluation (`--eval`) |
| [`scripts/quiz-lab.ts`](scripts/quiz-lab.ts) | Tests whether a question changes the picks |
| [`scripts/sync-catalog.ts`](scripts/sync-catalog.ts) | The nightly sync |

## Running it

You need Node 22 or later, plus your own Supabase, Anthropic and Movie of the Night keys.

```bash
npm install
cp .env.example .env    # then fill in your keys
npm run web
```

The database tests need Docker but no keys. They run every migration and test against a throwaway Postgres:

```bash
./supabase/tests/run.sh
```

[SETUP.md](SETUP.md) covers the database, catalog and iPhone builds.
