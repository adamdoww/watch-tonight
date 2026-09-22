import { supabase } from './supabase';

/** What the email screen branches on. Mirrors the SQL function's return values. */
export type AuthMethod = 'none' | 'password' | 'google' | 'apple';

export async function lookupAuthMethod(email: string): Promise<AuthMethod> {
  const { data, error } = await supabase.rpc('auth_method_for_email', { p_email: email });
  if (error) throw new Error(error.message);
  return (data as AuthMethod) ?? 'none';
}

export type Country = { code: string; name: string };
export type Service = { id: string; name: string; logo_url: string | null };

/** The countries the catalog actually covers, straight from country_service. */
export async function supportedCountries(): Promise<string[]> {
  const { data, error } = await supabase.from('country_service').select('country_code');
  if (error) throw new Error(error.message);
  const codes = new Set((data ?? []).map((r) => r.country_code as string));
  return [...codes].sort();
}

/** Spec: "The user's country determines which supported services they can select." */
export async function servicesFor(countryCode: string): Promise<Service[]> {
  const { data, error } = await supabase
    .from('country_service')
    .select('service:service_id(id, name, logo_url)')
    .eq('country_code', countryCode);
  if (error) throw new Error(error.message);

  return (data ?? [])
    .map((r) => r.service as unknown as Service)
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Formats from the local calendar fields rather than via toISOString(), which converts
 * to UTC first. A date picked as local midnight lands on the previous day for anyone
 * ahead of UTC — Italy included — so 18 February was being stored as the 17th.
 */
function toPlainDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Writes the profile row. This is the point the account becomes usable — before it,
 * a signed-in user has an auth record and nothing else.
 */
export async function createProfile(args: {
  userId: string;
  /** Null for a guest — an anonymous user has no name and no email to write. */
  name: string | null;
  email: string | null;
  countryCode: string;
  birthDate?: Date | null;
}): Promise<void> {
  const { error } = await supabase.from('profile').upsert({
    id: args.userId,
    /*
     * ⚠ EMPTY BECOMES NULL, AND THAT IS THE WHOLE REASON THIS COERCION IS HERE RATHER
     * THAN AT THE CALL SITE. A guest reaches the country screen with no email and no
     * metadata name, so the ordinary `?? ''` fallbacks above produce empty strings —
     * and production carries a unique index on profile.email. The first guest would
     * store '', and the SECOND guest ever created would fail to finish onboarding with
     * a duplicate key error that looks like a bug in the country screen.
     *
     * Postgres allows any number of NULLs under a unique index. Doing it at the write
     * means no caller has to remember.
     */
    name: args.name?.trim() || null,
    email: args.email || null,
    country_code: args.countryCode,
    // Optional: the screen that asks for it can be closed, and older accounts have none.
    birth_date: args.birthDate ? toPlainDate(args.birthDate) : null,
  });
  if (error) throw new Error(error.message);
}

export async function addService(userId: string, serviceId: string): Promise<void> {
  const { error } = await supabase
    .from('user_service')
    .upsert({ user_id: userId, service_id: serviceId });
  if (error) throw new Error(error.message);
}

export async function removeService(userId: string, serviceId: string): Promise<void> {
  const { error } = await supabase
    .from('user_service')
    .delete()
    .eq('user_id', userId)
    .eq('service_id', serviceId);
  if (error) throw new Error(error.message);
}

/** Which services the user already has, so the picker resumes rather than resets. */
export async function currentServices(userId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('user_service')
    .select('service_id')
    .eq('user_id', userId);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => r.service_id as string);
}

/**
 * How many movies are on the user's services in their country tonight. The same count
 * the quiz logs as its pool depth, so the number the user is shown during onboarding
 * is the number the matching engine will actually be choosing from.
 */
export async function countTonight(): Promise<number> {
  const { data, error } = await supabase.rpc('count_eligible');
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}
