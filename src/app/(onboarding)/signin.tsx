import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { supabase } from '@/lib/supabase';
import { FormStep } from '@/ui/FormStep';
import { PasswordField } from '@/ui/TextField';

/**
 * The returning-user half of the email branch. On success the gate lets them into the
 * app; if they never finished telling us about themselves, the app says so rather than
 * sending them back through the questions.
 *
 * Header says "Log in", not "Create account" — the account already exists.
 */
export default function SignIn() {
  const { email } = useLocalSearchParams<{ email: string }>();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onNext() {
    setError(null);
    setBusy(true);
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: String(email),
      password,
    });
    setBusy(false);
    if (signInError) {
      setError(
        signInError.message === 'Invalid login credentials'
          ? 'That password does not match this email.'
          : signInError.message,
      );
    }
  }

  return (
    <FormStep
      title="Log in"
      backTo="/email"
      question="Enter your password"
      helper={String(email)}
      error={error}
      nextLabel="Log in"
      nextDisabled={password.length === 0 || busy}
      onNext={onNext}
    >
      <PasswordField
        value={password}
        onChangeText={(v) => {
          setPassword(v);
          setError(null);
        }}
        textContentType="password"
        autoComplete="current-password"
        returnKeyType="done"
        onSubmitEditing={() => password.length > 0 && void onNext()}
        autoFocus
      />
    </FormStep>
  );
}
