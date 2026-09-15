/**
 * Tells a human when the nightly sync did not do its job.
 *
 * WHY THIS EXISTS AT ALL. A scheduled job that fails silently is worse than no scheduled
 * job: availability rots, the app keeps offering movies that have left the services, and
 * the one promise it makes — that these three are actually on your services tonight —
 * quietly stops being true. Nobody goes looking at `sync_run` unprompted.
 *
 * It sends through Resend, reusing the sending domain the password-reset work verified on
 * 2026-09-15. No SDK: one HTTPS POST, so the scripts gain no dependency.
 *
 * ⚠ IT NEVER THROWS, AND IT NEVER FAILS THE CALLER. Alerting is the least important thing
 * happening in any run that needs it. Missing configuration is a warning on stdout, not an
 * error — a checkout without RESEND_API_KEY must still be able to run a sync by hand.
 */
export async function alertOperator(subject: string, body: string): Promise<void> {
  const key = process.env.RESEND_API_KEY;
  const to = process.env.SYNC_ALERT_EMAIL;
  const from = process.env.SYNC_ALERT_FROM ?? 'Watch Tonight <noreply@mail.watchtonightapp.com>';

  if (!key || !to) {
    console.warn(
      `  (no alert sent — ${!key ? 'RESEND_API_KEY' : 'SYNC_ALERT_EMAIL'} is not set)`,
    );
    return;
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text: body }),
    });
    if (!res.ok) {
      console.warn(`  (alert email rejected: HTTP ${res.status} ${(await res.text()).slice(0, 200)})`);
      return;
    }
    console.log(`  alert emailed to ${to}`);
  } catch (e) {
    console.warn(`  (alert email failed to send: ${(e as Error).message})`);
  }
}
