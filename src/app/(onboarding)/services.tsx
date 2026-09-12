import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { useAuth } from '@/lib/auth';
import {
  addService,
  currentServices,
  removeService,
  servicesFor,
  type Service,
} from '@/lib/onboarding';
import { FormStep } from '@/ui/FormStep';
import { ServiceGrid } from '@/ui/ServiceGrid';

/**
 * Selections are written as they are tapped, so closing the screen halfway loses
 * nothing. Choosing none is allowed — the button becomes Skip — because the app no
 * longer treats setup as a barrier.
 *
 * The grid itself lives in ui/ServiceGrid, shared with the Profile screen's editor.
 */
export default function ServicesScreen() {
  const router = useRouter();
  const { session, profile, refresh } = useAuth();

  const [services, setServices] = useState<Service[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!session || !profile) return;
    Promise.all([servicesFor(profile.country_code), currentServices(session.user.id)])
      .then(([list, mine]) => {
        setServices(list);
        setChosen(new Set(mine));
      })
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : 'Could not load streaming services.'),
      );
  }, [session, profile]);

  async function toggle(id: string) {
    if (!session) return;
    const next = new Set(chosen);
    const removing = next.has(id);
    if (removing) next.delete(id);
    else next.add(id);
    setChosen(next);
    setError(null);

    try {
      if (removing) await removeService(session.user.id, id);
      else await addService(session.user.id, id);
    } catch (e) {
      setChosen(chosen); // put the tile back the way it was
      setError(e instanceof Error ? e.message : 'Could not save that. Try again.');
    }
  }

  const none = chosen.size === 0;

  return (
    <FormStep
      title="About you"
      backTo="/country"
      /*
       * NOT "which of these do you pay for". That was wrong twice over: it opens the
       * setup flow on the subject of money, and it is factually the wrong question —
       * someone watching on a partner's or a parent's account pays for nothing and can
       * still watch everything on it. What the app needs to know is reach, not billing.
       *
       * "Where should we look?" also puts the app to work for them rather than asking
       * them to inventory what they own. Adam's choice, 2026-09-12.
       */
      question="Where should we look?"
      error={error}
      // 'Next', not 'Done': this stopped being the last step when the "already seen"
      // screen was added after it. FormStep's default is 'Next', which is what the rest
      // of onboarding says, so the override only exists for the Skip case.
      nextLabel={none ? 'Skip' : 'Next'}
      nextVariant={none ? 'outline' : 'filled'}
      onNext={() => {
        void refresh();
        // Skipping is not finishing: it drops them into the app, where the unfinished
        // profile is flagged. Only a real selection earns the rest of setup.
        //
        // PUSH to /seen rather than replace, so its back chevron returns here — the same
        // reason country pushes to services. `/seen` then REPLACES with /ready, which is
        // what keeps the finished flow out of the back stack.
        if (none) router.replace('/');
        else router.push('/seen');
      }}
    >
      {/*
        Above the grid, not in FormStep's `helper` slot, which renders BELOW children —
        fine for country's single field, wrong here. "Including accounts you share" is
        the thing that changes what someone taps, so it has to be read before they tap,
        not found underneath after they have finished.
      */}
      <Text style={styles.helper}>
        Pick everything you can watch on, including accounts you share.
      </Text>
      <ServiceGrid services={services} chosen={chosen} onToggle={(id) => void toggle(id)} />
    </FormStep>
  );
}

// Matches FormStep's own `helper` treatment, so the two onboarding screens that carry a
// subtitle look identical even though this one draws its own.
const styles = StyleSheet.create({
  helper: { color: '#fff', fontSize: 13.5, marginTop: -4, marginBottom: 4 },
});
