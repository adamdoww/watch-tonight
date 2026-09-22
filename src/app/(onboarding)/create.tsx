import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import { useAuth } from '@/lib/auth';
import { humanError } from '@/lib/errors';
import { conversionOrigin, upgradeGuestWithEmail } from '@/lib/guest';
import { supabase } from '@/lib/supabase';
import { FormStep } from '@/ui/FormStep';
import { PasswordField } from '@/ui/TextField';

const MIN_PASSWORD = 8;

/** Last step of the account run: this is where the account actually gets created. */
export default function CreatePassword() {
  const router = useRouter();
  const { refresh, isGuest } = useAuth();
  const { email, name } = useLocalSearchParams<{ email: string; name: string }>();

  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);

  const valid = password.length >= MIN_PASSWORD;

  async function onNext() {
    setError(null);
    setBusy(true);
    try {
      /*
       * A GUEST IS UPGRADED IN PLACE, NOT SIGNED UP.
       *
       * `updateUser` attaches the email and password to the anonymous user they already
       * are, so the id never changes and their country, services and quiz sessions stay
       * exactly where they are — nothing to copy, no second account to clean up. What
       * `signUp` does while an anonymous session is active is undocumented, and this is
       * not the screen to find out on.
       */
      if (isGuest) {
        // Read first: finishing the conversion clears the carry this comes from.
        const origin = conversionOrigin();
        await upgradeGuestWithEmail(String(email), password, String(name ?? '').trim());
        await refresh();
        // Back to the screen they set off from, which is still mounted underneath these
        // three — the account run is pushed on top of it, never a replacement. A guest who
        // came from their picks gets the same three movies back rather than an empty home
        // tab and another quiz to sit through.
        /*
         * ⚠ THE NAVIGATION CANNOT BE ALLOWED TO FAIL THE SIGN-UP. By this line the account
         * exists and the conversion has happened; if dismissTo throws because the origin is
         * no longer in the stack, the catch below would tell the user "Could not create that
         * account" about an account that was created. Landing them on the home tab is a
         * worse outcome than landing on their picks, and a much better one than a lie.
         */
        try {
          if (origin && origin !== '/' && router.canDismiss()) router.dismissTo(origin as never);
          else router.replace('/');
        } catch {
          router.replace('/');
        }
        return;
      }

      const { data, error: signUpError } = await supabase.auth.signUp({
        email: String(email),
        password,
        // Carried on the auth user so the country screen can greet them before a
        // profile row exists.
        options: { data: { name: String(name ?? '').trim() } },
      });
      if (signUpError) throw new Error(signUpError.message);

      // No session means the project still requires email confirmation, so onboarding
      // cannot continue here — say so plainly rather than failing silently.
      if (!data.session) {
        setAwaitingConfirm(true);
        return;
      }

      await refresh();
      router.replace('/country');
    } catch (e) {
      setError(humanError(e, 'Could not create that account. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  if (awaitingConfirm) {
    return (
      <FormStep
        card
        title="Create account"
        backTo="/email"
        question="Confirm your email"
        helper={`We sent a link to ${String(email)}. Open it, then come back and log in.`}
        nextLabel="Back to log in"
        onNext={() => router.replace('/email')}
      >
        <></>
      </FormStep>
    );
  }

  return (
    <FormStep
      card
      title="Create account"
      backTo={{ pathname: '/name', params: { email: String(email) } }}
      question="Create a password"
      helper={`Use at least ${MIN_PASSWORD} characters.`}
      error={error}
      nextDisabled={!valid || busy}
      onNext={onNext}
    >
      <PasswordField
        value={password}
        onChangeText={(v) => {
          setPassword(v);
          setError(null);
        }}
        textContentType="newPassword"
        returnKeyType="done"
        onSubmitEditing={() => valid && void onNext()}
        autoFocus
      />
    </FormStep>
  );
}
