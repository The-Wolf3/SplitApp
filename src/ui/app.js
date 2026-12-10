import { h, toast, modal, confirmDialog, copyText } from './dom.js';
import { venmoUrl, zelleTarget, mailtoUrl } from './pay.js';
import { formatMoney, parseAmount, toInput } from '../core/money.js';
import { computeShares, validatePaidBy, distribute } from '../core/split.js';
import { netBalances, simplifyDebts, pairwiseDebts, spendingByMember, makePayment } from '../core/balances.js';
import { newId } from '../data/util.js';

export const CATEGORIES = {
  general: '🧾 General', food: '🍽️ Food & dining', groceries: '🛒 Groceries', drinks: '🍻 Drinks',
  lodging: '🏠 Lodging', transport: '🚗 Transport', flights: '✈️ Flights', activities: '🎟️ Activities',
  utilities: '💡 Utilities', rent: '🔑 Rent', shopping: '🛍️ Shopping', other: '📦 Other',
};
const catIcon = (c) => (CATEGORIES[c] || CATEGORIES.general).split(' ')[0];
const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'MXN', 'AUD', 'JPY', 'CHF'];
const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time

const S = { api: null, user: null, groups: [], subs: [], groupEntries: {} };

// Date for a new entry: the last date typed in this group (so a batch of receipts keeps
// its date), else the group's own date if one is set, else today.
const LAST_DATE_KEY = 'splitapp:lastDate';
const lastDates = () => { try { return JSON.parse(sessionStorage.getItem(LAST_DATE_KEY)) || {}; } catch { return {}; } };
const rememberDate = (gid, d) => { const all = lastDates(); all[gid] = d; try { sessionStorage.setItem(LAST_DATE_KEY, JSON.stringify(all)); } catch { /* private mode */ } };
const defaultDate = (group) => lastDates()[group.id] || group.date || today();
const longDate = (d) => new Date(d + 'T12:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const main = () => document.getElementById('main');
const clearSubs = () => { S.subs.forEach((u) => u && u()); S.subs = []; };

export async function start(api) {
  S.api = api;
  document.body.dataset.backend = api.kind;
  api.onAuth((user) => {
    S.user = user;
    renderTopbar();
    route();
  });
  window.addEventListener('hashchange', route);
}

// ───────────────────────── routing ─────────────────────────
function route() {
  clearSubs();
  const root = main();
  root.replaceChildren();
  if (!S.user) return renderSignIn(root);
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'join' && parts[1]) return renderJoin(root, decodeURIComponent(parts[1]));
  if (parts[0] === 'g' && parts[1]) return renderGroup(root, parts[1], parts[2] || 'expenses');
  return renderHome(root);
}
const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };

function renderTopbar() {
  const bar = document.getElementById('account');
  bar.replaceChildren();
  if (!S.user) return;
  bar.append(h('button.chip', { type: 'button', onclick: openAccount }, S.api.kind === 'local' ? 'This device' : S.user.name || S.user.email));
}

function openAccount() {
  modal('Account & data', (close) => h('div.modal-body', {},
    S.api.kind === 'local'
      ? h('p.muted', {}, 'Local mode: your groups are stored only in this browser. Fill in the Firebase config to share groups with friends.')
      : h('p', {}, 'Signed in as ', h('strong', {}, S.user.email || S.user.name)),
    h('div.stack', {},
      h('button.btn.ghost', { type: 'button', onclick: exportData }, '⬇️ Export all my data (JSON)'),
      h('label.btn.ghost', {}, '⬆️ Import from JSON', h('input', { type: 'file', accept: 'application/json', hidden: true, onchange: (e) => importData(e, close) })),
      S.api.kind !== 'local' && h('button.btn.ghost', { type: 'button', onclick: async () => { close(); await S.api.signOut(); go('#/'); } }, 'Sign out'),
    ),
  ));
}

