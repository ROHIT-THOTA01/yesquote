import { migrate } from './db.js';
import { createUser } from './auth.js';
import { createApp } from './app.js';

const { DATABASE_URL, SESSION_SECRET, DEMO_EMAIL, DEMO_PASSWORD, PORT = 3000 } = process.env;
if (!DATABASE_URL || !SESSION_SECRET) {
  console.error('Set DATABASE_URL and SESSION_SECRET.');
  process.exit(1);
}
await migrate();
if (DEMO_EMAIL && DEMO_PASSWORD) await createUser(DEMO_EMAIL, 'Demo Studio', DEMO_PASSWORD);
createApp().listen(PORT, () => console.log(`YesQuote running on port ${PORT}`));
