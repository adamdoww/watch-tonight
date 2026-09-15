/**
 * Does `humanError` fire on the messages Supabase really produces?
 *
 *   npm run verify:errors      # free, offline, no database
 *
 * ⚠ THE NEGATIVE CASES MATTER AS MUCH AS THE POSITIVE ONES. An RLS rejection and an unknown
 * Postgres error must fall through to the CALLER'S sentence: the user can do nothing about
 * either, and the raw text leaks how the tables are shaped. A rule that starts translating
 * those is a regression even though it looks like better coverage.
 *
 * Add a case here before adding a rule to src/lib/errors.ts, and only for a message that
 * has actually been observed — Supabase's wording is not a stable API.
 */
import { humanError } from '../src/lib/errors';

const FALLBACK = 'Could not save that. Try again.';
const CASES: [string, unknown, string][] = [
  ['network (RN)',        new Error('Network request failed'),                                'Check your connection and try again.'],
  ['network (Chrome)',    new TypeError('Failed to fetch'),                                   'Check your connection and try again.'],
  ['signup, taken',       new Error('User already registered'),                               'That email is already in use.'],
  ['duplicate key',       new Error('duplicate key value violates unique constraint "profile_email_key"'), 'That email is already in use.'],
  ['short password',      new Error('Password should be at least 6 characters.'),             'That password is too short.'],
  ['wrong password',      new Error('Invalid login credentials'),                             'That password does not match this email.'],
  ['mailer not allowed',  new Error('Email address not authorized'),                          'We cannot email that address yet. Sign in with Google or Apple instead.'],
  ['mail rate limit',     new Error('For security purposes, you can only request this after 59 seconds.'), 'Too many tries. Wait a minute, then try again.'],
  ['dead session',        new Error('Invalid JWT'),                                           'You are no longer signed in. Sign in again.'],
  // must NOT be translated — the user can do nothing and the detail leaks schema shape
  ['RLS rejection',       new Error('new row violates row-level security policy for table "profile"'), FALLBACK],
  ['unknown postgres',    new Error('column m.foo does not exist'),                            FALLBACK],
  ['non-Error thrown',    { weird: true },                                                     FALLBACK],
  ['null',                null,                                                                FALLBACK],
];

let pass = 0, fail = 0;
const warn = console.warn; console.warn = () => {};   // silence the intentional logging
for (const [label, input, expected] of CASES) {
  const got = humanError(input, FALLBACK);
  const ok = got === expected;
  ok ? pass++ : fail++;
  warn(`  ${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(20)} -> ${got}`);
}
console.warn = warn;
console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
