import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

process.env.SESSION_SECRET ??= 'test-secret';
const { migrate, pool, q } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');

test('Claude creates a quote, owner edits and publishes, client accepts', async (t) => {
  await migrate();
  const server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { server.close(); await pool.end(); });

  const form = (path, data, cookie = '', headers = {}) => fetch(base + path, {
    method: 'POST', redirect: 'manual', headers: { cookie, ...headers }, body: new URLSearchParams(data),
  });
  const signup = async (email) => (await form('/signup',
    { email, business: 'Studio', password: 'password123' })).headers.get('set-cookie').split(';')[0];
  const get = async (path, cookie = '') => (await fetch(base + path, { headers: { cookie } })).text();
  const connect = async (cookie) => {
    const url = /(http:[^<]+\/mcp\/[\w-]+)/.exec(await get('/dashboard', cookie))[1];
    const client = new Client({ name: 'test', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(new URL(url)));
    return client;
  };

  const stamp = Date.now();
  const cookie = await signup(`a${stamp}@example.com`);
  const claude = await connect(cookie);
  assert.deepEqual((await claude.listTools()).tools.map((x) => x.name),
    ['create_quote', 'list_quotes', 'get_quote', 'update_quote']);

  const call = async (client, name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    return { ...result, data: result.isError ? null : JSON.parse(result.content[0].text) };
  };
  const made = (await call(claude, 'create_quote', {
    title: '<script>x</script> Logo', client_name: 'Priya', currency: 'INR', tax_percent: 18,
    items: [{ description: 'Logo', quantity: 2, unit_price: 100.5 }],
  })).data;
  assert.equal(made.total, 237.18);
  assert.equal(made.client_url, null);

  const [{ slug }] = await q('SELECT slug FROM quotes WHERE id=$1', [made.id]);
  assert.equal((await fetch(`${base}/q/${slug}`)).status, 404, 'draft is private');

  // A partial update must not reset the other fields to their defaults.
  await call(claude, 'update_quote', { id: made.id, terms: 'Half up front' });
  const full = (await call(claude, 'get_quote', { id: made.id })).data;
  assert.equal(full.tax_percent, 18);
  assert.equal(full.terms, 'Half up front');

  const edit = { title: 'Logo design', client_name: 'Priya', intro: 'Hi', terms: '', currency: 'INR',
    tax_percent: '0', valid_until: '', description: 'Logo', quantity: '1', unit_price: '5000' };
  assert.equal((await form(`/quotes/${made.id}`, edit, cookie)).status, 302);
  assert.equal((await form(`/quotes/${made.id}`, { ...edit, unit_price: '' }, cookie)).status, 400);
  assert.equal((await form(`/quotes/${made.id}`, edit, cookie, { origin: 'http://evil.example' })).status, 403);

  // Another account sees nothing of this one.
  const otherCookie = await signup(`b${stamp}@example.com`);
  const other = await connect(otherCookie);
  assert.equal((await call(other, 'get_quote', { id: made.id })).isError, true);
  assert.equal((await call(other, 'update_quote', { id: made.id, title: 'x' })).isError, true);
  assert.equal((await fetch(`${base}/quotes/${made.id}`, { headers: { cookie: otherCookie } })).status, 404);

  const version = async () => (await q('SELECT version FROM quotes WHERE id=$1', [made.id]))[0].version;
  await form(`/quotes/${made.id}/publish`, { version: await version() }, cookie);
  const seen = await version();
  assert.match(await get(`/q/${slug}`), /₹5,000\.00/);
  await form(`/q/${slug}/view`, {}, cookie);
  await form(`/q/${slug}/view`, {});
  assert.equal((await call(claude, 'get_quote', { id: made.id })).data.views, 1, 'owner views not counted');

  // Price changes while the client has the page open: the old acceptance is refused.
  await call(claude, 'update_quote', { id: made.id, items: [{ description: 'Logo', quantity: 1, unit_price: 9000 }] });
  assert.equal((await form(`/q/${slug}`, { name: 'Priya', action: 'accepted', version: seen })).status, 409);
  assert.equal((await form(`/q/${slug}`, { name: 'Priya', action: 'accepted', version: await version() })).status, 302);
  assert.equal((await call(claude, 'list_quotes')).data[0].status, 'accepted');
  assert.equal((await call(claude, 'update_quote', { id: made.id, title: 'x' })).isError, true);

  // Expired quotes can't be accepted.
  const old = (await call(claude, 'create_quote', { title: 'Old', client_name: 'Sam', valid_until: '2020-01-01',
    items: [{ description: 'x', quantity: 1, unit_price: 1 }] })).data;
  const [row] = await q('SELECT slug, version FROM quotes WHERE id=$1', [old.id]);
  await form(`/quotes/${old.id}/publish`, { version: row.version }, cookie);
  assert.equal((await form(`/q/${row.slug}`, { name: 'Sam', action: 'accepted', version: row.version })).status, 409);

  await claude.close();
  await other.close();
});
