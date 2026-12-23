import { totals, isExpired, CURRENCIES } from './quotes.js';

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const money = (n, currency) =>
  new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency }).format(n);
const when = (d) => d ? new Date(d).toLocaleString('en-IN',
  { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST' : 'never';

const LABELS = { draft: 'Draft', sent: 'Published', accepted: 'Accepted', declined: 'Declined',
  changes: 'Changes requested', expired: 'Expired' };
const badge = (row) => {
  const s = isExpired(row) ? 'expired' : row.status;
  return `<span class="badge ${s}">${LABELS[s]}</span>`;
};

export const page = (title, body, user) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)}</title><link rel="stylesheet" href="/style.css"></head>
<body>${user ? `<nav><a href="/dashboard"><b>YesQuote</b></a><span>${esc(user.business)}</span>
<form method="post" action="/logout"><button class="link">Log out</button></form></nav>` : ''}
<main>${body}</main></body></html>`;

export const home = (error = '') => page('YesQuote', `
<h1>Ask Claude for a quote. Send a link. Get a yes.</h1>
<p>Claude writes it, you check it, your client accepts it online, and you see when they open it.</p>
${error ? `<p class="error">${esc(error)}</p>` : ''}
<div class="cols">
<form method="post" action="/signup" class="card"><h2>Create account</h2>
<label>Business name<input name="business" required maxlength="100"></label>
<label>Email<input name="email" type="email" required maxlength="200"></label>
<label>Password (8+ characters)<input name="password" type="password" required minlength="8" maxlength="100"></label>
<button>Start free</button></form>
<form method="post" action="/login" class="card"><h2>Log in</h2>
<label>Email<input name="email" type="email" required></label>
<label>Password<input name="password" type="password" required></label>
<button>Log in</button></form></div>`);

export const dashboard = (user, rows, mcpUrl) => page('Your quotes', `
<details class="card" ${rows.length ? '' : 'open'}><summary>Connect Claude</summary>
<ol><li>In Claude, open the connector settings and choose <b>Add custom connector</b>.</li>
<li>Name it YesQuote and paste this URL:<br><code>${esc(mcpUrl)}</code></li>
<li>In a chat, try: <i>"Create a quote for Priya: logo design 15000 rupees, two revisions, valid for 2 weeks."</i></li></ol>
<p>Keep this URL private. Anyone who has it can read and edit your quotes.</p></details>
<h1>Quotes</h1>
${rows.length ? `<div class="scroll"><table><tr><th>Quote</th><th>Client</th><th>Total</th><th>Status</th><th>Views</th></tr>
${rows.map((r) => `<tr><td><a href="/quotes/${r.id}">${esc(r.data.title)}</a></td><td>${esc(r.data.client_name)}</td>
<td>${money(totals(r.data).total, r.data.currency)}</td><td>${badge(r)}</td><td>${r.views}</td></tr>`).join('')}
</table></div>` : '<p>No quotes yet. Connect Claude and ask it to make one.</p>'}`, user);

const itemRow = (i = {}) => `<div class="item">
<input name="description" placeholder="Description" value="${esc(i.description)}" maxlength="300">
<input name="quantity" type="number" step="any" min="0" placeholder="Qty" value="${esc(i.quantity)}">
<input name="unit_price" type="number" step="any" min="0" placeholder="Price" value="${esc(i.unit_price)}"></div>`;

export const editor = (user, row, clientUrl, error = '') => {
  const d = row.data;
  const locked = row.status === 'accepted';
  return page(d.title, `
<p><a href="/dashboard">&larr; All quotes</a></p>
<h1>${esc(d.title)} ${badge(row)}</h1>
${error ? `<p class="error">${esc(error)}</p>` : ''}
<div class="card">
${row.status === 'draft' ? `<p>Your client can't see this yet. Save any edits below, then publish.</p>
<form method="post" action="/quotes/${row.id}/publish"><input type="hidden" name="version" value="${row.version}">
<button>Publish and get client link</button></form>`
  : `<p>Client link: <a href="${esc(clientUrl)}">${esc(clientUrl)}</a></p>
<p>Opened ${row.views} time(s). Last opened: ${when(row.last_viewed_at)}.</p>`}
${row.responded_at ? `<p><b>${esc(row.client_name)}</b> replied on ${when(row.responded_at)}.
${row.client_message ? `<br>"${esc(row.client_message)}"` : ''}</p>` : ''}
</div>
<form method="post" action="/quotes/${row.id}" class="card"><fieldset ${locked ? 'disabled' : ''}>
<label>Title<input name="title" value="${esc(d.title)}" required maxlength="150"></label>
<label>Client<input name="client_name" value="${esc(d.client_name)}" required maxlength="120"></label>
<label>Introduction<textarea name="intro" rows="3" maxlength="2000">${esc(d.intro)}</textarea></label>
<b>Items</b> <small>(clear a description to remove its row)</small>
${[...d.items, ...(d.items.length < 50 ? [{}] : [])].map(itemRow).join('')}
<label>Currency<select name="currency">${CURRENCIES.map((c) =>
    `<option ${c === d.currency ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
<label>Tax %<input name="tax_percent" type="number" step="any" min="0" max="100" value="${esc(d.tax_percent)}"></label>
<label>Valid until<input name="valid_until" type="date" value="${esc(d.valid_until)}"></label>
<label>Terms<textarea name="terms" rows="4" maxlength="3000">${esc(d.terms)}</textarea></label>
${locked ? '<p>Accepted quotes are locked.</p>' : '<button>Save changes</button>'}
</fieldset></form>`, user);
};

export const clientPage = (row, business, notice = '') => {
  const d = row.data;
  const t = totals(d);
  const open = row.status === 'sent' && !isExpired(row);
  return page(`${d.title} | ${business}`, `
${notice ? `<p class="error">${esc(notice)}</p>` : ''}
<div class="card"><p>${esc(business)} &middot; Quote for ${esc(d.client_name)}</p><h1>${esc(d.title)}</h1>
<p class="pre">${esc(d.intro)}</p>
<div class="scroll"><table><tr><th>Item</th><th>Qty</th><th>Price</th><th>Amount</th></tr>
${d.items.map((i) => `<tr><td>${esc(i.description)}</td><td>${i.quantity}</td><td>${money(i.unit_price, d.currency)}</td>
<td>${money(totals({ items: [i], tax_percent: 0 }).total, d.currency)}</td></tr>`).join('')}</table></div>
<p class="total">Subtotal ${money(t.subtotal, d.currency)}<br>Tax (${d.tax_percent}%) ${money(t.tax, d.currency)}
<br><b>Total ${money(t.total, d.currency)}</b></p>
<p class="pre">${esc(d.terms)}</p>${d.valid_until ? `<p>Valid until ${esc(d.valid_until)}</p>` : ''}</div>
${open ? `<form method="post" action="/q/${row.slug}" class="card">
<input type="hidden" name="version" value="${row.version}">
<label>Your name<input name="name" required maxlength="120"></label>
<label>Message (optional)<textarea name="message" rows="3" maxlength="1000"></textarea></label>
<button name="action" value="accepted">Accept quote</button>
<button name="action" value="changes" class="secondary">Ask for changes</button>
<button name="action" value="declined" class="secondary">Decline</button></form>
<script src="/view.js" data-slug="${row.slug}"></script>`
  : `<p class="card">${badge(row)} ${row.client_name ? `Response recorded from ${esc(row.client_name)}.` : ''}</p>`}
<p><small>Made with <a href="/">YesQuote</a></small></p>`);
};
