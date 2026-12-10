// Payment helpers: Venmo deep links, Zelle hand-off, and mailto summaries. No server needed.

const digits = (s) => String(s || '').replace(/\D/g, '');
export const normalizePhone = (s) => {
  const d = digits(s);
  return d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
};

/** Venmo opens its app on phones (universal link) or the website on desktop.
 *  Prefers @username (most reliable), falls back to phone number. */
export function venmoUrl({ venmo, phone }, cents, note) {
  const recipient = (venmo || '').replace(/^@/, '') || normalizePhone(phone);
  if (!recipient) return null;
  const q = new URLSearchParams({ txn: 'pay', recipients: recipient, amount: (cents / 100).toFixed(2), note: note || 'SplitApp' });
  return `https://venmo.com/?${q}`;
}

/** Zelle has no public link that pre-fills an amount; it lives inside each bank's app.
 *  We give back the details to paste. */
export function zelleTarget({ phone, email }) {
  const p = normalizePhone(phone);
  if (p.length === 10) return `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}`;
  return p || email || null;
}

export function mailtoUrl(to, subject, body) {
  // Semicolons, not commas: Outlook rejects comma-separated recipients; Gmail/Apple Mail accept both.
  const list = (Array.isArray(to) ? to : [to]).filter(Boolean).map((a) => encodeURIComponent(a).replace(/%40/g, '@')).join(';');
  return `mailto:${list}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
