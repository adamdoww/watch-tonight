import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { useAuth } from '@/lib/auth';
import { countryName } from '@/lib/countries';
import { humanError } from '@/lib/errors';
import { createProfile, supportedCountries } from '@/lib/onboarding';
import { useSetup } from '@/lib/setup';
import { CountryPicker } from '@/ui/CountryPicker';
import { Flag } from '@/ui/Flag';
import { FormStep } from '@/ui/FormStep';
import { SelectField } from '@/ui/SelectField';

/**
 * Writes the profile row, carrying the date of birth collected on the previous screen.
 *
 * Country is asked before services because it decides which services exist at all,
 * and it is the column every availability query filters on. The list comes from
 * country_service, so a new country appears here the moment its catalog is populated.
 *
 * ⚠ THERE IS DELIBERATELY NO WAY OFF THIS SCREEN BUT ANSWERING IT. Adam's call, 2026-09-22.
 * It used to carry `dismissTo="/"`, and closing it dropped the user into an app that could
 * not work: the Tonight screen's focus effect bails on a missing country, so the ring has
 * no number, the band has no posters and there is no service row. Every availability query
 * filters on this column — without it the app has nothing to show and no way to say why.
 *
 * FormStep draws a 36pt spacer in place of the missing control, so the title stays on the
 * centre line. Reopening the app is still an escape: that raises INITIAL_SESSION rather
 * than SIGNED_IN, so the gate lets them into the app, where "Finish setting up" brings
 * them back here. Nobody is locked in; they just cannot walk past it.
 */
export default function CountryScreen() {
  const router = useRouter();
  const { session, refresh } = useAuth();
  const { birthDate } = useSetup();

  const [codes, setCodes] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supportedCountries()
      .then((list) => {
        setCodes(list);
        // Nothing to choose while there is only one catalog.
        if (list.length === 1) setSelected(list[0]);
      })
      .catch((e: unknown) =>
        setError(humanError(e, 'Could not load countries.')),
      );
  }, []);

  async function onNext() {
    if (!session || !selected) return;
    setError(null);
    setBusy(true);
    try {
      const meta = session.user.user_metadata as { name?: string; full_name?: string };
      await createProfile({
        userId: session.user.id,
        name: meta.name ?? meta.full_name ?? (session.user.email ?? '').split('@')[0],
        email: session.user.email ?? '',
        countryCode: selected,
        birthDate,
      });
      await refresh();
      // PUSH, not replace: services declares backTo="/country", and `backTo` prefers
      // router.back() when the stack allows it. Replacing would leave `name` — a
      // signed-out screen — directly beneath services, so back() would land there and the
      // gate would bounce the user into the app mid-setup. Measured, not reasoned about:
      // that is exactly what happened when the birthdate screen stopped sitting here.
      router.push('/services');
    } catch (e) {
      setError(humanError(e, 'Could not save your country. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <FormStep
        card
        title="About you"
        question="Where do you watch?"
        helper="Streaming catalogs differ by country, so this decides what we'll suggest."
        error={error}
        nextDisabled={!selected || busy}
        onNext={onNext}
      >
        <SelectField
          accessibilityLabel="Country"
          placeholder="Select a country"
          value={selected ? countryName(selected) : undefined}
          leading={selected ? <Flag code={selected} width={26} /> : undefined}
          onPress={() => setPicking(true)}
        />
      </FormStep>

      <CountryPicker
        visible={picking}
        codes={codes}
        selected={selected}
        onSelect={setSelected}
        onClose={() => setPicking(false)}
      />
    </>
  );
}
