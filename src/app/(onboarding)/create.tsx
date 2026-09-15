import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import { useAuth } from '@/lib/auth';
import { humanError } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { FormStep } from '@/ui/FormStep';
import { PasswordField } from '@/ui/TextField';

const MIN_PASSWORD = 8;

/** Last step of the account run: this is where the account actually gets created. */
export default function CreatePassword() {
  const router = useRouter();
  const { refresh } = useAuth();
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
