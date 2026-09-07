import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import { FormStep } from '@/ui/FormStep';
import { TextField } from '@/ui/TextField';

/**
 * Asked before the password, not after, for one reason: moving to the next screen means
 * handing it the answer, and on web router params are visible in the address bar and
 * kept in history. A name there is harmless; a password would not be.
 */
export default function NameScreen() {
  const router = useRouter();
  const { email } = useLocalSearchParams<{ email: string }>();
  const [name, setName] = useState('');

  const valid = name.trim().length > 0;

  function onNext() {
    router.push({ pathname: '/create', params: { email: String(email), name: name.trim() } });
  }

  return (
    <FormStep
      title="Create account"
      backTo="/email"
      question="What should we call you?"
      helper="This is the name we'll greet you with."
      nextDisabled={!valid}
      onNext={onNext}
    >
      <TextField
        value={name}
        onChangeText={setName}
        autoCapitalize="words"
        autoComplete="name"
        textContentType="name"
        returnKeyType="next"
        onSubmitEditing={() => valid && onNext()}
        autoFocus
      />
    </FormStep>
  );
}
