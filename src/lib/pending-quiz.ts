import type { PickSet } from '@/lib/quiz';
import type { QuizAnswers } from '@/quiz/questions';

/**
 * The answers, handed from the quiz to the picks screen.
 *
 * Deliberately NOT router params: five answers in the address bar make the picks screen
 * look like a shareable link, and it is not one — the picks depend on the signed-in
 * user's services and library, so the same URL means different movies for different
 * people. Deliberately not a context either: this is a single hop between two root-level
 * routes, and a provider around the whole app would outlive the run it belongs to.
 *
 * Module state does not survive a reload, which is why `take()` empties it and the picks
 * screen sends the user back to the questions when it comes up empty. That is the honest
 * outcome: a reloaded picks screen has no answers, so it asks for them again rather than
 * quietly serving a set built from nothing.
 */
let pending: QuizAnswers | null = null;

export const setPendingAnswers = (a: QuizAnswers) => {
  pending = a;
};

/** Reads and clears. The picks screen owns the answers once it has them. */
export function takePendingAnswers(): QuizAnswers | null {
  const a = pending;
  pending = null;
  return a;
}

/**
 * The finished set, handed from the LOADING screen to the picks screen.
 *
 * The AI call used to live on the picks screen. It moved to /loading when that screen
 * became the ad slot: the wait is the product being sold, so the screen that shows the ad
 * has to be the screen that owns the wait. Picks now receives a set that already exists.
 *
 * Same module-state reasoning as the answers above, and the same honest failure: a reloaded
 * picks screen finds nothing here and sends the user back to the questions rather than
 * silently spending another AI call.
 */
let pendingSet: PickSet | null = null;

export const setPendingSet = (s: PickSet) => {
  pendingSet = s;
};

/** Reads and clears. */
export function takePendingSet(): PickSet | null {
  const s = pendingSet;
  pendingSet = null;
  return s;
}