async function exportData() {
  const data = await S.api.exportAll();
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: `splitapp-export-${today()}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function importData(e, close) {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const n = await S.api.importAll(JSON.parse(await f.text()));
    toast(`Imported ${n} group${n === 1 ? '' : 's'}.`);
    close(); go('#/');
  } catch (err) { toast(`Import failed: ${err.message}`); }
}

// ───────────────────────── sign in ─────────────────────────
function renderSignIn(root) {
  let create = false;
  const err = h('p.error');
  const name = h('input', { type: 'text', placeholder: 'Your name', autocomplete: 'name', hidden: true });
  const email = h('input', { type: 'email', placeholder: 'Email', autocomplete: 'email', required: true });
  const pw = h('input', { type: 'password', placeholder: 'Password (6+ characters)', autocomplete: 'current-password', required: true, minLength: 6 });
  const submit = h('button.btn.primary', { type: 'submit' }, 'Sign in');
  const toggle = h('button.link', { type: 'button', onclick: () => {
    create = !create;
    name.hidden = !create;
    submit.textContent = create ? 'Create account' : 'Sign in';
    toggle.textContent = create ? 'I already have an account' : 'New here? Create an account';
    pw.autocomplete = create ? 'new-password' : 'current-password';
  } }, 'New here? Create an account');
  const run = (fn) => async () => { err.textContent = ''; try { await fn(); } catch (e) { err.textContent = friendlyAuthError(e); } };
  root.append(h('section.card.signin', {},
    h('h1', {}, 'Split costs with friends'),
    h('p.muted', {}, 'Sign in to see the trips and groups shared with you.'),
    h('button.btn.google', { type: 'button', onclick: run(() => S.api.signIn('google')) }, 'Continue with Google'),
    h('div.divider', {}, 'or'),
    h('form.stack', { onsubmit: (e) => { e.preventDefault(); run(() => S.api.signIn('password', { email: email.value, password: pw.value, create, name: name.value }))(); } },
      name, email, pw, submit),
    h('div.row.spread', {}, toggle,
      h('button.link', { type: 'button', onclick: run(async () => {
        if (!email.value) throw new Error('Type your email first.');
        await S.api.signIn('reset', { email: email.value });
        toast('Password reset email sent.');
      }) }, 'Forgot password?')),
    err,
  ));
}
function friendlyAuthError(e) {
  const c = e.code || '';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found')) return 'Email or password is incorrect.';
  if (c.includes('email-already-in-use')) return 'An account with that email already exists. Sign in instead.';
  if (c.includes('weak-password')) return 'Password needs at least 6 characters.';
  if (c.includes('popup-closed')) return 'Sign-in window was closed.';
  return e.message || String(e);
}

// ───────────────────────── home ─────────────────────────
function myMember(g) { return g?.members?.find((m) => m.uid && m.uid === S.user.uid); }

function renderHome(root) {
  const list = h('div.group-list');
  const totals = h('div.totals');
  const head = h('div.page-head', {},
    h('h1', {}, 'Your groups'),
    h('div.row', {},
      S.api.capabilities.multiUser && h('button.btn.ghost', { type: 'button', onclick: openJoinByCode }, 'Join with code'),
      h('button.btn.primary', { type: 'button', onclick: openNewGroup }, '+ New group')));
  root.append(head, totals, list);

  const entrySubs = new Map();
  const draw = () => {
    list.replaceChildren();
    let owed = 0, owe = 0;
    if (!S.groups.length) {
      list.append(h('div.empty', {}, h('p', {}, 'No groups yet.'), h('p.muted', {}, 'Make one for a trip, your apartment, or a dinner club.')));
    }
    for (const g of S.groups) {
      const me = myMember(g);
      const entries = S.groupEntries[g.id];
      let line = h('span.muted', {}, '…');
      if (entries) {
        const net = netBalances(g.members.map((m) => m.id), entries);
        const mine = me ? net[me.id] || 0 : 0;
        if (mine > 0) owed += mine; else owe -= mine; // NB: mixes currencies if groups differ
        line = !me ? h('span.muted', {}, `${g.members.length} people`)
          : mine > 0 ? h('span.pos', {}, `you are owed ${formatMoney(mine, g.currency)}`)
          : mine < 0 ? h('span.neg', {}, `you owe ${formatMoney(-mine, g.currency)}`)
          : h('span.muted', {}, 'settled up');
      }
      list.append(h('a.group-card', { href: `#/g/${g.id}` },
        h('div.avatar', {}, initials(g.name)),
        h('div.grow', {}, h('div.title', {}, g.name), h('div.sub', {}, g.members.map((m) => m.name).join(', '))),
        h('div.right', {}, line)));
    }
    totals.replaceChildren(
      h('div.total-card', {}, h('div.muted', {}, 'You are owed'), h('div.big.pos', {}, formatMoney(owed, S.groups[0]?.currency))),
      h('div.total-card', {}, h('div.muted', {}, 'You owe'), h('div.big.neg', {}, formatMoney(owe, S.groups[0]?.currency))),
    );
  };
  S.subs.push(S.api.watchGroups((groups) => {
    S.groups = groups;
    for (const g of groups) {
      if (!entrySubs.has(g.id)) entrySubs.set(g.id, S.api.watchEntries(g.id, (es) => { S.groupEntries[g.id] = es; draw(); }));
    }
    draw();
  }));
  S.subs.push(() => entrySubs.forEach((u) => u()));
}
const initials = (s) => (s || '?').split(/\s+/).map((w) => [...w][0]).slice(0, 2).join('').toUpperCase();

function openNewGroup() {
  modal('New group', (close) => {
    const name = h('input', { type: 'text', placeholder: 'e.g. Tahoe ski trip', required: true, maxLength: 80 });
    const currency = h('select', {}, CURRENCIES.map((c) => h('option', { value: c }, c)));
    const gdate = h('input', { type: 'date' });
    const myName = h('input', { type: 'text', value: S.api.kind === 'local' ? '' : S.user.name || '', placeholder: 'Your name', required: true });
    const others = h('div.stack');
    const addRow = () => others.append(h('div.row', {}, h('input.grow', { type: 'text', placeholder: 'Friend’s name', 'data-friend': '1' }),
      h('button.icon-btn', { type: 'button', 'aria-label': 'Remove', onclick: (e) => e.target.closest('.row').remove() }, '✕')));
    addRow(); addRow();
    return h('form.modal-body.stack', { onsubmit: async (e) => {
      e.preventDefault();
      const members = [{ name: myName.value.trim(), uid: S.user.uid, email: S.user.email || '' },
        ...[...others.querySelectorAll('[data-friend]')].map((i) => i.value.trim()).filter(Boolean).map((n) => ({ name: n }))];
      const id = await S.api.createGroup({ name: name.value.trim(), currency: currency.value, date: gdate.value || '', members });
      close(); go(`#/g/${id}`);
    } },
      field('Group name', name), h('div.grid2', {}, field('Currency', currency), field('Date (optional)', gdate, 'New expenses default to it.')),
      field('Your name in this group', myName),
      h('div.label', {}, 'Who else is in it?'),
      others,
      h('button.link', { type: 'button', onclick: addRow }, '+ add another person'),
      S.api.capabilities.multiUser && h('p.muted.small', {}, 'You’ll get an invite code to share, so friends can sign in and see this group.'),
      h('div.actions', {}, h('button.btn.primary', { type: 'submit' }, 'Create group')));
  });
}

