import type { Session, User } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

import { supabase } from './supabase';

export type Profile = {
  id: string;
  /** Null for a guest: there was nobody to name when the row was written. */
  name: string | null;
  /** Null for a guest. NEVER '' — production has a unique index on this column. */
  email: string | null;
  country_code: string;
};

/** Signed in or not. Nothing more: being signed in is what grants access to the app. */
export type Stage = 'loading' | 'signed-out' | 'signed-in';

/**
 * Whether this is a guest — a Supabase anonymous user, signed in with no account behind
 * them. Lives here rather than in `lib/guest.tsx` so that module can depend on this one
 * without the two importing each other; it is a fact about the session either way.
 */
export const isGuestUser = (user: User | null | undefined): boolean =>
  user?.is_anonymous === true;

type AuthValue = {
  stage: Stage;
  session: Session | null;
  profile: Profile | null;
  /**
   * True only just after an actual sign-in, as opposed to opening the app with a session
   * already stored. It is what separates a brand new account — which should go straight
   * into the setup questions — from someone returning who abandoned them earlier and
   * should simply be let into the app.
   */
  justSignedIn: boolean;
  /** Call once the sign-in has been acted on, so it does not fire twice. */
  clearJustSignedIn: () => void;
  /**
   * A guest: signed in, with no account. They get the quiz and the picks; the library is
   * the boundary. Read off the JWT rather than tracked separately, so it cannot drift from
   * what the database will actually allow.
   */
  isGuest: boolean;
  /**
   * Whether they finished telling us about themselves — country chosen and at least one
   * service picked. Incomplete does NOT block the app: they get in, and the app shows
   * them what is still missing. Suggestions cannot work without it, so anything that
   * needs the catalog checks this first.
   */
  setupComplete: boolean;
  /** Re-derives the stage after onboarding writes a row. */
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [setupComplete, setSetupComplete] = useState(false);
  const [justSignedIn, setJustSignedIn] = useState(false);
  const [stage, setStage] = useState<Stage>('loading');
  /**
   * Whether the stored session has been read yet. Without this the provider reports
   * signed-out for the first few frames of every cold load — the session state simply
   * has not arrived — and the gate takes that at face value and throws the user off
   * whatever screen they opened. Refreshes and deep links both hit it.
   */
  const [sessionChecked, setSessionChecked] = useState(false);

  const derive = useCallback(async (userId: string | null) => {
    if (!userId) {
      setProfile(null);
      setSetupComplete(false);
      setJustSignedIn(false);
      setStage('signed-out');
      return;
    }

    const { data: row, error } = await supabase
      .from('profile')
      .select('id, name, email, country_code')
      .eq('id', userId)
      .maybeSingle();

    // A read failure is not proof the profile is missing — sending the user back through
    // onboarding on a dropped connection would be worse than waiting.
    if (error) {
      setStage('loading');
      return;
    }
    if (!row) {
      setProfile(null);
      setSetupComplete(false);
      setStage('signed-in');
      return;
    }

    setProfile(row as Profile);

    const { count } = await supabase
      .from('user_service')
      .select('service_id', { count: 'exact', head: true })
      .eq('user_id', userId);

    setSetupComplete((count ?? 0) > 0);
    setStage('signed-in');
  }, []);

  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setSessionChecked(true);
    });

    // Supabase warns against awaiting its own client inside this callback, so this only
    // records the session; the effect below does the fetching.
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      // SIGNED_IN means they authenticated just now. Opening the app with a stored
      // session raises INITIAL_SESSION instead, which is deliberately not treated the same.
      if (event === 'SIGNED_IN') setJustSignedIn(true);
      setSession(next);
      setSessionChecked(true);
    });

    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  // Keyed on the user id, not the session object: a token refresh hands back a new
  // session every hour and re-deriving on that would be two queries for no new answer.
  const userId = session?.user.id ?? null;
  useEffect(() => {
    // Stay on 'loading' until the stored session has actually been looked at.
    if (!sessionChecked) return;
    void derive(userId);
  }, [sessionChecked, userId, derive]);

  const value: AuthValue = {
    stage,
    session,
    profile,
    justSignedIn,
    clearJustSignedIn: () => setJustSignedIn(false),
    isGuest: isGuestUser(session?.user),
    setupComplete,
    /**
     * Reads the session back from the client rather than trusting the id captured at
     * render time. A caller that has just signed up is one render ahead of this
     * provider — deriving from the stale null there reports the brand new account as
     * signed out, and the gate throws them back to the welcome screen.
     */
    refresh: async () => {
      const { data } = await supabase.auth.getSession();
      setSession(data.session);
      await derive(data.session?.user.id ?? null);
    },
    signOut: async () => {
      await supabase.auth.signOut();
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
