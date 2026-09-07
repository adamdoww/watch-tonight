/**
 * The app's brand colour. Adam's decision — a Netflix-weight red rather than YouTube's
 * pure #FF0000, which vibrates against a dark photographic background.
 *
 * This file exists so the primary is defined once. It is deliberately not a full token
 * system; the rest of the palette gets decided screen by screen.
 */
export const brand = {
  primary: '#E50914',
  onPrimary: '#FFFFFF',
} as const;

/**
 * The floor under the screen. Adam's call — a hard black app "is too dark", and the
 * surfaces onboarding already puts on top of it climb #1A1A1A → #333333 → #575757 with
 * nothing beneath them. This is that missing step: dark enough to read as night, light
 * enough to read as grey rather than a void.
 *
 * Only the Tonight screen uses it so far. Onboarding is still hard #000.
 */
export const ground = '#121212';
