import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import { AppleSignInCancelled, signInWithApple } from '@/lib/apple';
import { humanError } from '@/lib/errors';
import { signInWithGoogle } from '@/lib/google';
import { lookupAuthMethod } from '@/lib/onboarding';
import { FormStep } from '@/ui/FormStep';
import { TextField } from '@/ui/TextField';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SOCIAL_LABEL = { google: 'Google', apple: 'Apple' } as const;

/**
 * Flow 4's fork. One field, then the server decides which path this email is on: no
 * account, a password account, or one that signs in with Google or Apple.
 */
export default function EmailScreen() {
  const router = useRouter();
  // Which button on the welcome screen they pressed. It only sets the header — the
  // account check still decides where they actually go.
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const [email, setEmail] = useState('');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Which provider this email already belongs to, once the server has said. Null means
  // the ordinary path — a password account, or no account at all.
  const [social, setSocial] = useState<'google' | 'apple' | null>(null);

  const valid = EMAIL.test(email.trim());

  async function onContinue() {
    setError(null);
    setChecking(true);
    try {
      const method = await lookupAuthMethod(email.trim());
      if (method === 'google' || method === 'apple') {
        setSocial(method);
        return;
      }
      const params = { email: email.trim().toLowerCase() };
      router.push(
        method === 'password' ? { pathname: '/signin', params } : { pathname: '/name', params },
      );
    } catch (e) {
      setError(humanError(e, 'Could not check that email. Try again.'));
    } finally {
      setChecking(false);
    }
  }

  async function onSocial() {
    setError(null);
    try {
      if (social === 'apple') await signInWithApple();
      else await signInWithGoogle();
    } catch (e) {
      if (e instanceof AppleSignInCancelled) return;
      const label = social === 'apple' ? 'Apple' : 'Google';
      setError(humanError(e, `${label} sign-in failed. Try again.`));
    }
  }

  return (
    <FormStep
      card
      title={mode === 'login' ? 'Log in' : 'Create account'}
      backTo="/welcome"
      question="What's your email?"
      helper={social ? `This email already signs in with ${SOCIAL_LABEL[social]}.` : undefined}
      error={error}
      nextLabel={social ? `Continue with ${SOCIAL_LABEL[social]}` : 'Next'}
      nextDisabled={!social && (!valid || checking)}
      onNext={social ? onSocial : onContinue}
    >
      <TextField
        value={email}
        onChangeText={(v) => {
          setEmail(v);
          setSocial(null);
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
