import { useRouter } from 'expo-router';

import { useSetup } from '@/lib/setup';
import { DateField } from '@/ui/DateField';
import { FormStep } from '@/ui/FormStep';

const FORMAT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * ⚠ HIDDEN FROM ONBOARDING 2026-09-08. The screen is intact and still works if reached —
 * nothing routes to it. Adam's call: keep the code, stop asking the question, for v1.
 *
 * WHY IT WAS HIDDEN RATHER THAN KEPT. Nothing read `profile.birth_date`, and collecting
 * personal data with no operating purpose is what GDPR's data-minimisation rule (Art
 * 5(1)(c)) forbids — the purpose has to exist AT collection, not later. It also dragged in
 * a question nobody wanted to answer yet: with no age known, ad consent from a minor is
 * not valid consent, so the birth date would have had to drive AdMob's
 * `ageRestrictedTreatment` before it drove anything else.
 *
 * The intended purpose is real and still wanted: suggesting movies that people in your age
 * range tend to like. That feature does not exist yet, which is exactly why the question
 * is not being asked yet.
 *
 * `profile.birth_date` survives — nullable, and now never written. No migration was
 * needed to hide this and none is needed to bring it back.
 *
 * TO RESTORE, four edits, all one-liners:
 *   1. src/app/_layout.tsx           target = '/country'  ->  '/birthdate'
 *                                    and the pathname === '/country' check below it
 *   2. src/app/(onboarding)/create.tsx    router.replace('/country')  ->  '/birthdate'
 *   3. src/app/(onboarding)/country.tsx   dismissTo="/"  ->  backTo="/birthdate"
 *   4. src/app/(app)/profile.tsx          router.push('/country')  ->  '/birthdate'
 * `birthdate` is deliberately still listed in SETUP_SCREENS, so nothing there changes.
 *
 * ⚠ AND ONE THAT IS NOT CODE: site/privacy/index.html must regain a date-of-birth entry,
 * with a stated purpose, before the question is asked again. Restoring the screen without
 * that puts the app back in the hole this was hidden to get out of.
 */
export default function BirthDateScreen() {
  const router = useRouter();
  const { birthDate, setBirthDate } = useSetup();

  return (
    <FormStep
      title="About you"
      dismissTo="/"
      question="What's your date of birth?"
      nextDisabled={!birthDate}
      onNext={() => router.push('/country')}
    >
      <DateField
        label="Date of birth"
        placeholder="Select your date of birth"
        value={birthDate}
        onChange={setBirthDate}
        format={(d) => FORMAT.format(d)}
      />
    </FormStep>
  );
}
