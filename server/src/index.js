import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDb } from './db.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import projectRoutes from './routes/projects.js';
import timeRoutes from './routes/time.js';
import planningRoutes from './routes/planning.js';
import absenceRoutes from './routes/absences.js';
import materialRoutes from './routes/materials.js';
import stockItemRoutes from './routes/stockItems.js';
import addressRoutes from './routes/addresses.js';
import deviceRoutes from './routes/devices.js';
import projectDeviceRoutes from './routes/projectDevices.js';
import lvRoutes from './routes/lv.js';
import deliveryNoteRoutes from './routes/deliveryNotes.js';
import battleLogRoutes from './routes/bautagebuch.js';
import projectFileRoutes from './routes/projectFiles.js';
import kalkulationRoutes from './routes/kalkulation.js';
import jahresplanungRoutes from './routes/jahresplanung.js';
import dashboardRoutes from './routes/dashboard.js';
import lexwareRoutes from './routes/lexware.js';
import aufmassRoutes from './routes/aufmass.js';
import nachtragRoutes from './routes/nachtraege.js';

if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  console.error('JWT_SECRET muss im Produktionsbetrieb gesetzt sein.');
  process.exit(1);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '25mb' }));
app.use(cookieParser());

app.get('/api/health', (req, res) => res.json({ ok: true, service: 'galamanager-api' }));
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/time-entries', timeRoutes);
app.use('/api/planning', planningRoutes);
app.use('/api/absences', absenceRoutes);
app.use('/api/materials', materialRoutes);
app.use('/api/stock-items', stockItemRoutes);
app.use('/api/addresses', addressRoutes);
app.use('/api/devices', deviceRoutes);
app.use('/api/project-devices', projectDeviceRoutes);
app.use('/api/lv', lvRoutes);
app.use('/api/delivery-notes', deliveryNoteRoutes);
app.use('/api/bautagebuch', battleLogRoutes);
app.use('/api/project-files', projectFileRoutes);
app.use('/api/kalkulation/jahresplanungen', jahresplanungRoutes);
app.use('/api/kalkulation', kalkulationRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/lexware', lexwareRoutes);
app.use('/api/aufmass', aufmassRoutes);
app.use('/api/nachtraege', nachtragRoutes);

app.use('/api', (req, res) => res.status(404).json({ error: 'API-Endpunkt nicht gefunden.' }));

// Im Produktionsbetrieb (nach `npm run build`) das gebaute Frontend ausliefern
const distDir = path.resolve(__dirname, '../../dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api')) {
      return res.sendFile(path.join(distDir, 'index.html'));
    }
    next();
  });
}

// Zentrale Fehlerbehandlung
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Ungültiger JSON-Body.' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Die Datei ist zu groß (max. 15 MB).' });
  }
  if (err.status && err.status < 600) {
    return res.status(err.status).json({ error: err.message });
  }
  if (err.code === '23505') {
    return res.status(409).json({ error: 'Ein Eintrag mit diesen Daten existiert bereits.' });
  }
  if (err.code === '23503') {
    return res.status(400).json({ error: 'Verknüpfter Datensatz existiert nicht mehr.' });
  }
  if (err.code === 'ECONNREFUSED' || err.code === 'ETIMEDOUT' || err.code === 'ENOTFOUND') {
    console.error('Datenbank nicht erreichbar:', err.message);
    return res.status(503).json({ error: 'Datenbank ist aktuell nicht erreichbar.' });
  }
  console.error('Unerwarteter Fehler:', err);
  return res.status(500).json({ error: 'Interner Serverfehler.' });
});

const PORT = Number(process.env.PORT) || 4000;

initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Galamanager-API läuft auf http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Datenbank-Initialisierung fehlgeschlagen:', err.message);
    process.exit(1);
  });
