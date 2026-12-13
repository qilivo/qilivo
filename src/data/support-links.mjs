import { patreonProfile } from '../lib/support.mjs';

// The site owner supplies a public checkout URL. Browsers only contact the
// selected provider when a visitor follows its link on the support page.
export function supportLinks(patreon, oneTime) {
  const monthly = patreonProfile(patreon);
  if (!oneTime?.trim()) return { monthly, once: null };

  const url = new URL(oneTime.trim());
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !url.hostname.includes('.') || url.hostname === '127.0.0.1') {
    throw new Error('PUBLIC_ONE_TIME_SUPPORT_URL must be a public HTTPS payment link.');
  }
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|gclid$|fbclid$|msclkid$)/i.test(key)) url.searchParams.delete(key);
  }
  if (url.href === monthly) throw new Error('Use separate one-time and monthly support links.');
  return { monthly, once: url.href };
}
