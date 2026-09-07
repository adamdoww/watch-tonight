import { useRouter } from 'expo-router';

import { useSetup } from '@/lib/setup';
import { DateField } from '@/ui/DateField';
import { FormStep } from '@/ui/FormStep';

const FORMAT = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Nothing uses this yet. It is collected now because it cannot be collected
 * retroactively — asking existing users for it later is a far worse experience than
 * asking once during setup.
 */
export default function BirthDateScreen() {
  const router = useRouter();
  const { birthDate, setBirthDate } = useSetup();

  return (
    <FormStep
      title="About you"
      dismissTo="/"
      question="What's your date of birth?"
      nextDisabled={!birthDate}
      onNext={() => router.push('/country')}
    >
      <DateField
        label="Date of birth"
        placeholder="Select your date of birth"
        value={birthDate}
        onChange={setBirthDate}
        format={(d) => FORMAT.format(d)}
      />
    </FormStep>
  );
}
