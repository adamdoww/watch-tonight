import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';

import { updatePassword } from '@/lib/account';
import { humanError } from '@/lib/errors';
import { takeRecoveryLink } from '@/lib/recovery-link';
import { supabase } from '@/lib/supabase';
import { FormStep } from '@/ui/FormStep';
import { PasswordField } from '@/ui/TextField';

/**
 * The signed-OUT half of password reset: where the emailed link lands.
 *
 * `change-password.tsx` is the other half, for someone already inside the app, and the
 * difference is who is proving what. There the session IS the proof of identity and the
 * whole operation is one `updateUser`. Here the person cannot prove anything — that is
 * the situation they are in — so the emailed link carries a short-lived recovery token,
 * and reading it is most of this screen's job.
 *
 * ⚠ THE GATE DOES NOT POLICE THIS ROUTE, and it must not. See UNGATED_ROOT_SCREENS in
 * `_layout.tsx`: the user is signed out on arrival and signed in a moment later, and the
 * ordinary rules would bounce them off the screen at both moments.
 *
 * ⚠ IT NEEDS TWO THINGS ONLY ADAM CAN DO, and it cannot work without either:
 *   1. `watchtonight://` in Supabase → Authentication → URL Configuration → Redirect URLs
 *   2. a Reset Password email template pointing at that redirect
 * Until both are in place the emailed link goes nowhere and this screen never opens.
 */

type Stage = 'reading' | 'ready' | 'invalid';

export default function ResetPassword() {
  const router = useRouter();
  // The URL that opened the app. On web the client has already consumed it
  // (detectSessionInUrl); on native nothing has, and the fragment is read below.
  const url = Linking.useURL();

  const [stage, setStage] = useState<Stage>('reading');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Held in a ref because takeRecoveryLink() forgets the link once it hands it over, and
  // a re-render must not lose one that has already been consumed.
  const linkRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;

    /**
     * ⚠ THE EMAILED TOKEN IS READ BEFORE ANY EXISTING SESSION, AND THAT ORDER IS THE POINT.
     *
     * This used to ask `getSession()` first and treat whatever it found as proof the link
     * had been read. On web that happens to be true — `detectSessionInUrl` has already
     * turned the fragment into a recovery session. On NATIVE nothing consumes it and the
     * app is normally signed in, so a reset link for account B opened on a phone signed in
     * as A set A's password and never looked at the link at all. Found on a real device
     * 2026-09-15, after it quietly put a password on an account that only used Google.
     */
    async function establish(link: string) {
      // Same shape as the Google redirect in `lib/google.ts` — tokens ride in the
      // fragment, not the query string, which is why nothing server-side ever sees them.
      const params = new URLSearchParams(link.split('#')[1] ?? '');
      const accessToken = params.get('access_token');
      const refreshToken = params.get('refresh_token');

      if (accessToken && refreshToken) {
        // Replaces whoever was signed in. Deliberate: the person holding this link is the
        // one proving who they are, not the session already on the device.
        const { error: sessionError } = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        if (!active) return;
        if (sessionError) {
          setError(sessionError.message);
          setStage('invalid');
          return;
        }
        setStage('ready');
        return;
      }

      // An expired or already-used link says so here rather than arriving as a blank
      // failure. Supabase puts the reason in the fragment too.
      const errorDescription = params.get('error_description');
      if (errorDescription) {
        if (!active) return;
        setError(errorDescription);
        setStage('invalid');
        return;
      }

      // Only now is an existing session trusted — the link has been shown to carry no
      // token and no error of its own, which is exactly the web case where
      // `detectSessionInUrl` consumed the fragment before this screen mounted.
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      setStage(data.session ? 'ready' : 'invalid');
    }

    const link = url ?? linkRef.current ?? takeRecoveryLink();
    if (link) {
      linkRef.current = link;
      void establish(link);
      return () => {
        active = false;
      };
    }

    /*
     * ⚠ NOTHING YET — POLL BRIEFLY, THEN GIVE UP. NEVER WAIT FOREVER.
     *
     * `Linking.useURL()` misses a link that arrives while the app is already running, so
     * the root layout captures it instead (see lib/recovery-link.ts). React runs child
     * effects before parent ones, so this screen can reach here a beat before the root has
     * stored it — hence the poll rather than a single read.
     *
     * The deadline matters as much as the poll: with neither, this screen sat on
     * "Checking your link" with no way out, which is what a device showed on 2026-09-16.
     */
    let waited = 0;
    const poll = setInterval(() => {
      if (!active) return;
      const late = takeRecoveryLink();
      if (late) {
        clearInterval(poll);
        linkRef.current = late;
        void establish(late);
        return;
      }
      waited += 250;
      if (waited >= 4000) {
        clearInterval(poll);
        setStage('invalid');
      }
    }, 250);

    return () => {
      active = false;
      clearInterval(poll);
    };
  }, [url]);

  // Supabase's own floor, checked here too so it fails while they are still typing.
  const tooShort = password.length > 0 && password.length < 6;
  const mismatch = confirm.length > 0 && confirm !== password;
  const canSave = password.length >= 6 && confirm === password && !busy;

  async function onSave() {
    if (!canSave) return;
    setError(null);
    setBusy(true);
    try {
      await updatePassword(password);
      // Setting the password on a recovery session leaves them signed in, so this goes
      // to the app rather than back to the sign-in screen — asking someone to type the
      // password they just chose would be the app forgetting what just happened.
      router.replace('/');
    } catch (e) {
      setError(humanError(e, 'Could not set your password. Try again.'));
      setBusy(false);
    }
  }

  if (stage !== 'ready') {
    const reading = stage === 'reading';
    return (
      <FormStep
        title="Log in"
        dismissTo="/welcome"
        question={reading ? 'Checking your link' : 'That link has expired'}
        helper={
          reading
            ? undefined
            : 'Password reset links can only be used once, and they do not last long. Ask for a new one.'
        }
        error={reading ? null : error}
        nextLabel={reading ? 'Checking' : 'Back to log in'}
        nextDisabled={reading}
        onNext={() => router.replace('/email')}
      >
        <></>
      </FormStep>
    );
  }

  return (
    <FormStep
      title="Log in"
      dismissTo="/welcome"
      question="Choose a new password"
      helper="At least 6 characters."
      error={
        error ?? (tooShort ? 'Use at least 6 characters.' : mismatch ? 'Those do not match.' : null)
      }
      nextLabel={busy ? 'Saving' : 'Save password'}
      nextDisabled={!canSave}
      onNext={() => void onSave()}
    >
      <PasswordField
        value={password}
        onChangeText={setPassword}
        placeholder="New password"
        accessibilityLabel="New password"
        autoFocus
      />
      <PasswordField
        value={confirm}
        onChangeText={setConfirm}
        placeholder="Confirm new password"
        accessibilityLabel="Confirm new password"
        style={{ marginTop: 12 }}
        onSubmitEditing={() => void onSave()}
      />
    </FormStep>
  );
}
