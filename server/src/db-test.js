import 'dotenv/config';
import { Client } from 'pg';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL fehlt in server/.env');
  process.exit(1);
}

const client = new Client({ connectionString: url, connectionTimeoutMillis: 5000 });
try {
  await client.connect();
  const r = await client.query('select version(), current_database() as db, current_user as usr');
  console.log('Verbunden:', r.rows[0].db, 'als', r.rows[0].usr);
  console.log(r.rows[0].version.split(',')[0]);
} catch (e) {
  console.error('Verbindung fehlgeschlagen:', e.message);
  if (e.code) console.error('Code:', e.code);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
