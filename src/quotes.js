import { z } from 'zod';
import { q } from './db.js';
import { randomId } from './auth.js';

export const CURRENCIES = ['INR', 'USD', 'AUD', 'GBP', 'EUR'];

const text = (max) => z.string().trim().max(max);

// One definition of a valid quote, shared by the MCP actions and the web editor.
export const quoteFields = {
  title: text(150).min(1).describe('Short title, e.g. "Kitchen repaint"'),
  client_name: text(120).min(1).describe('Who the quote is for'),
  intro: text(2000).default('').describe('Friendly opening paragraph to the client'),
  items: z.array(z.object({
    description: text(300).min(1),
    quantity: z.number().positive().max(1_000_000),
    unit_price: z.number().min(0).max(1_000_000_000),
  })).min(1).max(50).describe('Line items. Only use prices the user gave; never invent them'),
  currency: z.enum(CURRENCIES).default('INR'),
  tax_percent: z.number().min(0).max(100).default(0),
  terms: text(3000).default('').describe('Timeline, payment terms, what is excluded'),
  valid_until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d), 'not a real date')
    .or(z.literal('')).default('').describe('YYYY-MM-DD, or empty for no expiry'),
};
export const QuoteSchema = z.object(quoteFields);

const cents = (n) => Math.round(n * 100);
export function totals({ items, tax_percent }) {
  const subtotal = items.reduce((sum, i) => sum + Math.round(cents(i.unit_price) * i.quantity), 0);
  const tax = Math.round(subtotal * tax_percent / 100);
  return { subtotal: subtotal / 100, tax: tax / 100, total: (subtotal + tax) / 100 };
}

// A quote stays valid until the end of its date (UTC).
export const isExpired = (row) =>
  row.status === 'sent' && row.data.valid_until !== '' &&
  row.data.valid_until < new Date().toISOString().slice(0, 10);

export async function createQuote(userId, input) {
  const [row] = await q(
    'INSERT INTO quotes (user_id, slug, data) VALUES ($1,$2,$3) RETURNING *',
    [userId, randomId(12), QuoteSchema.parse(input)]);
  return row;
}
export const listQuotes = (userId) =>
  q('SELECT * FROM quotes WHERE user_id=$1 ORDER BY id DESC LIMIT 100', [userId]);

export async function getQuote(userId, id) {
  const [row] = await q('SELECT * FROM quotes WHERE id=$1 AND user_id=$2', [id, userId]);
  return row || null;
}

// An accepted quote is a record of what the client agreed to, so it can't change.
// Editing a declined or "changes requested" quote returns it to draft.
export async function updateQuote(userId, id, changes) {
  const row = await getQuote(userId, id);
  if (!row) return { error: 'Quote not found.' };
  if (row.status === 'accepted') return { error: 'This quote was accepted and is locked.' };
  const data = QuoteSchema.parse({ ...row.data, ...changes });
  const [updated] = await q(
    `UPDATE quotes SET data=$1, version=version+1,
       status = CASE WHEN status='sent' THEN 'sent' ELSE 'draft' END
     WHERE id=$2 AND status<>'accepted' RETURNING *`,
    [data, row.id]);
  return updated ? { row: updated } : { error: 'This quote was accepted and is locked.' };
}
