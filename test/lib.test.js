import { test } from 'node:test';
import assert from 'node:assert/strict';
import { short, ago, hourlyBuckets, readParams, describeRule, Api } from '../lib.js';

test('short / ago', () => {
  assert.equal(short('ABCDEFGHIJKLMNOPQRSTUVWXYZ', 4), 'ABCD…WXYZ');
  assert.equal(short('abc'), 'abc');
  assert.equal(ago(0, 30_000), '30s ago');
  assert.equal(ago(0, 3 * 3600_000), '3h ago');
});
test('hourlyBuckets always yields 24 ordered buckets and keeps counts', () => {
  const now = 100 * 3600000 + 5;
  const b = hourlyBuckets([{ hour: 99 * 3600000, count: 4 }, { hour: 50 * 3600000, count: 9 }], now);
  assert.equal(b.length, 24);
  assert.equal(b.at(-1).hour, 100 * 3600000);
  assert.equal(b.find((x) => x.hour === 99 * 3600000).count, 4);
  assert.ok(b.every((x, i) => i === 0 || x.hour > b[i - 1].hour));
});
test('readParams converts per rule type', () => {
  assert.deepEqual(readParams('burst', { count: '5', window_seconds: '30' }), { count: 5, window_seconds: 30 });
  assert.deepEqual(readParams('event_name', { names: ' a, b ,,c' }), { names: ['a', 'b', 'c'] });
  assert.deepEqual(readParams('admin_action', { names: '' }), {});
  assert.deepEqual(readParams('large_transfer', { min: '123' }), { min: '123' });
});
test('describeRule', () => assert.equal(describeRule({ type: 'burst', params: { count: 3, window_seconds: 9 } }), '3+ events in 9s'));
test('Api sends bearer auth, surfaces server errors, handles 204', async () => {
  const calls = [];
  const f = async (url, o) => { calls.push([url, o]); return url.endsWith('/bad') ? { ok: false, status: 400, json: async () => ({ error: 'nope' }) } : url.endsWith('/gone') ? { ok: true, status: 204 } : { ok: true, status: 200, json: async () => ({ ok: 1 }) }; };
  const api = new Api('http://x/', 'KEY', f);
  assert.deepEqual(await api.get('/v1/a'), { ok: 1 });
  assert.equal(calls[0][1].headers.authorization, 'Bearer KEY');
  await assert.rejects(api.get('/bad'), /nope/);
  assert.equal(await api.del('/gone'), null);
  assert.match(api.streamUrl(), /access_token=KEY/);
});
