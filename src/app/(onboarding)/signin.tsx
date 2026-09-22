import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { sendPasswordReset } from '@/lib/account';
import { humanError } from '@/lib/errors';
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
  const [sent, setSent] = useState(false);

  /**
   * The way out for someone who cannot get in. The email address is already on this
   * screen, so this asks for nothing further — the alternative was a second screen whose
   * only content is a field we have already filled in.
   *
   * Deliberately says the mail has been sent WITHOUT confirming the address exists.
   * Supabase answers identically either way on purpose, and a signed-out screen that
   * distinguished the two would be an account-enumeration oracle.
   */
  async function onForgot() {
    setError(null);
    try {
      await sendPasswordReset(String(email));
      setSent(true);
    } catch (e) {
      setError(humanError(e, 'Could not send that email. Try again.'));
    }
  }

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
      card
      title="Log in"
      backTo="/email"
      question="Enter your password"
      helper={
        sent
          ? `We've sent a link to ${String(email)}. Open it on this device to choose a new password.`
          : String(email)
      }
      error={error}
      nextLabel="Log in"
      nextDisabled={password.length === 0 || busy}
      onNext={onNext}
      // Gone once it has been used, so a second tap cannot send a second link and
      // invalidate the first one the user is on their way to open.
      secondary={sent ? undefined : { label: 'Forgot your password?', onPress: () => void onForgot() }}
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
