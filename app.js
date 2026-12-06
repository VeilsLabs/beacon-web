import { h, short, ago, hourlyBuckets, RULE_FIELDS, readParams, describeRule, Api } from './lib.js';

const $ = (s) => document.querySelector(s);
const main = $('#main'), dlg = $('#dlg');
const store = {
  get base() { return localStorage.getItem('beacon.base') ?? location.origin; },
  get key() { return sessionStorage.getItem('beacon.key') ?? ''; },
  save(base, key) { localStorage.setItem('beacon.base', base); sessionStorage.setItem('beacon.key', key); },
};
let api = null, es = null, meta = null;

const toast = (msg, crit = false) => { const t = h('div', { class: `toast${crit ? ' crit' : ''}` }, msg); $('#toasts').append(t); setTimeout(() => t.remove(), 6000); };
const fail = (e) => toast(e.message, true);

// ---- connection --------------------------------------------------------------
function connectDialog() {
  const base = h('input', { value: store.base, id: 'f-base', autocomplete: 'off' });
  const key = h('input', { type: 'password', id: 'f-key', value: store.key, autocomplete: 'off' });
  dlg.replaceChildren(h('form', { method: 'dialog', onsubmit: (e) => { e.preventDefault(); store.save(base.value, key.value); dlg.close(); boot(); } },
    h('h2', {}, 'Connect to beacon-core'),
    h('label', { for: 'f-base' }, 'Core URL'), base,
    h('label', { for: 'f-key' }, 'API key (kept in this tab only)'), key,
    h('p', { class: 'muted' }, 'The key is the BEACON_API_KEY you started core with.'),
    h('div', { class: 'row' }, h('div', { class: 'grow' }), h('button', { class: 'ghost', type: 'button', onclick: () => dlg.close() }, 'Cancel'), h('button', {}, 'Connect'))));
  dlg.showModal();
}
$('#settings').addEventListener('click', connectDialog);

function live() {
  es?.close();
  es = new EventSource(api.streamUrl());
  const pill = $('#live');
  es.onopen = () => { pill.textContent = 'live'; pill.className = 'pill ok'; };
  es.onerror = () => { pill.textContent = 'reconnecting…'; pill.className = 'pill'; };
  es.addEventListener('alert', (e) => {
    const a = JSON.parse(e.data);
    toast(`${a.watch_name}: ${a.message}`, a.severity === 'critical');
    window.dispatchEvent(new CustomEvent('beacon:alert', { detail: a }));
  });
}

// ---- views -----------------------------------------------------------------------
const sevCls = (s) => `sev-${s}`;
const stat = (label, value, cls = '') => h('div', { class: 'card' }, h('div', { class: `stat ${cls}` }, value), h('div', { class: 'label' }, label));

async function dashboard() {
  const [s, alerts] = await Promise.all([api.get('/v1/stats'), api.get('/v1/alerts?limit=15')]);
  const d = s.deliveries ?? {};
  const buckets = hourlyBuckets(s.alerts_by_hour), max = Math.max(1, ...buckets.map((b) => b.count));
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 240 60'); svg.setAttribute('class', 'chart'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Alerts per hour, last 24 hours. Peak ${max}.`);
  buckets.forEach((b, i) => {
    const r = document.createElementNS('http://www.w3.org/2000/svg', 'rect'), hh = Math.max(1, (b.count / max) * 56);
    Object.entries({ x: i * 10 + 1, y: 58 - hh, width: 8, height: hh, rx: 1 }).forEach(([k, v]) => r.setAttribute(k, v));
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'title'); t.textContent = `${new Date(b.hour).getHours()}:00 — ${b.count}`; r.append(t); svg.append(r);
  });
  const feed = h('ul', { class: 'feed', id: 'feed' });
  const addItem = (a, top = false) => {
    const li = h('li', {}, h('strong', { class: sevCls(a.severity) }, a.severity.toUpperCase()), ' ', a.message, h('div', { class: 'muted' }, `${ago(a.created_at)} · ${short(a.event?.txHash ?? '', 8)}`));
    top ? feed.prepend(li) : feed.append(li);
  };
  alerts.forEach((a) => addItem(a));
  if (!alerts.length) feed.append(h('li', { class: 'empty' }, 'No alerts yet. Create a watch and they will appear here live.'));
  const onAlert = (e) => { feed.querySelector('.empty')?.remove(); addItem(e.detail, true); };
  window.addEventListener('beacon:alert', onAlert, { once: false });
  main.dataset.cleanup = 'alert'; main._off = () => window.removeEventListener('beacon:alert', onAlert);
  main.replaceChildren(h('h1', {}, 'Dashboard'),
    h('div', { class: 'grid' }, stat('Watches', s.watches), stat('Alerts (24h)', s.alerts_24h), stat('Critical (24h)', s.critical_24h, s.critical_24h ? 'sev-critical' : ''),
      stat('Delivered', d.ok ?? 0, 'st-ok'), stat('Retrying', d.pending ?? 0, 'st-pending'), stat('Failed', d.dead ?? 0, d.dead ? 'st-dead' : '')),
    h('div', { class: 'card' }, h('h2', {}, 'Alerts per hour'), svg),
    h('div', { class: 'card' }, h('h2', {}, 'Live feed'), feed));
}

