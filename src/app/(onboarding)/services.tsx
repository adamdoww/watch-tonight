import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { useAuth } from '@/lib/auth';
import { humanError } from '@/lib/errors';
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
  const { session, profile, refresh, isGuest } = useAuth();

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
        setError(humanError(e, 'Could not load streaming services.')),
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
      setError(humanError(e, 'Could not save. Try again.'));
    }
  }

  const none = chosen.size === 0;

  return (
    <FormStep
      card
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
        //
        // A GUEST SKIPS /seen. Marking a movie as already seen writes `user_movie`, which
        // is the library — the boundary an account buys. The policies added with guest
        // accounts refuse those writes outright, so sending a guest to that grid would
        // offer them a screen where every tap fails.
        if (none) router.replace('/');
        else router.push(isGuest ? '/ready' : '/seen');
      }}
    >
      <ServiceGrid services={services} chosen={chosen} onToggle={(id) => void toggle(id)} />
    </FormStep>
  );
}
