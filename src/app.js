import express from 'express';
import { q } from './db.js';
import { createUser, checkLogin, setSession, clearSession, currentUser } from './auth.js';
import { listQuotes, getQuote, updateQuote, isExpired } from './quotes.js';
import { handleMcp } from './mcp.js';
import * as views from './views.js';

const CSS = `*{box-sizing:border-box}body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#f5f6f8;color:#172033}
main{max-width:760px;margin:auto;padding:16px}nav{display:flex;gap:16px;align-items:center;padding:8px 16px;background:#fff}
nav span{margin-left:auto}a{color:#0b6b50}.card{display:block;background:#fff;border:1px solid #dde1e7;border-radius:10px;padding:16px;margin:12px 0}
.cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}label{display:block;margin:8px 0}
input,textarea,select{display:block;width:100%;padding:8px;border:1px solid #c5cad3;border-radius:6px;font:inherit}
button{background:#0b6b50;color:#fff;border:0;border-radius:6px;padding:10px 16px;font:inherit;cursor:pointer;margin:4px 4px 0 0}
button.secondary{background:#e6e9ee;color:#172033}button.link{background:none;color:#0b6b50;padding:0}
fieldset{border:0;padding:0;margin:0}.item{display:grid;grid-template-columns:4fr 1fr 2fr;gap:6px;margin:6px 0}
table{width:100%;border-collapse:collapse;background:#fff}th,td{text-align:left;padding:8px;border-bottom:1px solid #e6e9ee}
.scroll{overflow-x:auto}.total{text-align:right}.pre{white-space:pre-wrap}code{word-break:break-all;background:#eef;padding:4px}
.error{color:#a40000}.badge{font-size:13px;padding:2px 8px;border-radius:10px;background:#e6e9ee}
.badge.accepted{background:#cdeedd}.badge.changes{background:#ffe9b8}.badge.declined,.badge.expired{background:#f8d3d3}`;

