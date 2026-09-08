/**
 * Movie of the Night caps `overview` at 400 characters and cuts it mid-word, so a great
 * many of them end like "...the most precious resource in...". There is no fuller text
 * behind it, so a "read more" would open onto nothing; the only honest fix is to stop
 * somewhere that reads as an ending. Cutting back to the last full stop turns a broken
 * sentence into a short paragraph, and loses only the fragment that was unreadable anyway.
 *
 * Left alone when the text ends properly, so a movie with a short complete overview keeps
 * all of it.
 *
 * Lifted out of `watching.tsx` when the picks screen needed the same thing. Both screens
 * render this exact field, and having only one of them tidy it was the whole defect.
 */
export function wholeSentences(text: string): string {
  if (!text.trimEnd().endsWith('...')) return text;
  const body = text.trimEnd().slice(0, -3);
  const lastStop = Math.max(body.lastIndexOf('. '), body.lastIndexOf('! '), body.lastIndexOf('? '));
  // No sentence break at all — a single long run-on. Keep it rather than return nothing.
  return lastStop > 40 ? body.slice(0, lastStop + 1) : text;
}
