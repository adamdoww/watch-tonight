import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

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
      question="Which of these do you pay for?"
      error={error}
      nextLabel={none ? 'Skip' : 'Done'}
      nextVariant={none ? 'outline' : 'filled'}
      onNext={() => {
        void refresh();
        // Skipping is not finishing: it drops them into the app, where the unfinished
        // profile is flagged. Only a real selection earns the payoff screen.
        router.replace(none ? '/' : '/ready');
      }}
    >
      <ServiceGrid services={services} chosen={chosen} onToggle={(id) => void toggle(id)} />
    </FormStep>
  );
}
