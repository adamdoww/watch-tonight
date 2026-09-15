import { useRouter } from 'expo-router';
import { useState } from 'react';

import { updatePassword } from '@/lib/account';
import { humanError } from '@/lib/errors';
import { FormStep } from '@/ui/FormStep';
import { PasswordField } from '@/ui/TextField';

/**
 * Changing the password from inside the app, for someone already signed in.
 *
 * WHY THIS NEEDS NO EMAIL AND NO DEEP LINK. Those belong to the OTHER half of the
 * problem — "I forgot my password", which is asked from the signed-out screen by someone
 * who cannot prove who they are. Here the session already is the proof, so
 * `auth.updateUser` is the whole operation. Building this half first means the Profile
 * screen's compliance row works today rather than waiting on an email template and a
 * redirect allow-list.
 *
 * Root-level rather than inside (app), so it covers the tab bar the way the quiz does.
 * A settings screen that leaves the tab bar showing invites a mid-edit tab switch.
 */
export default function ChangePassword() {
  const router = useRouter();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Supabase's own default floor. Checked here as well so the failure arrives while they
  // are still typing rather than as a round trip that comes back rejected.
  const tooShort = password.length > 0 && password.length < 6;
  const mismatch = confirm.length > 0 && confirm !== password;
  const ready = password.length >= 6 && confirm === password && !busy;

  async function onSave() {
    if (!ready) return;
    setError(null);
    setBusy(true);
    try {
      await updatePassword(password);
      // Back to the Profile tab. There is no confirmation screen: the toast on the way
      // out is the confirmation, and a screen that only says "done" is a screen to dismiss.
      router.replace('/profile');
    } catch (e) {
      setError(humanError(e, 'Could not change your password. Try again.'));
      setBusy(false);
    }
  }

  return (
    <FormStep
      title="Account"
      dismissTo="/profile"
      question="Choose a new password"
      helper="At least 6 characters."
      error={error ?? (tooShort ? 'Use at least 6 characters.' : mismatch ? 'Those do not match.' : null)}
      nextLabel={busy ? 'Saving' : 'Save password'}
      nextDisabled={!ready}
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
