import 'dotenv/config';

const REQUIRED = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'SUPABASE_SECRET_KEY',
  'STREAMING_AVAILABILITY_API_KEY',
] as const;

// Loaded only by the CLI scripts in scripts/, never by the app. Validating at module
// load means a missing var prints one clear line and exits, rather than throwing a
// stack trace before any entry point's error handler exists. All missing vars are
// reported at once so setup is a single round trip.
const missing = REQUIRED.filter((name) => !process.env[name]);
if (missing.length > 0) {
  console.error(
    `\nMissing required env var${missing.length > 1 ? 's' : ''}:\n` +
      missing.map((m) => `  - ${m}`).join('\n') +
      `\n\nCopy .env.example to .env and fill them in.\n`,
  );
  process.exit(1);
}

// Safe after the guard above: process.exit() means we only reach here when all are set.
export const serverEnv = {
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL as string,
  secretKey: process.env.SUPABASE_SECRET_KEY as string,
  saApiKey: process.env.STREAMING_AVAILABILITY_API_KEY as string,
  saBaseUrl: process.env.STREAMING_AVAILABILITY_BASE_URL ?? 'https://api.movieofthenight.com/v4',
};
