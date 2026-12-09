export const newId = (len = 12) => {
  const a = 'abcdefghijkmnopqrstuvwxyz23456789';
  const b = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(b, (x) => a[x % a.length]).join('');
};
// Invite codes: unambiguous uppercase letters/digits, 8 chars (~40 bits).
export const newInviteCode = () => {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(b, (x) => a[x % a.length]).join('');
};
export const nowIso = () => new Date().toISOString();
