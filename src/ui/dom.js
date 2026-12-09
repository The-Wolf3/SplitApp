// Tiny DOM helper. Text is always set via textContent, so user data is never parsed as HTML.
export function h(tag, props = {}, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className += ' ' + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k in el && k !== 'list' && k !== 'form') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function toast(msg, ms = 2600) {
  const t = h('div.toast', { role: 'status' }, msg);
  document.body.append(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, ms);
}

/** Open a modal dialog. `build(close)` returns the content node. */
export function modal(title, build) {
  const dlg = h('dialog.modal');
  const close = () => { dlg.close(); dlg.remove(); };
  dlg.append(
    h('header.modal-head', {}, h('h2', {}, title), h('button.icon-btn', { type: 'button', 'aria-label': 'Close', onclick: close }, '✕')),
    build(close),
  );
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  document.body.append(dlg);
  dlg.showModal();
  return close;
}

export function confirmDialog(message, okLabel = 'Delete') {
  return new Promise((resolve) => {
    let done = false;
    const closeFn = modal('Are you sure?', (close) => h('div.modal-body', {},
      h('p', {}, message),
      h('div.actions', {},
        h('button.btn.ghost', { type: 'button', onclick: () => { done = true; close(); resolve(false); } }, 'Cancel'),
        h('button.btn.danger', { type: 'button', onclick: () => { done = true; close(); resolve(true); } }, okLabel)),
    ));
    void closeFn; void done;
  });
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}