function field(label, input, hint) {
  return h('label.field', {}, h('span.label', {}, label), input, hint && h('span.muted.small', {}, hint));
}

// ───────────────────────── join ─────────────────────────
function openJoinByCode() {
  modal('Join a group', (close) => {
    const code = h('input', { type: 'text', placeholder: 'Invite code', required: true, autocapitalize: 'characters', style: { textTransform: 'uppercase' } });
    return h('form.modal-body.stack', { onsubmit: (e) => { e.preventDefault(); close(); go(`#/join/${encodeURIComponent(code.value.trim().toUpperCase())}`); } },
      field('Invite code', code), h('div.actions', {}, h('button.btn.primary', { type: 'submit' }, 'Next')));
  });
}

async function renderJoin(root, code) {
  root.append(h('p.muted', {}, 'Looking up invite…'));
  let inv;
  try { inv = await S.api.previewInvite(code); } catch (e) { inv = null; console.error(e); }
  root.replaceChildren();
  if (!inv) {
    root.append(h('section.card', {}, h('h2', {}, 'Invite not found'), h('p.muted', {}, 'Double-check the code, or ask for a new link.'), h('a.btn.ghost', { href: '#/' }, 'Back')));
    return;
  }
  const already = S.groups.find((g) => g.id === inv.groupId);
  if (already) return go(`#/g/${inv.groupId}`);
  const open = inv.members.filter((m) => !m.claimed);
  const err = h('p.error');
  const nameInput = h('input', { type: 'text', value: S.user.name || '', placeholder: 'Your name' });
  const doJoin = async (opts) => {
    try { const gid = await S.api.joinGroup(code, opts); toast(`Joined ${inv.groupName}`); go(`#/g/${gid}`); }
    catch (e) { err.textContent = e.message; }
  };
  root.append(h('section.card.stack', {},
    h('h1', {}, `Join “${inv.groupName}”`),
    open.length ? h('div.stack', {}, h('p', {}, 'Which one is you?'),
      open.map((m) => h('button.btn.ghost', { type: 'button', onclick: () => doJoin({ memberId: m.id }) }, `I’m ${m.name}`))) : null,
    h('p.muted', {}, open.length ? 'Not on the list?' : 'Add yourself to the group:'),
    h('div.row', {}, h('div.grow', {}, nameInput), h('button.btn.primary', { type: 'button', onclick: () => doJoin({ name: nameInput.value.trim() }) }, 'Join as new person')),
    err));
}

// ───────────────────────── group view ─────────────────────────
function renderGroup(root, gid, tab) {
  let group, entries;
  const body = h('div');
  root.append(body);
  const draw = () => {
    if (group === null) {
      body.replaceChildren(h('section.card', {}, h('h2', {}, 'Group not available'), h('p.muted', {}, 'It may have been deleted, or you are not a member.'), h('a.btn.ghost', { href: '#/' }, 'Back to groups')));
      return;
    }
    if (!group || !entries) { body.replaceChildren(h('p.muted', {}, 'Loading…')); return; }
    const ctx = makeCtx(group, entries);
    const tabs = [['expenses', 'Expenses'], ['balances', 'Balances'], ['people', 'People & settings']];
    body.replaceChildren(
      h('div.page-head', {},
        h('div', {}, h('a.back', { href: '#/' }, '‹ Groups'), h('h1', {}, group.name),
          group.date && h('p.muted.small', {}, `📅 ${longDate(group.date)}`), myHeadline(ctx)),
        h('div.row', {},
          h('button.btn.ghost', { type: 'button', onclick: () => openPayment(ctx) }, 'Settle up'),
          h('button.btn.primary', { type: 'button', onclick: () => openExpense(ctx) }, '+ Add expense'))),
      h('nav.tabs', {}, tabs.map(([k, l]) => h('a', { href: `#/g/${gid}/${k}`, class: k === tab ? 'active' : '' }, l))),
      tab === 'balances' ? renderBalances(ctx) : tab === 'people' ? renderPeople(ctx) : renderExpenses(ctx),
    );
  };
  S.subs.push(S.api.watchGroup(gid, (g) => { group = g; draw(); }));
  S.subs.push(S.api.watchEntries(gid, (es) => { entries = es; draw(); }));
  draw();
}

function makeCtx(group, entries) {
  const ids = group.members.map((m) => m.id);
  const byId = Object.fromEntries(group.members.map((m) => [m.id, m]));
  let net;
  try { net = netBalances(ids, entries); } catch (e) { console.error(e); net = {}; }
  const me = myMember(group);
  const money = (c) => formatMoney(c, group.currency);
  const nameOf = (id) => (byId[id]?.name || 'Former member') + (me && id === me.id ? ' (you)' : '');
  return { group, entries, ids, byId, net, me, money, nameOf };
}