// Counted from the browser so that link-preview bots, which don't run scripts, aren't counted.
const VIEW_JS = `fetch('/q/' + document.currentScript.dataset.slug + '/view', { method: 'POST' });`;

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  const baseUrl = (req) => process.env.BASE_URL || `${req.protocol}://${req.get('host')}`;

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });

  // Simple in-memory limit on password and signup attempts (enough for a single server).
  const attempts = new Map();
  setInterval(() => attempts.clear(), 10 * 60 * 1000).unref();
  const limit = (req, res, next) => {
    const count = (attempts.get(req.ip) || 0) + 1;
    attempts.set(req.ip, count);
    if (count > 30) return res.status(429).send('Too many attempts. Try again in a few minutes.');
    next();
  };

  app.all('/mcp/:key', express.json({ limit: '200kb' }), (req, res) => handleMcp(req, res, baseUrl(req)));

  app.use(express.urlencoded({ extended: true, limit: '200kb', parameterLimit: 500 }));
  // Reject form posts that come from another website.
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (req.method === 'POST' && origin && origin !== 'null' && new URL(origin).host !== req.get('host'))
      return res.status(403).send('Cross-site request blocked');
    next();
  });

  app.get('/health', async (req, res) => { await q('SELECT 1'); res.send('ok'); });
  app.get('/style.css', (req, res) => res.type('css').send(CSS));
  app.get('/view.js', (req, res) => res.type('js').send(VIEW_JS));

  app.get('/', async (req, res) =>
    (await currentUser(req)) ? res.redirect('/dashboard') : res.send(views.home()));

  app.post('/signup', limit, async (req, res) => {
    const { email = '', business = '', password = '' } = req.body;
    if (!/^\S+@\S+\.\S+$/.test(email) || !business.trim() || password.length < 8 || password.length > 100)
      return res.status(400).send(views.home('Enter a business name, a valid email and 8+ character password.'));
    const user = await createUser(email.slice(0, 200), business.trim().slice(0, 100), password);
    if (!user) return res.status(409).send(views.home('That email already has an account.'));
    setSession(res, user.id);
    res.redirect('/dashboard');
  });
  app.post('/login', limit, async (req, res) => {
    const user = await checkLogin(String(req.body.email || ''), String(req.body.password || ''));
    if (!user) return res.status(401).send(views.home('Wrong email or password.'));
    setSession(res, user.id);
    res.redirect('/dashboard');
  });
  app.post('/logout', (req, res) => { clearSession(res); res.redirect('/'); });

  const signedIn = async (req, res, next) => {
    req.user = await currentUser(req);
    req.user ? next() : res.redirect('/');
  };
  const notFound = (res) => res.status(404).send(views.page('Not found', '<h1>Not found</h1>'));
  const validId = (id) => /^\d{1,9}$/.test(id);

  app.get('/dashboard', signedIn, async (req, res) =>
    res.send(views.dashboard(req.user, await listQuotes(req.user.id), `${baseUrl(req)}/mcp/${req.user.mcp_key}`)));

  const showEditor = async (req, res, error, status = 200) => {
    const row = validId(req.params.id) && await getQuote(req.user.id, req.params.id);
    if (!row) return notFound(res);
    res.status(status).send(views.editor(req.user, row, `${baseUrl(req)}/q/${row.slug}`, error));
  };
  app.get('/quotes/:id', signedIn, (req, res) => showEditor(req, res));

  app.post('/quotes/:id', signedIn, async (req, res) => {
    if (!validId(req.params.id)) return notFound(res);
    const b = req.body;
    const list = (v) => [v ?? []].flat();
    const [descriptions, quantities, prices] = [b.description, b.quantity, b.unit_price].map(list);
    const items = descriptions.map((description, i) => ({
      description,
      quantity: Number(quantities[i]),
      unit_price: prices[i] === '' ? NaN : Number(prices[i]),
    })).filter((i) => i.description.trim());
    try {
      const { error } = await updateQuote(req.user.id, req.params.id, {
        title: b.title, client_name: b.client_name, intro: b.intro, terms: b.terms,
        currency: b.currency, tax_percent: Number(b.tax_percent || 0), valid_until: b.valid_until, items,
      });
      if (error) return showEditor(req, res, error, 409);
    } catch (e) {
      if (e.name !== 'ZodError') throw e;
      return showEditor(req, res, 'Not saved. Each quote needs a title, a client and items with quantity and price.', 400);
    }
    res.redirect(`/quotes/${req.params.id}`);
  });

  app.post('/quotes/:id/publish', signedIn, async (req, res) => {
    if (!validId(req.params.id)) return notFound(res);
    const rows = await q(
      `UPDATE quotes SET status='sent', sent_at=now(), responded_at=NULL, client_name=NULL, client_message=NULL
       WHERE id=$1 AND user_id=$2 AND status='draft' AND version=$3 RETURNING id`,
      [req.params.id, req.user.id, Number(req.body.version) || 0]);
    if (!rows.length) return showEditor(req, res, 'The quote changed. Review it, then publish.', 409);
    res.redirect(`/quotes/${req.params.id}`);
  });

  const published = async (slug) => (await q(
    `SELECT quotes.*, users.business FROM quotes JOIN users ON users.id = quotes.user_id
     WHERE slug=$1 AND status<>'draft'`, [slug]))[0];

  app.get('/q/:slug', async (req, res) => {
    const row = await published(req.params.slug);
    if (row) return res.send(views.clientPage(row, row.business));
    const [revising] = await q('SELECT 1 FROM quotes WHERE slug=$1 AND sent_at IS NOT NULL', [req.params.slug]);
    if (!revising) return notFound(res);
    res.send(views.page('Quote being updated', '<h1>This quote is being updated</h1><p>Please check back shortly.</p>'));
  });

  app.post('/q/:slug/view', async (req, res) => {
    const viewer = await currentUser(req);
    await q(
      `UPDATE quotes SET views=views+1, first_viewed_at=COALESCE(first_viewed_at, now()), last_viewed_at=now()
       WHERE slug=$1 AND status='sent' AND user_id <> $2`, [req.params.slug, viewer?.id || 0]);
    res.status(204).end();
  });

  app.post('/q/:slug', async (req, res) => {
    const row = await published(req.params.slug);
    if (!row) return notFound(res);
    const name = String(req.body.name || '').trim().slice(0, 120);
    const message = String(req.body.message || '').trim().slice(0, 1000);
    const action = req.body.action;
    let updated = [];
    if (name && ['accepted', 'changes', 'declined'].includes(action) && !isExpired(row)) {
      // The version check means a client can only accept exactly what they were shown.
      updated = await q(
        `UPDATE quotes SET status=$1, client_name=$2, client_message=$3, responded_at=now()
         WHERE id=$4 AND status='sent' AND version=$5 RETURNING id`,
        [action, name, message, row.id, Number(req.body.version) || 0]);
    }
    if (updated.length) return res.redirect(`/q/${row.slug}`);
    const fresh = await published(req.params.slug);
    if (!fresh) return notFound(res);
    res.status(409).send(views.clientPage(fresh, fresh.business,
      'Your response was not recorded. The quote may have changed, so please check it again.'));
  });

  app.use((err, req, res, next) => {
    console.error(err.message);
    res.status(err.status || 500).send('Something went wrong.');
  });
  return app;
}