async function watches() {
  const list = await api.get('/v1/watches');
  main.replaceChildren(h('div', { class: 'row' }, h('h1', { class: 'grow' }, 'Watches'), h('a', { href: '#/watches/new' }, h('button', {}, 'New watch'))),
    list.length ? h('div', {}, list.map((w) => h('a', { href: `#/watches/${w.id}`, class: 'card', style: null },
      h('div', { class: 'row' }, h('strong', { class: 'grow' }, w.name), h('span', { class: 'pill' }, w.network), !w.enabled && h('span', { class: 'pill' }, 'paused')),
      h('div', { class: 'mono muted' }, short(w.contract_id, 10)),
      h('div', { class: 'muted' }, `${w.rules.length} rules · ${w.channels.length} channels`, w.last_error ? ` · ⚠ ${w.last_error}` : '')))) :
      h('div', { class: 'empty' }, 'No watches yet.'));
}

function ruleEditor(rules) {
  const box = h('div', {});
  const add = () => {
    const type = h('select', {}, Object.entries(meta.rule_types).map(([k, v]) => h('option', { value: k }, v)));
    const sev = h('select', {}, ['info', 'warning', 'critical'].map((s) => h('option', { value: s }, s)));
    const cd = h('input', { type: 'number', min: 0, placeholder: 'cooldown s', value: 0 });
    const fields = h('div', {}); const inputs = {};
    const draw = () => { fields.replaceChildren(); for (const f of RULE_FIELDS[type.value]) { const i = h('input', { value: f.value }); inputs[f.key] = i; fields.append(h('label', {}, f.label), i); } };
    type.addEventListener('change', draw); draw();
    const row = h('div', { class: 'card' }, h('div', { class: 'row' }, type, sev, cd, h('button', { type: 'button', class: 'ghost', onclick: () => { row.remove(); rules.splice(rules.indexOf(entry), 1); } }, 'Remove')), fields);
    const entry = { get: () => ({ type: type.value, severity: sev.value, cooldown_seconds: Number(cd.value) || 0, params: readParams(type.value, Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value]))) }) };
    rules.push(entry); box.append(row);
  };
  add();
  return { el: h('div', {}, box, h('button', { type: 'button', class: 'ghost', onclick: add }, '+ Add rule')) };
}