function myHeadline({ me, net, money }) {
  if (!me) return h('p.muted', {}, 'You’re viewing this group. Link yourself to a person under People & settings.');
  const n = net[me.id] || 0;
  return n > 0 ? h('p.pos', {}, `You are owed ${money(n)} overall`)
    : n < 0 ? h('p.neg', {}, `You owe ${money(-n)} overall`)
    : h('p.muted', {}, 'You are all settled up');
}

function renderExpenses(ctx) {
  const { entries, money, nameOf, me } = ctx;
  if (!entries.length) return h('div.empty', {}, h('p', {}, 'No expenses yet.'), h('button.btn.primary', { type: 'button', onclick: () => openExpense(ctx) }, 'Add the first one'));
  const out = h('div.entries');
  let month = '';
  for (const e of entries) {
    const m = new Date(e.date + 'T12:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    if (m !== month) { month = m; out.append(h('h3.month', {}, m)); }
    const d = new Date(e.date + 'T12:00');
    const dateBox = h('div.date', {}, h('span', {}, d.toLocaleDateString(undefined, { month: 'short' })), h('strong', {}, d.getDate()));
    if (e.kind === 'payment') {
      const [from] = Object.keys(e.paidBy);
      const [to] = Object.keys(e.split.values);
      out.append(h('button.entry.payment', { type: 'button', onclick: () => openPayment(ctx, e) }, dateBox,
        h('div.icon', {}, '💸'),
        h('div.grow', {}, h('div.title', {}, `${nameOf(from)} paid ${nameOf(to)}`), e.description && e.description !== 'Payment' ? h('div.sub', {}, e.description) : null),
        h('div.right', {}, h('strong', {}, money(e.amount)))));
      continue;
    }
    let shares = {};
    try { shares = computeShares(e.amount, e.split); } catch { /* shown as-is */ }
    const payers = Object.keys(e.paidBy);
    const paidLine = payers.length === 1 ? `${nameOf(payers[0])} paid ${money(e.amount)}` : `${payers.length} people paid ${money(e.amount)}`;
    let mine = null;
    if (me) {
      const delta = (e.paidBy[me.id] || 0) - (shares[me.id] || 0);
      mine = delta > 0 ? h('div.pos.small', {}, `you lent ${money(delta)}`)
        : delta < 0 ? h('div.neg.small', {}, `you borrowed ${money(-delta)}`)
        : h('div.muted.small', {}, shares[me.id] ? 'even' : 'not involved');
    }
    out.append(h('button.entry', { type: 'button', onclick: () => openExpense(ctx, e) }, dateBox,
      h('div.icon', {}, catIcon(e.category)),
      h('div.grow', {}, h('div.title', {}, e.description), e.notes && h('div.note', { title: e.notes }, e.notes), h('div.sub', {}, paidLine)),
      h('div.right', {}, mine)));
  }
  return out;
}

// ───────────────────────── balances ─────────────────────────
function suggestedTransfers(ctx) {
  return ctx.group.simplify === false ? pairwiseDebts(ctx.entries) : simplifyDebts(ctx.net);
}

function renderBalances(ctx) {
  const { group, ids, net, money, nameOf, byId } = ctx;
  const transfers = suggestedTransfers(ctx);
  const max = Math.max(1, ...ids.map((id) => Math.abs(net[id] || 0)));
  const spend = spendingByMember(ctx.entries);
  const totalSpend = Object.values(spend).reduce((a, b) => a + b, 0);

  const balanceRows = ids.map((id) => {
    const n = net[id] || 0;
    return h('div.bal-row', {},
      h('div.name', {}, nameOf(id)),
      h('div.bar-wrap', {}, h('div', { class: `bar ${n >= 0 ? 'pos-bg' : 'neg-bg'}`, style: { width: `${(Math.abs(n) / max) * 100}%`, [n >= 0 ? 'left' : 'right']: '50%' } })),
      h('div', { class: `amt ${n > 0 ? 'pos' : n < 0 ? 'neg' : 'muted'}` }, n > 0 ? `gets back ${money(n)}` : n < 0 ? `owes ${money(-n)}` : 'settled'));
  });

  const txRows = transfers.map((t) => {
    const to = byId[t.to] || {};
    const note = `${group.name} (SplitApp)`;
    const v = venmoUrl(to, t.amount, note);
    const z = zelleTarget(to);
    return h('div.tx', {},
      h('div.grow', {}, h('strong', {}, nameOf(t.from)), ' owes ', h('strong', {}, nameOf(t.to)), ' ', h('span.amount', {}, money(t.amount))),
      h('div.row.wrap', {},
        v && h('a.btn.small.venmo', { href: v, target: '_blank', rel: 'noopener' }, 'Venmo'),
        z && h('button.btn.small.zelle', { type: 'button', onclick: () => zelleHandoff(to, z, t.amount, money) }, 'Zelle'),
        !v && !z && h('span.muted.small', {}, `add ${to.name || 'their'} phone or Venmo to pay in one tap`),
        h('button.btn.small.ghost', { type: 'button', onclick: () => openPayment(ctx, null, t) }, 'Mark paid')));
  });

  const withEmail = group.members.filter((m) => m.email);
  return h('div.stack', {},
    h('section.card', {}, h('h2', {}, 'Who’s up and who’s down'), balanceRows),
    h('section.card', {},
      h('div.row.spread', {}, h('h2', {}, 'How to settle up'),
        h('label.switch.small', {}, h('input', { type: 'checkbox', checked: group.simplify !== false, onchange: (e) => S.api.updateGroup(group.id, { simplify: e.target.checked }) }), ' Simplify debts')),
      h('p.muted.small', {}, group.simplify !== false
        ? 'Simplified: the fewest payments that square everyone up (someone may pay a person they didn’t borrow from directly).'
        : 'Direct: each person pays back exactly who they borrowed from.'),
      transfers.length ? txRows : h('p', {}, 'Everyone is settled up. 🎉')),
    h('section.card', {},
      h('div.row.spread', {}, h('h2', {}, 'Email everyone their amount'),
        h('a.btn.small.primary', { href: withEmail.length ? mailtoUrl(withEmail.map((m) => m.email), `${group.name}: who owes what`, groupSummaryText(ctx, transfers)) : null, 'aria-disabled': !withEmail.length }, 'Email all')),
      h('p.muted.small', {}, 'Opens your email app with the summary filled in. Each person can also get their own note.'),
      group.members.map((m) => h('div.row.spread.person-mail', {},
        h('span', {}, nameOf(m.id)),
        m.email ? h('a.btn.small.ghost', { href: mailtoUrl(m.email, `${group.name}: your balance`, personSummaryText(ctx, transfers, m.id)) }, `Email ${m.email}`)
          : h('a.small.link', { href: `#/g/${group.id}/people` }, 'add email')))),
    h('section.card', {}, h('h2', {}, 'Spending'),
      h('p.muted', {}, `Total group spending: ${money(totalSpend)}`),
      ids.map((id) => h('div.row.spread', {}, h('span', {}, nameOf(id)), h('span', {}, money(spend[id] || 0))))),
  );
}

async function zelleHandoff(to, target, cents, money) {
  const ok = await copyText(target);
  modal('Pay with Zelle', (close) => h('div.modal-body.stack', {},
    h('p', {}, 'Zelle doesn’t allow apps to pre-fill a payment, so open your bank app’s Zelle screen and use:'),
    h('div.kv', {}, h('span.muted', {}, 'Send to'), h('strong', {}, `${to.name} · ${target}`)),
    h('div.kv', {}, h('span.muted', {}, 'Amount'), h('strong', {}, money(cents))),
    h('div.row', {},
      h('button.btn.ghost', { type: 'button', onclick: async () => toast((await copyText(target)) ? 'Recipient copied' : 'Copy failed') }, 'Copy recipient'),
      h('button.btn.ghost', { type: 'button', onclick: async () => toast((await copyText((cents / 100).toFixed(2))) ? 'Amount copied' : 'Copy failed') }, 'Copy amount')),
    ok && h('p.muted.small', {}, 'Recipient already copied to your clipboard.'),
    h('p.muted.small', {}, 'After you send it, tap “Mark paid” so the balances update.'),
    h('div.actions', {}, h('button.btn.primary', { type: 'button', onclick: close }, 'Done'))));
}

function groupSummaryText(ctx, transfers) {
  const { group, money, byId } = ctx;
  const lines = [`Here's where we stand for "${group.name}":`, ''];
  if (!transfers.length) lines.push('Everyone is settled up!');
  for (const t of transfers) lines.push(`• ${byId[t.from]?.name} owes ${byId[t.to]?.name} ${money(t.amount)}${payHint(byId[t.to], t.amount, group)}`);
  lines.push('', `Total spent: ${money(Object.values(spendingByMember(ctx.entries)).reduce((a, b) => a + b, 0))}`, 'Sent from SplitApp');
  return lines.join('\n');
}
function personSummaryText(ctx, transfers, mid) {
  const { group, money, byId } = ctx;
  const p = byId[mid];
  const lines = [`Hi ${p.name},`, '', `Here's your balance for "${group.name}":`, ''];
  const pays = transfers.filter((t) => t.from === mid);
  const gets = transfers.filter((t) => t.to === mid);
  if (!pays.length && !gets.length) lines.push('You are all settled up. Nothing to do!');
  for (const t of pays) lines.push(`• You owe ${byId[t.to]?.name} ${money(t.amount)}${payHint(byId[t.to], t.amount, group)}`);
  for (const t of gets) lines.push(`• ${byId[t.from]?.name} owes you ${money(t.amount)}`);
  lines.push('', 'Sent from SplitApp');
  return lines.join('\n');
}
function payHint(to, cents, group) {
  if (!to) return '';
  const v = venmoUrl(to, cents, `${group.name} (SplitApp)`);
  const z = zelleTarget(to);
  const parts = [];
  if (v) parts.push(`Venmo: ${v}`);
  if (z) parts.push(`Zelle: ${z}`);
  return parts.length ? `\n   ${parts.join('\n   ')}` : '';
}

// ───────────────────────── people & settings ─────────────────────────
function renderPeople(ctx) {
  const { group, entries, me, money, net } = ctx;
  const used = new Set();
  for (const e of entries) { Object.keys(e.paidBy).forEach((m) => used.add(m)); Object.keys(e.split.values || {}).forEach((m) => used.add(m)); }
  const inviteLink = `${location.origin}${location.pathname}#/join/${group.inviteCode}`;

  const people = group.members.map((m) => h('div.person', {},
    h('div.avatar.small', {}, initials(m.name)),
    h('div.grow', {},
      h('div.title', {}, m.name, m.uid && me && m.id === me.id ? h('span.badge', {}, 'you') : m.uid ? h('span.badge.muted', {}, 'joined') : null),
      h('div.sub', {}, [m.email, m.phone, m.venmo && `Venmo @${m.venmo.replace(/^@/, '')}`].filter(Boolean).join(' · ') || 'no contact info yet')),
    h('div.row', {},
      h('button.btn.small.ghost', { type: 'button', onclick: () => openMember(ctx, m) }, 'Edit'),
      !used.has(m.id) && !(me && m.id === me.id) && h('button.btn.small.ghost', { type: 'button', onclick: async () => {
        if (!(await confirmDialog(`Remove ${m.name} from the group?`, 'Remove'))) return;
        await S.api.updateGroup(group.id, { members: group.members.filter((x) => x.id !== m.id), memberUids: (group.memberUids || []).filter((u) => u !== m.uid) });
      } }, 'Remove'))));

  const name = h('input', { type: 'text', value: group.name, maxLength: 80 });
  const currency = h('select', {}, CURRENCIES.map((c) => h('option', { value: c, selected: c === group.currency }, c)));
  const gdate = h('input', { type: 'date', value: group.date || '' });
  return h('div.stack', {},
    h('section.card', {}, h('div.row.spread', {}, h('h2', {}, 'People'), h('button.btn.small.primary', { type: 'button', onclick: () => openMember(ctx, null) }, '+ Add person')),
      h('p.muted.small', {}, 'Add an email to send someone their total, and a phone number or Venmo username so others can pay them in one tap.'),
      people),
    S.api.capabilities.multiUser && h('section.card', {}, h('h2', {}, 'Invite friends'),
      h('p.muted.small', {}, 'Anyone with this code can sign in and join, then see the group’s expenses. Only share it with the people in the group.'),
      h('div.invite', {}, h('code', {}, group.inviteCode),
        h('button.btn.small.ghost', { type: 'button', onclick: async () => toast((await copyText(inviteLink)) ? 'Invite link copied' : inviteLink) }, 'Copy invite link'),
        h('a.btn.small.ghost', { href: mailtoUrl(group.members.map((m) => !m.uid && m.email).filter(Boolean), `Join “${group.name}” on SplitApp`, `Join our group to track shared expenses:\n${inviteLink}\n\nInvite code: ${group.inviteCode}`) }, 'Email invite'))),
    h('section.card.stack', {}, h('h2', {}, 'Group settings'),
      field('Name', name), field('Currency', currency),
      field('Group date (optional)', h('div.row', {}, gdate, h('button.btn.small.ghost', { type: 'button', onclick: () => { gdate.value = ''; } }, 'Clear')),
        'When set, new expenses and payments start on this date. Handy for a one-day trip or event.'),
      h('div.actions', {}, h('button.btn.primary', { type: 'button', onclick: async () => { await S.api.updateGroup(group.id, { name: name.value.trim() || group.name, currency: currency.value, date: gdate.value || '' }); toast('Saved'); } }, 'Save'))),
    h('section.card.stack.danger-zone', {}, h('h2', {}, 'Danger zone'),
      h('p.muted.small', {}, Object.values(net).some((v) => v) ? `Heads up: balances aren’t settled (${money(Object.values(net).filter((v) => v > 0).reduce((a, b) => a + b, 0))} outstanding).` : 'All balances are settled.'),
      h('button.btn.danger', { type: 'button', onclick: async () => {
        if (!(await confirmDialog(`Delete “${group.name}” and all its expenses for everyone? This can’t be undone.`))) return;
        await S.api.deleteGroup(group.id); go('#/');
      } }, 'Delete group')));
}

function openMember(ctx, m) {
  const { group, me } = ctx;
  modal(m ? `Edit ${m.name}` : 'Add a person', (close) => {
    const name = h('input', { type: 'text', value: m?.name || '', required: true, maxLength: 60 });
    const email = h('input', { type: 'email', value: m?.email || '', placeholder: 'friend@example.com' });
    const phone = h('input', { type: 'tel', value: m?.phone || '', placeholder: '(555) 123-4567' });
    const venmo = h('input', { type: 'text', value: m?.venmo || '', placeholder: '@username' });
    const linkMe = !me && m && !m.uid && h('label.switch', {}, h('input', { type: 'checkbox', name: 'me' }), ' This is me');
    return h('form.modal-body.stack', { onsubmit: async (e) => {
      e.preventDefault();
      const rec = { name: name.value.trim(), email: email.value.trim(), phone: phone.value.trim(), venmo: venmo.value.trim().replace(/^@/, '') };
      const isMe = linkMe && linkMe.querySelector('input').checked;
      const members = m
        ? group.members.map((x) => (x.id === m.id ? { ...x, ...rec, ...(isMe ? { uid: S.user.uid } : {}) } : x))
        : [...group.members, { id: newId(8), uid: null, ...rec }];
      await S.api.updateGroup(group.id, { members });
      close();
    } },
      field('Name', name), field('Email', email, 'Used for “email their amount”.'),
      field('Phone', phone, 'Used for Zelle and as a Venmo fallback.'), field('Venmo username', venmo),
      linkMe, h('div.actions', {}, h('button.btn.primary', { type: 'submit' }, 'Save')));
  });
}

// ───────────────────────── expense editor ─────────────────────────
function openExpense(ctx, existing = null) {
  const { group, me, money } = ctx;
  const members = group.members;
  modal(existing ? 'Edit expense' : 'Add an expense', (close) => {
    const err = h('p.error');
    const desc = h('input', { type: 'text', placeholder: 'What was it? e.g. Groceries', required: true, maxLength: 120, value: existing?.description || '' });
    const amount = h('input', { type: 'text', inputMode: 'decimal', placeholder: '0.00', required: true, value: existing ? toInput(existing.amount) : '' });
    const date = h('input', { type: 'date', value: existing?.date || defaultDate(group), required: true });
    const category = h('select', {}, Object.entries(CATEGORIES).map(([k, l]) => h('option', { value: k, selected: k === (existing?.category || 'general') }, l)));
    const notes = h('textarea', { rows: 2, placeholder: 'Comment (optional), e.g. who ordered what', value: existing?.notes || '', maxLength: 500 });

    // Paid by: one person, or several with amounts.
    const payerIds = existing ? Object.keys(existing.paidBy) : [me?.id || members[0].id];
    let multiPay = payerIds.length > 1;
    const payer = h('select', {}, members.map((m) => h('option', { value: m.id, selected: m.id === payerIds[0] }, ctx.nameOf(m.id))), h('option', { value: '__multi' }, 'Multiple people…'));
    const payInputs = Object.fromEntries(members.map((m) => [m.id, h('input', { type: 'text', inputMode: 'decimal', placeholder: '0.00', value: existing && multiPay && existing.paidBy[m.id] ? toInput(existing.paidBy[m.id]) : '' })]));
    const payMulti = h('div.stack.indent', { hidden: !multiPay }, members.map((m) => h('div.row.spread', {}, h('span', {}, ctx.nameOf(m.id)), payInputs[m.id])));
    if (multiPay) payer.value = '__multi';
    payer.onchange = () => { multiPay = payer.value === '__multi'; payMulti.hidden = !multiPay; update(); };

    // Split.
    let type = existing?.split?.type || 'equal';
    const vals = existing?.split?.values || {};
    const include = Object.fromEntries(members.map((m) => [m.id, existing ? (type === 'equal' ? !!vals[m.id] : vals[m.id] != null && Number(vals[m.id]) !== 0) : true]));
    const rows = {};
    const splitBox = h('div.split-rows');
    const status = h('div.split-status');
    const typeBtns = h('div.segmented', { role: 'tablist' });
    const TYPES = [['equal', 'Equally'], ['percent', 'By %'], ['exact', 'By amount'], ['shares', 'By shares']];
    const evenPercents = () => {
      const on = members.filter((m) => include[m.id]).map((m) => m.id);
      const p = distribute(10000, Object.fromEntries(on.map((id) => [id, 1]))); // hundredths of a percent
      return Object.fromEntries(on.map((id) => [id, (p[id] / 100).toString()]));
    };
    const buildRows = (prefill) => {
      splitBox.replaceChildren();
      for (const m of members) {
        const cb = h('input', { type: 'checkbox', checked: include[m.id], onchange: () => {
          include[m.id] = cb.checked;
          if (type === 'percent') { const ev = evenPercents(); for (const mm of members) rows[mm.id].input.value = ev[mm.id] || ''; }
          if (type === 'shares') rows[m.id].input.value = cb.checked ? '1' : '';
          if (type === 'exact' && !cb.checked) rows[m.id].input.value = '';
          update();
        } });
        const input = h('input.num', { type: 'text', inputMode: 'decimal', hidden: type === 'equal', value: prefill?.[m.id] ?? '', oninput: () => { cb.checked = include[m.id] = !!parseFloat(input.value); update(); } });
        const share = h('span.muted.small.share');
        rows[m.id] = { input, share, cb };
        splitBox.append(h('label.split-row', {}, cb, h('span.grow', {}, ctx.nameOf(m.id)), input,
          type === 'percent' ? h('span.unit', {}, '%') : type === 'shares' ? h('span.unit', {}, 'shares') : null, share));
      }
    };
    const setType = (t, prefill) => {
      type = t;
      typeBtns.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.t === t));
      if (!prefill) {
        if (t === 'percent') prefill = evenPercents();
        else if (t === 'shares') prefill = Object.fromEntries(members.filter((m) => include[m.id]).map((m) => [m.id, '1']));
        else if (t === 'exact') {
          const total = parseAmount(amount.value);
          if (total > 0) { const d = distribute(total, Object.fromEntries(members.filter((m) => include[m.id]).map((m) => [m.id, 1]))); prefill = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, toInput(v)])); }
        }
      }
      buildRows(prefill);
      update();
    };
    TYPES.forEach(([t, l]) => typeBtns.append(h('button', { type: 'button', 'data-t': t, onclick: () => setType(t) }, l)));

    const readSplit = () => {
      const values = {};
      for (const m of members) {
        if (!include[m.id]) continue;
        const raw = rows[m.id].input.value;
        if (type === 'equal') values[m.id] = true;
        else if (type === 'exact') { const c = parseAmount(raw); if (c) values[m.id] = c; }
        else { const n = parseFloat(raw); if (n) values[m.id] = n; }
      }
      return { type, values };
    };
    const readPaidBy = (total) => {
      if (!multiPay) return { [payer.value]: total };
      const p = {};
      for (const m of members) { const c = parseAmount(payInputs[m.id].value); if (c) p[m.id] = c; }
      return p;
    };
    function update() {
      const total = parseAmount(amount.value);
      status.className = 'split-status';
      for (const m of members) rows[m.id].share.textContent = '';
      if (!(total > 0)) { status.textContent = 'Enter an amount to see each person’s share.'; return; }
      const split = readSplit();
      try {
        const shares = computeShares(total, split);
        for (const m of members) rows[m.id].share.textContent = shares[m.id] ? money(shares[m.id]) : '';
        status.textContent = `✓ ${Object.keys(shares).length} people · adds up to ${money(total)}`;
        status.classList.add('ok');
      } catch (e) {
        if (type === 'exact') {
          const sum = Object.values(split.values).reduce((a, b) => a + b, 0);
          status.textContent = `${money(total - sum)} ${total - sum >= 0 ? 'left to assign' : 'over'}`;
        } else if (type === 'percent') {
          const sum = Object.values(split.values).reduce((a, b) => a + b, 0);
          status.textContent = `${Math.round((100 - sum) * 100) / 100}% ${sum <= 100 ? 'left' : 'over'}`;
        } else status.textContent = e.message;
        status.classList.add('bad');
      }
    }
    amount.addEventListener('input', update);
    setType(type, existing ? Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, type === 'exact' ? toInput(v) : String(v)])) : null);

    const onSave = async (e) => {
      e.preventDefault();
      err.textContent = '';
      try {
        const total = parseAmount(amount.value);
        if (!(total > 0)) throw new Error('Enter an amount greater than zero.');
        const split = readSplit();
        computeShares(total, split);
        const paidBy = validatePaidBy(total, readPaidBy(total));
        const data = { kind: 'expense', description: desc.value.trim(), amount: total, date: date.value, category: category.value, paidBy, split, notes: notes.value.trim() };
        if (existing) await S.api.updateEntry(group.id, existing.id, data);
        else { await S.api.addEntry(group.id, data); rememberDate(group.id, data.date); }
        close();
        toast(existing ? 'Expense updated' : 'Expense added');
      } catch (ex) { err.textContent = ex.message; }
    };
    return h('form.modal-body.stack', { onsubmit: onSave },
      field('Description', desc),
      field('Comment', notes),
      h('div.grid2', {}, field(`Amount (${group.currency})`, amount), field('Date', date)),
      h('div.grid2', {}, field('Paid by', payer), field('Category', category)),
      payMulti,
      h('div.label', {}, 'Split'),
      typeBtns, splitBox, status,
      err,
      h('div.actions', {},
        existing && h('button.btn.danger.ghost', { type: 'button', onclick: async () => {
          if (!(await confirmDialog(`Delete “${existing.description}”?`))) return;
          await S.api.deleteEntry(group.id, existing.id); close(); toast('Deleted');
        } }, 'Delete'),
        h('button.btn.primary', { type: 'submit' }, existing ? 'Save changes' : 'Add expense')));
  });
}

