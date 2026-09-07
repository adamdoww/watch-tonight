import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

/**
 * Answers gathered during the "About you" run, held only in memory.
 *
 * Date of birth is asked one screen before the profile row is written, so it has to
 * survive that hop. It is deliberately NOT passed through router params: on web those
 * appear in the address bar and stay in browser history, and a date of birth is personal
 * data that has no business being there.
 *
 * Closing the run and coming back loses it, which is correct — they get asked again
 * rather than the app silently keeping half an answer.
 */
type SetupValue = {
  birthDate: Date | null;
  setBirthDate: (d: Date) => void;
};

const SetupContext = createContext<SetupValue | null>(null);

export function SetupProvider({ children }: { children: ReactNode }) {
  const [birthDate, setBirthDate] = useState<Date | null>(null);
  const value = useMemo(() => ({ birthDate, setBirthDate }), [birthDate]);
  return <SetupContext.Provider value={value}>{children}</SetupContext.Provider>;
}

export function useSetup(): SetupValue {
  const ctx = useContext(SetupContext);
  if (!ctx) throw new Error('useSetup must be used inside SetupProvider');
  return ctx;
}