async function newWatch() {
  const rules = [], f = { name: h('input', { required: true, maxlength: 80 }), cid: h('input', { required: true, placeholder: 'C…' }), net: h('select', {}, meta.networks.map((n) => h('option', {}, n))), rpc: h('input', { placeholder: 'https://… (required for mainnet)' }), hook: h('input', { placeholder: 'https://…' }), kind: h('select', {}, meta.channel_kinds.map((k) => h('option', {}, k))), secret: h('input', { placeholder: 'min 16 chars, signs webhook payloads', autocomplete: 'off' }) };
  const ed = ruleEditor(rules);
  main.replaceChildren(h('h1', {}, 'New watch'), h('form', { onsubmit: async (e) => {
    e.preventDefault();
    try {
      const body = { name: f.name.value, contract_id: f.cid.value.trim(), network: f.net.value, rules: rules.map((r) => r.get()), channels: f.hook.value ? [{ kind: f.kind.value, target: f.hook.value, secret: f.secret.value || undefined }] : [] };
      if (f.rpc.value) body.rpc_url = f.rpc.value;
      const w = await api.post('/v1/watches', body); location.hash = `#/watches/${w.id}`;
    } catch (err) { fail(err); }
  } },
    h('div', { class: 'card' }, h('label', {}, 'Name'), f.name, h('label', {}, 'Contract address'), f.cid, h('div', { class: 'row' }, h('div', { class: 'grow' }, h('label', {}, 'Network'), f.net), h('div', { class: 'grow' }, h('label', {}, 'RPC URL (optional)'), f.rpc))),
    h('h2', {}, 'Rules'), ed.el,
    h('h2', {}, 'Where to send alerts'), h('div', { class: 'card' }, h('div', { class: 'row' }, f.kind, h('div', { class: 'grow' }, f.hook)), h('label', {}, 'Signing secret (webhook only)'), f.secret),
    h('button', {}, 'Create watch')));
}

async function watchDetail(id) {
  const [w, alerts, c] = await Promise.all([api.get(`/v1/watches/${id}`), api.get(`/v1/alerts?watch_id=${id}&limit=20`), api.get(`/v1/watches/${id}/commitment`)]);
  const onchain = h('input', { placeholder: '64-char hex read from the WatchRegistry contract' }), verdict = h('div', { role: 'status' });
  const act = (fn) => async () => { try { await fn(); route(); } catch (e) { fail(e); } };
  main.replaceChildren(
    h('div', { class: 'row' }, h('h1', { class: 'grow' }, w.name), h('span', { class: 'pill' }, w.network),
      h('button', { class: 'ghost', onclick: act(() => api.patch(`/v1/watches/${id}`, { enabled: !w.enabled })) }, w.enabled ? 'Pause' : 'Resume'),
      h('button', { class: 'ghost', onclick: act(async () => { await api.post(`/v1/watches/${id}/test`); toast('Test alert queued'); }) }, 'Send test'),
      h('button', { class: 'danger', onclick: async () => { if (confirm(`Delete "${w.name}" and its history?`)) { try { await api.del(`/v1/watches/${id}`); location.hash = '#/watches'; } catch (e) { fail(e); } } } }, 'Delete')),
    h('div', { class: 'mono muted' }, w.contract_id), w.last_error && h('p', { class: 'sev-warning' }, `⚠ ${w.last_error}`),
    h('div', { class: 'card' }, h('h2', {}, 'Rules'), w.rules.map((r) => h('div', { class: 'rule' }, h('span', { class: `pill ${sevCls(r.severity)}` }, r.severity), h('span', { class: 'grow' }, describeRule(r)), r.cooldown_seconds ? h('span', { class: 'muted' }, `cooldown ${r.cooldown_seconds}s`) : null, h('button', { class: 'ghost', onclick: act(() => api.del(`/v1/watches/${id}/rules/${r.id}`)) }, 'Delete')))),
    h('div', { class: 'card' }, h('h2', {}, 'Channels'), w.channels.length ? w.channels.map((ch) => h('div', { class: 'rule' }, h('span', { class: 'pill' }, ch.kind), h('span', { class: 'grow mono' }, short(ch.target, 24)), ch.has_secret ? h('span', { class: 'muted' }, 'signed') : null, h('button', { class: 'ghost', onclick: act(() => api.del(`/v1/watches/${id}/channels/${ch.id}`)) }, 'Delete'))) : h('div', { class: 'muted' }, 'No channels — alerts are stored but not sent.')),
    h('div', { class: 'card' }, h('h2', {}, 'On-chain commitment'),
      h('p', { class: 'muted' }, 'SHA-256 of this watch’s active rules. Anchor it in the WatchRegistry contract so anyone can prove your monitoring config has not been silently changed.'),
      h('div', { class: 'mono' }, c.commitment),
      h('label', {}, 'Verify against on-chain value'), h('div', { class: 'row' }, h('div', { class: 'grow' }, onchain), h('button', { onclick: async () => { try { const r = await api.post(`/v1/watches/${id}/verify`, { onchain: onchain.value.trim() }); verdict.textContent = r.match ? '✔ Matches the on-chain commitment' : '✖ Drift: the rules differ from what is anchored on-chain'; verdict.className = r.match ? 'st-ok' : 'st-dead'; } catch (e) { fail(e); } } }, 'Verify')), verdict),
    h('div', { class: 'card' }, h('h2', {}, 'Recent alerts'), alerts.length ? h('ul', { class: 'feed' }, alerts.map((a) => h('li', {}, h('strong', { class: sevCls(a.severity) }, a.severity.toUpperCase()), ' ', a.message, h('div', { class: 'muted' }, `${ago(a.created_at)}${a.suppressed_count ? ` · ${a.suppressed_count} suppressed before this` : ''}`)))) : h('div', { class: 'muted' }, 'Nothing yet.')));
}