// ───────────────────────── payments ─────────────────────────
function openPayment(ctx, existing = null, suggestion = null) {
  const { group, me, money } = ctx;
  const members = group.members;
  const sug = suggestion || suggestedTransfers(ctx).find((t) => me && (t.from === me.id || t.to === me.id)) || suggestedTransfers(ctx)[0];
  const fromId = existing ? Object.keys(existing.paidBy)[0] : sug?.from || me?.id || members[0].id;
  const toId = existing ? Object.keys(existing.split.values)[0] : sug?.to || members.find((m) => m.id !== fromId)?.id;
  modal(existing ? 'Edit payment' : 'Record a payment', (close) => {
    const err = h('p.error');
    const opts = (sel) => members.map((m) => h('option', { value: m.id, selected: m.id === sel }, ctx.nameOf(m.id)));
    const from = h('select', {}, opts(fromId));
    const to = h('select', {}, opts(toId));
    const amount = h('input', { type: 'text', inputMode: 'decimal', required: true, value: existing ? toInput(existing.amount) : sug ? toInput(sug.amount) : '' });
    const date = h('input', { type: 'date', value: existing?.date || defaultDate(group) });
    const note = h('input', { type: 'text', placeholder: 'Note (optional)', value: existing?.description && existing.description !== 'Payment' ? existing.description : '' });
    return h('form.modal-body.stack', { onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      const c = parseAmount(amount.value);
      if (!(c > 0)) return (err.textContent = 'Enter an amount greater than zero.');
      if (from.value === to.value) return (err.textContent = 'Pick two different people.');
      const p = makePayment({ from: from.value, to: to.value, amount: c, date: date.value, note: note.value.trim() });
      try {
        if (existing) await S.api.updateEntry(group.id, existing.id, p);
        else { await S.api.addEntry(group.id, p); rememberDate(group.id, p.date); }
        close(); toast(`Recorded ${money(c)} payment`);
      } catch (ex) { err.textContent = ex.message; }
    } },
      h('div.grid2', {}, field('Who paid', from), field('Who received it', to)),
      h('div.grid2', {}, field(`Amount (${group.currency})`, amount), field('Date', date)),
      note, err,
      h('div.actions', {},
        existing && h('button.btn.danger.ghost', { type: 'button', onclick: async () => { await S.api.deleteEntry(group.id, existing.id); close(); toast('Payment removed'); } }, 'Delete'),
        h('button.btn.primary', { type: 'submit' }, existing ? 'Save' : 'Record payment')));
  });
}
