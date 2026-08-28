import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';

SplashScreen.preventAutoHideAsync();
SplashScreen.hideAsync();

// Single fixed theme per spec — no theme switching, so no colour-scheme logic here.
// The actual theme is chosen in the design phase.
export default function RootLayout() {
  return <Stack screenOptions={{ headerShown: false }} />;
}
