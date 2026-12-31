// Identity/email come from the validated Auth user, never from request fields.
export async function sendLoginAlerts(
  admin,
  user,
  { env = (name) => Deno.env.get(name), request = fetch } = {},
) {
  const { data: jobs, error } = await admin.rpc('claim_login_email', { owner_id: user.id })
  if (error) throw error
  let sent = 0
  for (const job of jobs || []) {
    let outcome = 'not_configured'
    const key = env('LOGIN_ALERT_RESEND_API_KEY'),
      from = env('LOGIN_ALERT_FROM')
    if (key && from && user.email) {
      outcome = 'failed'
      try {
        const response = await request('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + key,
            'Content-Type': 'application/json',
            'Idempotency-Key': job.id,
          },
          signal: AbortSignal.timeout(10000),
          body: JSON.stringify({
            from,
            to: [user.email],
            subject:
              job.kind === 'login_burst'
                ? 'Cloudder security alert: several new sign-ins'
                : 'New sign-in to your Cloudder account',
            text:
              (job.kind === 'login_burst'
                ? 'Several new Cloudder sessions were opened in ten minutes.'
                : 'A new session signed in to your Cloudder account.') +
              '\n\nDevice: ' +
              job.device_name +
              '\nPlatform: ' +
              job.platform +
              '\nTime (UTC): ' +
              job.created_at +
              '\n\nIf this was not you, review active sessions and change your password at https://cloudder.vercel.app/settings/security.' +
              '\nCloudder will never ask for your password in an email.',
          }),
        })
        if (response.ok) {
          outcome = 'sent'
          sent++
        }
      } catch {
        /* A later registration can retry, with the same idempotency key. */
      }
    }
    const finished = await admin.rpc('finish_login_email', { event_id: job.id, outcome })
    if (finished.error) throw finished.error
  }
  return { sent }
}
