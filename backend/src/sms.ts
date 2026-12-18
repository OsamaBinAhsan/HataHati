import type { SmsSender } from './auth.js';
import { consoleSms } from './auth.js';
import { AppError } from './db.js';

/**
 * Picks the SMS sender from the environment.
 *  - SMS_PROVIDER=console  prints codes to the log. Refused in production: codes would leak into logs.
 *  - SMS_PROVIDER=none     phone sign-in is off (Google sign-in only).
 *  - SMS_PROVIDER=webhook  POSTs {to, text, sender} as JSON to SMS_WEBHOOK_URL with
 *                          "Authorization: Bearer SMS_WEBHOOK_TOKEN". Put a small adapter for your
 *                          BTRC-listed provider's API behind that URL.
 */
export function createSms(env: Record<string, string | undefined> = process.env): SmsSender {
  const provider = env.SMS_PROVIDER ?? (env.NODE_ENV === 'production' ? '' : 'console');
  if (provider === 'console') {
    if (env.NODE_ENV === 'production') throw new Error('SMS_PROVIDER=console is not allowed in production');
    return consoleSms;
  }
  if (provider === 'none') {
    // Google-only sign-in: phone codes are switched off.
    return { async send() { throw new AppError(503, 'ERR_PHONE_LOGIN_OFF', 'Sign in with Google'); } };
  }
  if (provider === 'webhook') {
    const url = env.SMS_WEBHOOK_URL;
    if (!url) throw new Error('SMS_WEBHOOK_URL is required for SMS_PROVIDER=webhook');
    return {
      async send(phone, text) {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(env.SMS_WEBHOOK_TOKEN ? { authorization: `Bearer ${env.SMS_WEBHOOK_TOKEN}` } : {}) },
          body: JSON.stringify({ to: phone, text, sender: env.SMS_SENDER_ID ?? 'HataHati' }),
          signal: AbortSignal.timeout(8000),
        }).catch(() => null);
        if (!res || !res.ok) throw new AppError(503, 'ERR_SMS_FAILED', 'Could not send the code. Try again shortly.');
      },
    };
  }
  throw new Error('Set SMS_PROVIDER to "webhook" (or "console" outside production)');
}