async function deliveries() {
  const rows = await api.get('/v1/deliveries?limit=100');
  main.replaceChildren(h('h1', {}, 'Deliveries'), rows.length ? h('div', { class: 'card' }, h('table', {},
    h('thead', {}, h('tr', {}, ['Status', 'Alert', 'Channel', 'Attempts', 'Last error', ''].map((x) => h('th', {}, x)))),
    h('tbody', {}, rows.map((d) => h('tr', {}, h('td', { class: `st-${d.status}` }, d.status), h('td', {}, d.message), h('td', {}, d.kind), h('td', {}, d.attempts), h('td', { class: 'muted' }, d.last_error ?? ''),
      h('td', {}, d.status === 'dead' ? h('button', { class: 'ghost', onclick: async () => { try { await api.post(`/v1/deliveries/${d.id}/retry`); route(); } catch (e) { fail(e); } } }, 'Retry') : null)))))) : h('div', { class: 'empty' }, 'No deliveries yet.'));
}

// ---- router -------------------------------------------------------------------------
async function route() {
  main._off?.(); main._off = null;
  if (!api) return connectPrompt();
  const [, a, b] = location.hash.slice(1).split('/');
  const sec = a || 'dashboard';
  $('#nav').replaceChildren(...[['dashboard', 'Dashboard'], ['watches', 'Watches'], ['deliveries', 'Deliveries']].map(([k, l]) => h('a', { href: `#/${k}`, 'aria-current': sec === k ? 'page' : null }, l)));
  try {
    if (sec === 'watches' && b === 'new') await newWatch();
    else if (sec === 'watches' && b) await watchDetail(b);
    else if (sec === 'watches') await watches();
    else if (sec === 'deliveries') await deliveries();
    else await dashboard();
  } catch (e) {
    if (e.status === 401) { main.replaceChildren(h('div', { class: 'empty' }, 'The API key was rejected. ', h('button', { onclick: connectDialog }, 'Update connection'))); return; }
    main.replaceChildren(h('div', { class: 'empty' }, `Could not reach beacon-core at ${store.base}: ${e.message}`, h('p', {}, h('button', { onclick: connectDialog }, 'Connection settings'))));
  }
}
function connectPrompt() { main.replaceChildren(h('div', { class: 'empty' }, h('p', {}, 'Connect to your beacon-core instance to get started.'), h('button', { onclick: connectDialog }, 'Connect'))); }

async function boot() {
  if (!store.key) { api = null; return connectPrompt(); }
  api = new Api(store.base, store.key);
  try { meta = await api.get('/v1/meta'); } catch (e) { api = null; main.replaceChildren(h('div', { class: 'empty' }, `Cannot connect: ${e.message}`, h('p', {}, h('button', { onclick: connectDialog }, 'Connection settings')))); return; }
  live(); route();
}
window.addEventListener('hashchange', route);
boot();
