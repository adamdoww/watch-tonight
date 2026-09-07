import { Stack } from 'expo-router';

import { SetupProvider } from '@/lib/setup';

export default function OnboardingLayout() {
  return (
    <SetupProvider>
      <Stack screenOptions={{ headerShown: false }} />
    </SetupProvider>
  );
}
