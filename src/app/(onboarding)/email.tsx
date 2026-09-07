import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import { signInWithGoogle } from '@/lib/google';
import { lookupAuthMethod } from '@/lib/onboarding';
import { FormStep } from '@/ui/FormStep';
import { TextField } from '@/ui/TextField';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Flow 4's fork. One field, then the server decides which of the three paths this
 * email is on: no account, a password account, or a Google account.
 */
export default function EmailScreen() {
  const router = useRouter();
  // Which button on the welcome screen they pressed. It only sets the header — the
  // account check still decides where they actually go.
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const [email, setEmail] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [useGoogle, setUseGoogle] = useState(false);

  const valid = EMAIL.test(email.trim());

  async function onContinue() {
    setError(null);
    setChecking(true);
    try {
      const method = await lookupAuthMethod(email.trim());
      if (method === 'google') {
        setUseGoogle(true);
        return;
      }
      const params = { email: email.trim().toLowerCase() };
      router.push(
        method === 'password' ? { pathname: '/signin', params } : { pathname: '/name', params },
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not check that email. Try again.');
    } finally {
      setChecking(false);
    }
  }

  async function onGoogle() {
    setError(null);
    try {
      await signInWithGoogle();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Google sign-in failed. Try again.');
    }
  }

  return (
    <FormStep
      title={mode === 'login' ? 'Log in' : 'Create account'}
      backTo="/welcome"
      question="What's your email?"
      helper={useGoogle ? 'This email already signs in with Google.' : undefined}
      error={error}
      nextLabel={useGoogle ? 'Continue with Google' : 'Next'}
      nextDisabled={!useGoogle && (!valid || checking)}
      onNext={useGoogle ? onGoogle : onContinue}
    >
      <TextField
        value={email}
        onChangeText={(v) => {
          setEmail(v);
          setUseGoogle(false);
          setError(null);
        }}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        inputMode="email"
        returnKeyType="next"
        onSubmitEditing={() => valid && void onContinue()}
        autoFocus
      />
    </FormStep>
  );
}
