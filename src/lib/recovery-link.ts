/**
 * Holds the password-recovery link that opened the app, so the reset screen can find it.
 *
 * ⚠ WHY THIS EXISTS, AND WHY `Linking.useURL()` IS NOT ENOUGH. A deep link that arrives
 * while the app is ALREADY RUNNING is delivered as a one-off `url` event. Expo Router
 * consumes that event to navigate to /reset-password, and by the time the screen mounts
 * and subscribes, the event has already fired — `getInitialURL()` then returns nothing,
 * because that only covers a cold start. The screen sat on "Checking your link" forever.
 *
 * Found on a device 2026-09-16. It was invisible until the day before, because the screen
 * used to ask `getSession()` first and take whatever session it found — which is the far
 * worse bug that hid this one.
 *
 * The listener is registered by the ROOT layout, so it is live before any screen mounts.
 * Module state rather than context on purpose: this is a single value handed between a
 * listener and one screen, the same shape `pending-quiz.ts` uses.
 */
let pending: string | null = null;

/** Only a real recovery link is kept — every other deep link belongs to somebody else. */
function isRecoveryLink(url: string | null | undefined): url is string {
  if (!url) return false;
  const fragment = url.split('#')[1];
  if (!fragment) return false;
  const params = new URLSearchParams(fragment);
  return params.get('type') === 'recovery' || !!params.get('error_description');
}

export function rememberRecoveryLink(url: string | null | undefined): void {
  if (isRecoveryLink(url)) pending = url;
}

/** Returns the link once and forgets it, so a stale token cannot be replayed later. */
export function takeRecoveryLink(): string | null {
  const url = pending;
  pending = null;
  return url;
}
