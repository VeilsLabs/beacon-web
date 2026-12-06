// Pure helpers (no DOM at import time) so they can be unit-tested in Node.

/** Build DOM safely: children are always text nodes, never HTML. Chain data is untrusted. */
export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}

export const short = (s, n = 6) => (s && s.length > 2 * n + 1 ? `${s.slice(0, n)}…${s.slice(-n)}` : s ?? '');

export function ago(ms, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** Fill gaps so the 24h chart always has 24 bars. */
export function hourlyBuckets(rows, now = Date.now()) {
  const end = Math.floor(now / 3600000) * 3600000;
  const map = new Map(rows.map((r) => [r.hour, r.count]));
  return Array.from({ length: 24 }, (_, i) => { const hour = end - (23 - i) * 3600000; return { hour, count: map.get(hour) ?? 0 }; });
}

/** Default params for each rule type shown in the builder. */
export const RULE_FIELDS = {
  any_event: [],
  event_name: [{ key: 'names', label: 'Event names (comma separated)', type: 'list', value: 'swap' }],
  admin_action: [{ key: 'names', label: 'Function names (blank = built-in privileged list)', type: 'list', value: '', optional: true }],
  large_transfer: [{ key: 'min', label: 'Minimum amount (raw units, e.g. 10000000000 = 1,000 XLM)', type: 'text', value: '10000000000' }],
  new_counterparty: [],
  burst: [{ key: 'count', label: 'Events', type: 'int', value: '10' }, { key: 'window_seconds', label: 'Within (seconds)', type: 'int', value: '60' }],
};

export function readParams(type, values) {
  const out = {};
  for (const f of RULE_FIELDS[type]) {
    const raw = (values[f.key] ?? '').trim();
    if (!raw && f.optional) continue;
    out[f.key] = f.type === 'list' ? raw.split(',').map((x) => x.trim()).filter(Boolean) : f.type === 'int' ? Number(raw) : raw;
  }
  return out;
}

export function describeRule(r) {
  const p = r.params ?? {};
  switch (r.type) {
    case 'event_name': return `event is ${p.names?.join(' / ')}`;
    case 'admin_action': return p.names ? `privileged call: ${p.names.join(' / ')}` : 'privileged call (default list)';
    case 'large_transfer': return `transfer ≥ ${p.min}`;
    case 'new_counterparty': return 'first-time address';
    case 'burst': return `${p.count}+ events in ${p.window_seconds}s`;
    default: return 'any event';
  }
}

export class Api {
  constructor(base, key, fetchImpl = (...a) => fetch(...a)) { this.base = base.replace(/\/$/, ''); this.key = key; this.fetch = fetchImpl; }
  async req(method, path, body) {
    const res = await this.fetch(`${this.base}${path}`, {
      method, headers: { authorization: `Bearer ${this.key}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.error ?? `HTTP ${res.status}`), { status: res.status });
    return data;
  }
  get(p) { return this.req('GET', p); } post(p, b = {}) { return this.req('POST', p, b); }
  patch(p, b) { return this.req('PATCH', p, b); } del(p) { return this.req('DELETE', p); }
  streamUrl() { return `${this.base}/v1/stream?access_token=${encodeURIComponent(this.key)}`; }
}
