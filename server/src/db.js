import 'dotenv/config';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import { defaultAnsatz, KALK_CATEGORY_KEYS } from './kalkulationCalc.js';
import { ensureCommissionedNachtragLv } from './nachtragLv.js';

// --- Typ-Parser: numeric/int8 als Number, date als 'YYYY-MM-DD'-String ---
pg.types.setTypeParser(1700, (v) => parseFloat(v));
pg.types.setTypeParser(20, (v) => parseInt(v, 10));
pg.types.setTypeParser(1082, (v) => v);

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  connectionTimeoutMillis: 8000,
});

pool.on('error', (err) => console.error('Postgres-Pool-Fehler:', err.message));

export function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDays(d, n) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() + n);
  return x;
}

export function startOfWeek(d = new Date()) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const offset = (x.getDay() + 6) % 7; // Montag = 0
  x.setDate(x.getDate() - offset);
  return x;
}

export function currentWeekRange() {
  const monday = startOfWeek();
  return { from: isoDate(monday), to: isoDate(addDays(monday, 6)) };
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'mitarbeiter' CHECK (role IN ('admin','bauleiter','mitarbeiter')),
  weekly_hours NUMERIC(5,2) NOT NULL DEFAULT 40,
  vacation_days NUMERIC(5,1) NOT NULL DEFAULT 30,
  entry_date DATE,
  exit_date DATE,
  phone TEXT,
  color TEXT NOT NULL DEFAULT '#2f855a',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  pay_type TEXT CHECK (pay_type IN ('lohn','gehalt')),
  pay_amount NUMERIC(12,2) CHECK (pay_amount IS NULL OR pay_amount >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Nachrüstung für bestehende Datenbanken (Spalten kamen später hinzu)
ALTER TABLE users ADD COLUMN IF NOT EXISTS vacation_days NUMERIC(5,1) NOT NULL DEFAULT 30;
ALTER TABLE users ADD COLUMN IF NOT EXISTS entry_date DATE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS exit_date DATE;
-- Nachrüstung: Lohn (Stundenlohn) oder Gehalt (Monatsgehalt), nur für Administratoren sichtbar
ALTER TABLE users ADD COLUMN IF NOT EXISTS pay_type TEXT CHECK (pay_type IN ('lohn','gehalt'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS pay_amount NUMERIC(12,2) CHECK (pay_amount IS NULL OR pay_amount >= 0);

CREATE TABLE IF NOT EXISTS projects (
  id SERIAL PRIMARY KEY,
  project_number TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  client TEXT,
  address TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'geplant' CHECK (status IN ('geplant','laufend','pausiert','abgeschlossen')),
  start_date DATE,
  end_date DATE,
  planned_hours NUMERIC(8,2) NOT NULL DEFAULT 0,
  color TEXT NOT NULL DEFAULT '#2f855a',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS time_entries (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  start_time TIME,
  end_time TIME,
  break_minutes INTEGER NOT NULL DEFAULT 0,
  hours NUMERIC(5,2) NOT NULL CHECK (hours > 0 AND hours <= 24),
  activity TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'eingereicht' CHECK (status IN ('eingereicht','genehmigt','abgelehnt')),
  review_note TEXT,
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_time_entries_date ON time_entries(date);
CREATE INDEX IF NOT EXISTS idx_time_entries_user ON time_entries(user_id);
CREATE INDEX IF NOT EXISTS idx_time_entries_project ON time_entries(project_id);

CREATE TABLE IF NOT EXISTS planning (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  start_time TIME,
  end_time TIME,
  note TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_planning_date ON planning(date);
CREATE INDEX IF NOT EXISTS idx_planning_user_date ON planning(user_id, date);
-- Nachrüstung: Früher war nur ein Einsatz pro Mitarbeiter und Tag erlaubt (mehrere Projekte pro Tag sind jetzt möglich)
ALTER TABLE planning DROP CONSTRAINT IF EXISTS planning_user_id_date_key;

CREATE TABLE IF NOT EXISTS holidays (
  id SERIAL PRIMARY KEY,
  date DATE NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS absences (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('urlaub','krank')),
  date_from DATE NOT NULL,
  date_to DATE NOT NULL,
  note TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (date_to >= date_from)
);
CREATE INDEX IF NOT EXISTS idx_absences_period ON absences(date_from, date_to);
CREATE INDEX IF NOT EXISTS idx_absences_user ON absences(user_id);

CREATE TABLE IF NOT EXISTS materials (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  quantity NUMERIC(10,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit TEXT NOT NULL DEFAULT 'Stück',
  origin TEXT NOT NULL DEFAULT 'vom_lager',
  rapport BOOLEAN NOT NULL DEFAULT FALSE,
  note TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_materials_project ON materials(project_id);
-- Nachrüstung: Herkunft/Ziel des Materials (vom_lager | zum_lager | lieferant)
ALTER TABLE materials ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'vom_lager';
-- Nachrüstung: Rapportleistung (erscheint im Rapport-PDF)
ALTER TABLE materials ADD COLUMN IF NOT EXISTS rapport BOOLEAN NOT NULL DEFAULT FALSE;
-- Nachrüstung: Preis je Einheit (netto, optional) – für Kalkulations-Stammdaten und nur für Admin/Bauleiter sichtbar
ALTER TABLE materials ADD COLUMN IF NOT EXISTS price NUMERIC(14,4);
ALTER TABLE materials DROP CONSTRAINT IF EXISTS materials_price_check;
ALTER TABLE materials ADD CONSTRAINT materials_price_check CHECK (price IS NULL OR price >= 0);

-- LV-Kopfdaten (Projekt- & Vergabekopf gemäß GAEB): Bauvorhaben, Auftraggeber, Bieter, Vergabenummer, Phase, Währung, USt.
CREATE TABLE IF NOT EXISTS lv_headers (
  project_id INTEGER PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  project_name TEXT,
  client TEXT,
  bidder TEXT,
  tender_number TEXT,
  phase TEXT,
  currency TEXT NOT NULL DEFAULT 'EUR',
  tax_rate NUMERIC(5,2) CHECK (tax_rate IS NULL OR (tax_rate >= 0 AND tax_rate <= 100)),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Gliederungsebenen (Los / Titel / Untertitel) als Baum; kind = los | titel | untertitel
CREATE TABLE IF NOT EXISTS lv_titles (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES lv_titles(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'titel',
  title_no TEXT,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lv_titles_project ON lv_titles(project_id);
-- Nachrüstung: Hierarchie (parent_id) und Gliederungsart (kind)
ALTER TABLE lv_titles ADD COLUMN IF NOT EXISTS parent_id INTEGER REFERENCES lv_titles(id) ON DELETE CASCADE;
ALTER TABLE lv_titles ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'titel';
CREATE INDEX IF NOT EXISTS idx_lv_titles_parent ON lv_titles(parent_id);

-- Positionen: Kurztext (short_text) + Langtext (description), Menge/Einheit, EP/GB, Positionsart
CREATE TABLE IF NOT EXISTS lv_items (
  id SERIAL PRIMARY KEY,
  title_id INTEGER NOT NULL REFERENCES lv_titles(id) ON DELETE CASCADE,
  position_no TEXT,
  short_text TEXT,
  description TEXT NOT NULL,
  quantity NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit TEXT NOT NULL DEFAULT '',
  hours NUMERIC(12,2) CHECK (hours IS NULL OR hours >= 0),
  unit_price NUMERIC(14,4) CHECK (unit_price IS NULL OR unit_price >= 0),
  total_price NUMERIC(14,2) CHECK (total_price IS NULL OR total_price >= 0),
  position_type TEXT NOT NULL DEFAULT 'normal',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lv_items_title ON lv_items(title_id);
-- Nachrüstung: Preise (EP/GB), Kurztext, Positionsart und zur Verfügung stehende Stunden (aus der Vorkalkulation)
ALTER TABLE lv_items ADD COLUMN IF NOT EXISTS unit_price NUMERIC(14,4) CHECK (unit_price IS NULL OR unit_price >= 0);
ALTER TABLE lv_items ADD COLUMN IF NOT EXISTS total_price NUMERIC(14,2) CHECK (total_price IS NULL OR total_price >= 0);
ALTER TABLE lv_items ADD COLUMN IF NOT EXISTS short_text TEXT;
ALTER TABLE lv_items ADD COLUMN IF NOT EXISTS position_type TEXT NOT NULL DEFAULT 'normal';
ALTER TABLE lv_items ADD COLUMN IF NOT EXISTS hours NUMERIC(12,2) CHECK (hours IS NULL OR hours >= 0);

CREATE TABLE IF NOT EXISTS delivery_notes (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  material_id INTEGER REFERENCES materials(id) ON DELETE SET NULL,
  title TEXT,
  recipient TEXT,
  note TEXT,
  filename TEXT,
  mime_type TEXT,
  size_bytes INTEGER,
  data BYTEA,
  is_stock BOOLEAN NOT NULL DEFAULT false,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_delivery_notes_project ON delivery_notes(project_id);
-- Nachrüstung: erstellte Lieferscheine (aus Lagermaterial) haben kein Bild, Empfänger/Materialbezug kamen später hinzu
ALTER TABLE delivery_notes ADD COLUMN IF NOT EXISTS recipient TEXT;
ALTER TABLE delivery_notes ADD COLUMN IF NOT EXISTS material_id INTEGER REFERENCES materials(id) ON DELETE SET NULL;
ALTER TABLE delivery_notes ALTER COLUMN filename DROP NOT NULL;
ALTER TABLE delivery_notes ALTER COLUMN mime_type DROP NOT NULL;
ALTER TABLE delivery_notes ALTER COLUMN size_bytes DROP NOT NULL;
ALTER TABLE delivery_notes ALTER COLUMN data DROP NOT NULL;
-- Nachrüstung: aus Lagermaterial erstellte Lieferscheine werden als PDF gespeichert und sicher erkannt
ALTER TABLE delivery_notes ADD COLUMN IF NOT EXISTS is_stock BOOLEAN NOT NULL DEFAULT false;
UPDATE delivery_notes SET is_stock = true WHERE is_stock = false AND data IS NULL;

CREATE TABLE IF NOT EXISTS stock_items (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'Stück',
  stock NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (stock >= 0),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Nachrüstung: Material mit Art „zum Lager“ wird dem Lagermaterial zugerechnet (Verweis auf den Lagerartikel)
ALTER TABLE materials ADD COLUMN IF NOT EXISTS stock_item_id INTEGER REFERENCES stock_items(id) ON DELETE SET NULL;
-- Nachrüstung: Preis je Einheit (netto, optional) für Lagermaterial – nur für Admin/Bauleiter sichtbar
ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS price NUMERIC(14,4);
ALTER TABLE stock_items DROP CONSTRAINT IF EXISTS stock_items_price_check;
ALTER TABLE stock_items ADD CONSTRAINT stock_items_price_check CHECK (price IS NULL OR price >= 0);

CREATE TABLE IF NOT EXISTS delivery_note_items (
  id SERIAL PRIMARY KEY,
  delivery_note_id INTEGER NOT NULL REFERENCES delivery_notes(id) ON DELETE CASCADE,
  stock_item_id INTEGER REFERENCES stock_items(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  quantity NUMERIC(10,2) NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_delivery_note_items_note ON delivery_note_items(delivery_note_id);
-- Nachrüstung: Lieferschein-Positionen mit Materialbuchungen verknüpfen (mehrere Materialien je Lieferschein)
ALTER TABLE delivery_note_items ADD COLUMN IF NOT EXISTS material_id INTEGER REFERENCES materials(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_delivery_note_items_material ON delivery_note_items(material_id);

-- Adressen: Kunden, Lieferanten und Mitarbeiter
CREATE TABLE IF NOT EXISTS addresses (
  id SERIAL PRIMARY KEY,
  type TEXT NOT NULL DEFAULT 'kunde' CHECK (type IN ('kunde','lieferant','mitarbeiter')),
  name TEXT NOT NULL,
  contact_name TEXT,
  street TEXT,
  zip TEXT,
  city TEXT,
  phone TEXT,
  phone2 TEXT,
  mobile TEXT,
  fax TEXT,
  email TEXT,
  email2 TEXT,
  website TEXT,
  note TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Nachrüstung: Kommunikationsdaten wie im Adress-Manager (Telefon 2, Mobiltelefon, Fax, E-Mail 2, Webseite)
ALTER TABLE addresses ADD COLUMN IF NOT EXISTS phone2 TEXT;
ALTER TABLE addresses ADD COLUMN IF NOT EXISTS mobile TEXT;
ALTER TABLE addresses ADD COLUMN IF NOT EXISTS fax TEXT;
ALTER TABLE addresses ADD COLUMN IF NOT EXISTS email2 TEXT;
ALTER TABLE addresses ADD COLUMN IF NOT EXISTS website TEXT;
-- Nachrüstung: Adressart „Mitarbeiter“ und Verknüpfung Mitarbeiter (users) → Adresse
ALTER TABLE addresses DROP CONSTRAINT IF EXISTS addresses_type_check;
ALTER TABLE addresses ADD CONSTRAINT addresses_type_check CHECK (type IN ('kunde','lieferant','mitarbeiter'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS address_id INTEGER REFERENCES addresses(id) ON DELETE SET NULL;

-- Geräte der Firma: Geräte mit Zeitwert (Stundensatz) und Kleingeräte (pauschal, ohne Zeitwert)
CREATE TABLE IF NOT EXISTS devices (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'geraet' CHECK (kind IN ('geraet','kleingeraet')),
  hourly_rate NUMERIC(8,2) CHECK (hourly_rate IS NULL OR hourly_rate >= 0),
  note TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Nachrüstung Geräteverwaltung: Seriennummer, Prüf- (TÜV/UVV) und Wartungsfristen inkl. Erinnerungsvorlauf
ALTER TABLE devices ADD COLUMN IF NOT EXISTS serial_number TEXT;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS inspection_due DATE;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS inspection_interval_months INTEGER
  CHECK (inspection_interval_months IS NULL OR (inspection_interval_months > 0 AND inspection_interval_months <= 120));
ALTER TABLE devices ADD COLUMN IF NOT EXISTS maintenance_due DATE;
ALTER TABLE devices ADD COLUMN IF NOT EXISTS maintenance_interval_months INTEGER
  CHECK (maintenance_interval_months IS NULL OR (maintenance_interval_months > 0 AND maintenance_interval_months <= 120));
ALTER TABLE devices ADD COLUMN IF NOT EXISTS reminder_days INTEGER NOT NULL DEFAULT 30
  CHECK (reminder_days >= 0 AND reminder_days <= 365);
-- Wartungs- und Prüfprotokoll je Gerät (Wartung, TÜV/UVV-Prüfung, Reparatur, Sonstiges)
CREATE TABLE IF NOT EXISTS device_maintenance (
  id SERIAL PRIMARY KEY,
  device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('wartung','pruefung','reparatur','sonstiges')),
  performed_on DATE NOT NULL DEFAULT CURRENT_DATE,
  next_due DATE,
  cost NUMERIC(12,2) CHECK (cost IS NULL OR cost >= 0),
  note TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_device_maintenance_device ON device_maintenance(device_id, performed_on DESC);

-- Gerätezuordnung je Projekt (Geräteliste auf der Projektseite)
CREATE TABLE IF NOT EXISTS project_devices (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  booked_on DATE NOT NULL DEFAULT CURRENT_DATE,
  hours NUMERIC(8,2) CHECK (hours IS NULL OR hours >= 0),
  rapport BOOLEAN NOT NULL DEFAULT FALSE,
  note TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_project_devices_project ON project_devices(project_id);
-- Nachrüstung: Verbuchungsdatum und Einsatzzeit auf der Baustelle (z. B. 8 h)
ALTER TABLE project_devices ADD COLUMN IF NOT EXISTS booked_on DATE;
ALTER TABLE project_devices ADD COLUMN IF NOT EXISTS hours NUMERIC(8,2) CHECK (hours IS NULL OR hours >= 0);
-- Nachrüstung: Rapportleistung (erscheint im Rapport-PDF)
ALTER TABLE project_devices ADD COLUMN IF NOT EXISTS rapport BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE project_devices SET booked_on = (created_at AT TIME ZONE 'Europe/Berlin')::date WHERE booked_on IS NULL;
ALTER TABLE project_devices ALTER COLUMN booked_on SET DEFAULT CURRENT_DATE;
ALTER TABLE project_devices ALTER COLUMN booked_on SET NOT NULL;
-- Nachrüstung: dasselbe Gerät kann mehrfach (an verschiedenen Tagen) für ein Projekt verbucht werden
ALTER TABLE project_devices DROP CONSTRAINT IF EXISTS project_devices_project_id_device_id_key;

-- Kolonnen: mehrere Mitarbeiter und Geräte gemeinsam in der Einsatzplanung
CREATE TABLE IF NOT EXISTS crews (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  start_time TIME,
  end_time TIME,
  note TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crews_date ON crews(date);

CREATE TABLE IF NOT EXISTS crew_members (
  crew_id INTEGER NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (crew_id, user_id)
);

CREATE TABLE IF NOT EXISTS crew_devices (
  crew_id INTEGER NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  PRIMARY KEY (crew_id, device_id)
);

-- Geräte an einzelnen Einsatz (ohne Kolonne)
CREATE TABLE IF NOT EXISTS planning_devices (
  planning_id INTEGER NOT NULL REFERENCES planning(id) ON DELETE CASCADE,
  device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  PRIMARY KEY (planning_id, device_id)
);

-- Nachrüstung: Einsatz gehört ggf. zu einer Kolonne (wird beim Löschen der Kolonne mit entfernt)
ALTER TABLE planning ADD COLUMN IF NOT EXISTS crew_id INTEGER REFERENCES crews(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_planning_crew ON planning(crew_id);

-- Tageswetter je Standort (Open-Meteo), automatisch für den aktuellen Tag zwischengespeichert
CREATE TABLE IF NOT EXISTS weather_cache (
  id SERIAL PRIMARY KEY,
  location_key TEXT NOT NULL,
  date DATE NOT NULL,
  payload JSONB NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (location_key, date)
);

-- Bautagebuch: Zuordnung der erfassten Tagesstunden zu LV-Positionen oder nicht vertraglichen Arbeiten,
-- optional als Rapportstunden gekennzeichnet.
CREATE TABLE IF NOT EXISTS bautagebuch (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('lv','nicht_vertraglich')),
  lv_item_id INTEGER REFERENCES lv_items(id) ON DELETE SET NULL,
  position_no TEXT,
  position_title TEXT,
  description TEXT,
  hours NUMERIC(6,2) NOT NULL CHECK (hours > 0),
  is_rapport BOOLEAN NOT NULL DEFAULT FALSE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_bautagebuch_project_date ON bautagebuch(project_id, date);

-- Projektdateien (Bauakte): Kategorien Bilder, Aufmaße, Pläne und Dateien, Schriftverkehr, Dokumentation je Projekt
CREATE TABLE IF NOT EXISTS project_files (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('bild', 'aufmass', 'plan', 'schriftverkehr', 'dokumentation')),
  title TEXT,
  note TEXT,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  data BYTEA NOT NULL,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  visible_to_employees BOOLEAN NOT NULL DEFAULT TRUE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_project_files_project_kind ON project_files(project_id, kind);
-- Nachrüstung: GPS-Koordinaten aus den EXIF-Daten aufgenommener Bilder (nur „Bilder“)
ALTER TABLE project_files ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE project_files ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
-- Nachrüstung: „Pläne und Dateien“ (kind = 'plan') und Freigabe je Datei für Mitarbeiter
ALTER TABLE project_files DROP CONSTRAINT IF EXISTS project_files_kind_check;
ALTER TABLE project_files ADD CONSTRAINT project_files_kind_check CHECK (kind IN ('bild', 'aufmass', 'plan'));
ALTER TABLE project_files ADD COLUMN IF NOT EXISTS visible_to_employees BOOLEAN NOT NULL DEFAULT TRUE;
-- Nachrüstung Bauakte: Kategorien Schriftverkehr ('schriftverkehr') und Dokumentation ('dokumentation')
ALTER TABLE project_files DROP CONSTRAINT IF EXISTS project_files_kind_check;
ALTER TABLE project_files ADD CONSTRAINT project_files_kind_check CHECK (kind IN ('bild', 'aufmass', 'plan', 'schriftverkehr', 'dokumentation'));

-- Bautagebuch-Prüfung/Genehmigung je Tag (Bauleiter/Admin); kein Eintrag = noch ungeprüft (offen)
CREATE TABLE IF NOT EXISTS bautagebuch_reviews (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('genehmigt', 'abgelehnt')),
  review_note TEXT,
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, date)
);

-- Bautagebuch-Eintragungen je Tag: Behinderungen/Bedenken, Anordnungen durch den Auftraggeber, Bemerkungen
CREATE TABLE IF NOT EXISTS bautagebuch_notes (
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  behinderungen TEXT,
  anordnungen TEXT,
  bemerkungen TEXT,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, date)
);

-- Kalkulation: Arbeitsbereiche als Kalkulationsgrundlage (Verfahren, Zuschlagssätze, Pflanzen, DB-Parameter)
CREATE TABLE IF NOT EXISTS kalkulation_arbeitsbereiche (
  id SERIAL PRIMARY KEY,
  number TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'zuschlag1' CHECK (method IN ('zuschlag1','zuschlag2')),
  distribution TEXT NOT NULL DEFAULT 'ungleich' CHECK (distribution IN ('gleich','ungleich')),
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Kalkulation: Stammdaten (Teilleistungen: Lohn, Gerät, Material, Sonstiges, Pflanze, Entsorgung, Fremdleistung)
CREATE TABLE IF NOT EXISTS kalkulation_stammdaten (
  id SERIAL PRIMARY KEY,
  category TEXT NOT NULL CHECK (category IN ('lohn','geraet','material','sonstiges','pflanze','entsorgung','fremdunternehmer')),
  name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  unit_price NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  note TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kalk_stammdaten_category ON kalkulation_stammdaten(category);
-- Nachrüstung: Kostenart Entsorgung
ALTER TABLE kalkulation_stammdaten DROP CONSTRAINT IF EXISTS kalkulation_stammdaten_category_check;
ALTER TABLE kalkulation_stammdaten ADD CONSTRAINT kalkulation_stammdaten_category_check
  CHECK (category IN ('lohn','geraet','material','sonstiges','pflanze','entsorgung','fremdunternehmer'));
-- Nachrüstung: optionale Artikelnummer auch für Kostenarten-Stammdaten (einheitlich zu Katalogartikeln)
ALTER TABLE kalkulation_stammdaten ADD COLUMN IF NOT EXISTS article_no TEXT;

-- Vorkalkulationen: differenzierte Zuschlagssätze je Kostenart, USt., Kunde/Objekt, optional verknüpftes Projekt (Auftrag)
CREATE TABLE IF NOT EXISTS kalkulationen (
  id SERIAL PRIMARY KEY,
  kalkulation_number TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  client_name TEXT,
  client_address TEXT,
  site_address TEXT,
  description TEXT,
  note TEXT,
  surcharge_lohn NUMERIC(7,2) NOT NULL DEFAULT 80 CHECK (surcharge_lohn >= 0),
  surcharge_material NUMERIC(7,2) NOT NULL DEFAULT 15 CHECK (surcharge_material >= 0),
  surcharge_geraet NUMERIC(7,2) NOT NULL DEFAULT 20 CHECK (surcharge_geraet >= 0),
  surcharge_pflanze NUMERIC(7,2) NOT NULL DEFAULT 15 CHECK (surcharge_pflanze >= 0),
  surcharge_fremdunternehmer NUMERIC(7,2) NOT NULL DEFAULT 10 CHECK (surcharge_fremdunternehmer >= 0),
  surcharge_sonstiges NUMERIC(7,2) NOT NULL DEFAULT 10 CHECK (surcharge_sonstiges >= 0),
  vat_rate NUMERIC(5,2) NOT NULL DEFAULT 19 CHECK (vat_rate >= 0 AND vat_rate <= 100),
  status TEXT NOT NULL DEFAULT 'angebot_in_bearbeitung'
    CHECK (status IN ('angebot_in_bearbeitung','angebot_abgegeben','auftrag_erhalten','auftrag_nicht_erhalten')),
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  auftrag_datum DATE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kalkulationen_project ON kalkulationen(project_id);
-- Nachrüstung: GAEB-Kopfdaten der Kalkulation (Bieter/Auftragnehmer, Vergabenummer, Phase, Währung)
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS bidder TEXT;
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS tender_number TEXT;
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS phase TEXT;
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
-- Nachrüstung: Arbeitsbereich und Kalkulationsansatz des LV (JSONB: Verfahren, Verteilung, BGK/AGK/WuG, Pflanzen, DB)
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS arbeitsbereich_id INTEGER REFERENCES kalkulation_arbeitsbereiche(id) ON DELETE SET NULL;
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS ansatz JSONB;
-- Nachrüstung: Bestandteile beziehen sich auf EINE Einheit der LV-Position (Mengen je LE statt Gesamtmenge)
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS component_basis TEXT;
-- Nachrüstung: Kopf-/Vergabedaten aus der GAEB-Datei des Auftraggebers (Baumaßnahme, Leistung, Datum)
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS project_name TEXT;
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS service_name TEXT;
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS tender_date DATE;
-- Nachrüstung: Status der Kalkulation (Angebot in Bearbeitung / abgegeben / Auftrag erhalten / nicht erhalten)
-- Bestehende Kalkulationen mit verknüpftem Projekt erhalten einmalig den Status "Auftrag erhalten".
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'kalkulationen' AND column_name = 'status'
  ) THEN
    ALTER TABLE kalkulationen ADD COLUMN status TEXT NOT NULL DEFAULT 'angebot_in_bearbeitung'
      CHECK (status IN ('angebot_in_bearbeitung','angebot_abgegeben','auftrag_erhalten','auftrag_nicht_erhalten'));
    UPDATE kalkulationen SET status = 'auftrag_erhalten' WHERE project_id IS NOT NULL;
  END IF;
END $$;
-- Nachrüstung: Standard-Bieter (Sebastian Abel) für EFB/GAEB und Kopfdaten, falls noch kein Bieter hinterlegt ist
UPDATE kalkulationen
   SET bidder = 'Sebastian Abel, In der Clamm 14, 68766 Hockenheim'
 WHERE bidder IS NULL OR btrim(bidder) = ''
    OR bidder IN ('abel. – Ihr Landschaftsgärtner', 'abel. - Ihr Landschaftsgärtner');
UPDATE kalkulationen SET bidder = REPLACE(bidder, '68776', '68766') WHERE bidder LIKE '%68776%';
UPDATE lv_headers
   SET bidder = 'Sebastian Abel, In der Clamm 14, 68766 Hockenheim'
 WHERE bidder IS NULL OR btrim(bidder) = ''
    OR bidder IN ('abel. – Ihr Landschaftsgärtner', 'abel. - Ihr Landschaftsgärtner');
UPDATE lv_headers SET bidder = REPLACE(bidder, '68776', '68766') WHERE bidder LIKE '%68776%';

-- Leistungsverzeichnis der Vorkalkulation: Gliederungsebenen (Los / Titel / Untertitel) als Baum
CREATE TABLE IF NOT EXISTS kalkulation_titles (
  id SERIAL PRIMARY KEY,
  kalkulation_id INTEGER NOT NULL REFERENCES kalkulationen(id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES kalkulation_titles(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'titel' CHECK (kind IN ('los','titel','untertitel')),
  title_no TEXT,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kalk_titles_kalk ON kalkulation_titles(kalkulation_id);
CREATE INDEX IF NOT EXISTS idx_kalk_titles_parent ON kalkulation_titles(parent_id);

-- LV-Positionen der Vorkalkulation (aus GAEB-Import oder manuell); Preise werden über Bestandteile kalkuliert
CREATE TABLE IF NOT EXISTS kalkulation_positions (
  id SERIAL PRIMARY KEY,
  kalkulation_id INTEGER NOT NULL REFERENCES kalkulationen(id) ON DELETE CASCADE,
  title_id INTEGER NOT NULL REFERENCES kalkulation_titles(id) ON DELETE CASCADE,
  position_no TEXT,
  short_text TEXT,
  description TEXT NOT NULL,
  quantity NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit TEXT NOT NULL DEFAULT '',
  position_type TEXT NOT NULL DEFAULT 'normal',
  sort_order INTEGER NOT NULL DEFAULT 0,
  ansatz_override JSONB,
  price_override NUMERIC(14,4),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kalk_positions_kalk ON kalkulation_positions(kalkulation_id);
CREATE INDEX IF NOT EXISTS idx_kalk_positions_title ON kalkulation_positions(title_id);
ALTER TABLE kalkulation_positions ADD COLUMN IF NOT EXISTS ansatz_override JSONB;
-- Nachrüstung: manuell überschriebener EP netto je Einheit (leer = aus Bestandteilen kalkuliert)
ALTER TABLE kalkulation_positions ADD COLUMN IF NOT EXISTS price_override NUMERIC(14,4);

-- Kalkulationsbestandteile je LV-Position (Teilleistungen): Menge (Mengen-/Zeitansatz je Einheit der LV-Position) und Einzelkosten
CREATE TABLE IF NOT EXISTS kalkulation_components (
  id SERIAL PRIMARY KEY,
  position_id INTEGER NOT NULL REFERENCES kalkulation_positions(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('lohn','geraet','material','sonstiges','pflanze','entsorgung','fremdunternehmer')),
  stammdaten_id INTEGER REFERENCES kalkulation_stammdaten(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  quantity NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit TEXT NOT NULL DEFAULT '',
  unit_cost NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kalk_components_pos ON kalkulation_components(position_id);
ALTER TABLE kalkulation_components DROP CONSTRAINT IF EXISTS kalkulation_components_category_check;
ALTER TABLE kalkulation_components ADD CONSTRAINT kalkulation_components_category_check
  CHECK (category IN ('lohn','geraet','material','sonstiges','pflanze','entsorgung','fremdunternehmer'));

-- Stammdatenpositionen: vorkalkulierte Positionen aus mehreren Teilleistungen (Beschreibung, Einheit, Bestandteile)
CREATE TABLE IF NOT EXISTS kalkulation_stammdaten_positionen (
  id SERIAL PRIMARY KEY,
  description TEXT NOT NULL,
  long_text TEXT,
  unit TEXT NOT NULL DEFAULT '',
  note TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  arbeitsbereich_id INTEGER REFERENCES kalkulation_arbeitsbereiche(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE kalkulation_stammdaten_positionen ADD COLUMN IF NOT EXISTS long_text TEXT;
-- Nachrüstung: Sortierreihenfolge der Stammdatenpositionen (verschiebbare Zeilen)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'kalkulation_stammdaten_positionen' AND column_name = 'sort_order'
  ) THEN
    ALTER TABLE kalkulation_stammdaten_positionen ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
    WITH ordered AS (
      SELECT id, row_number() OVER (ORDER BY description, id) AS rn FROM kalkulation_stammdaten_positionen
    )
    UPDATE kalkulation_stammdaten_positionen p SET sort_order = o.rn FROM ordered o WHERE o.id = p.id;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_kalk_stamm_pos_ab ON kalkulation_stammdaten_positionen(arbeitsbereich_id);
CREATE TABLE IF NOT EXISTS kalkulation_stammdaten_position_components (
  id SERIAL PRIMARY KEY,
  stammdaten_position_id INTEGER NOT NULL REFERENCES kalkulation_stammdaten_positionen(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('lohn','geraet','material','sonstiges','pflanze','entsorgung','fremdunternehmer')),
  stammdaten_id INTEGER REFERENCES kalkulation_stammdaten(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  quantity NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit TEXT NOT NULL DEFAULT '',
  unit_cost NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kalk_stamm_pos_comp ON kalkulation_stammdaten_position_components(stammdaten_position_id);

-- Ausgegebene PDF-Dokumente je Vorkalkulation (Nummer und Datum bleiben stabil) + Nummernkreise
CREATE TABLE IF NOT EXISTS kalkulation_documents (
  id SERIAL PRIMARY KEY,
  kalkulation_id INTEGER NOT NULL REFERENCES kalkulationen(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL CHECK (doc_type IN ('kostenvoranschlag','angebot','auftragsbestaetigung','rechnung')),
  doc_number TEXT NOT NULL UNIQUE,
  doc_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Jedes Ausgeben erzeugt ein neues Dokument mit neuer Nummer (mehrere Dokumente je Art und Vorkalkulation)
ALTER TABLE kalkulation_documents DROP CONSTRAINT IF EXISTS kalkulation_documents_kalkulation_id_doc_type_key;
CREATE TABLE IF NOT EXISTS kalkulation_document_counters (
  doc_type TEXT NOT NULL,
  year INTEGER NOT NULL,
  last_no INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (doc_type, year)
);

-- Preisanfragen (Leistungsanfragen) je Vorkalkulation: ausgewählte LV-Positionen + Lieferanten
CREATE TABLE IF NOT EXISTS kalkulation_preisanfragen (
  id SERIAL PRIMARY KEY,
  kalkulation_id INTEGER NOT NULL REFERENCES kalkulationen(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  subject TEXT,
  message TEXT,
  due_date DATE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kalk_preisanfragen_kalk ON kalkulation_preisanfragen(kalkulation_id);
-- Momentaufnahme der angefragten LV-Positionen (bleibt erhalten, auch wenn sich das LV später ändert)
CREATE TABLE IF NOT EXISTS kalkulation_preisanfrage_positions (
  id SERIAL PRIMARY KEY,
  preisanfrage_id INTEGER NOT NULL REFERENCES kalkulation_preisanfragen(id) ON DELETE CASCADE,
  source_position_id INTEGER REFERENCES kalkulation_positions(id) ON DELETE SET NULL,
  position_no TEXT,
  title_path JSONB,
  position_type TEXT NOT NULL DEFAULT 'normal',
  short_text TEXT,
  description TEXT,
  quantity NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);
ALTER TABLE kalkulation_preisanfrage_positions ADD COLUMN IF NOT EXISTS title_path JSONB;
ALTER TABLE kalkulation_preisanfrage_positions ADD COLUMN IF NOT EXISTS position_type TEXT NOT NULL DEFAULT 'normal';
CREATE INDEX IF NOT EXISTS idx_kalk_pf_positions_pf ON kalkulation_preisanfrage_positions(preisanfrage_id);
-- Lieferanten je Preisanfrage (aus Adressen, Art Lieferant) inkl. Status und Sendedatum
CREATE TABLE IF NOT EXISTS kalkulation_preisanfrage_suppliers (
  id SERIAL PRIMARY KEY,
  preisanfrage_id INTEGER NOT NULL REFERENCES kalkulation_preisanfragen(id) ON DELETE CASCADE,
  address_id INTEGER REFERENCES addresses(id) ON DELETE SET NULL,
  supplier_name TEXT NOT NULL,
  contact_name TEXT,
  email TEXT,
  status TEXT NOT NULL DEFAULT 'offen' CHECK (status IN ('offen','angefragt','angebot')),
  sent_at TIMESTAMPTZ,
  offered_at TIMESTAMPTZ,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_kalk_pf_suppliers_pf ON kalkulation_preisanfrage_suppliers(preisanfrage_id);
-- Erfasste Lieferantenpreise (Angebote) für den Preisspiegel
CREATE TABLE IF NOT EXISTS kalkulation_preisanfrage_offers (
  id SERIAL PRIMARY KEY,
  supplier_id INTEGER NOT NULL REFERENCES kalkulation_preisanfrage_suppliers(id) ON DELETE CASCADE,
  position_id INTEGER NOT NULL REFERENCES kalkulation_preisanfrage_positions(id) ON DELETE CASCADE,
  unit_price NUMERIC(14,4) CHECK (unit_price IS NULL OR unit_price >= 0),
  offered_quantity NUMERIC(12,2) CHECK (offered_quantity IS NULL OR offered_quantity >= 0),
  note TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (supplier_id, position_id)
);
CREATE INDEX IF NOT EXISTS idx_kalk_pf_offers_supplier ON kalkulation_preisanfrage_offers(supplier_id);

-- Kataloge (z. B. je Baustoffhändler / Lieferant) mit allen Materialien des Katalogs
CREATE TABLE IF NOT EXISTS kalkulation_kataloge (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  note TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS kalkulation_katalog_artikel (
  id SERIAL PRIMARY KEY,
  katalog_id INTEGER NOT NULL REFERENCES kalkulation_kataloge(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'material'
    CHECK (category IN ('lohn','geraet','material','sonstiges','pflanze','entsorgung','fremdunternehmer')),
  article_no TEXT,
  name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT '',
  unit_price NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  note TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kalk_katalog_artikel_katalog ON kalkulation_katalog_artikel(katalog_id);
-- Nachrüstung: gemeinsame Sortierreihenfolge für Kostenarten-Stammdaten und Kataloge (verschiebbare Zeilen),
-- Kostenart je Katalogeintrag (Standard: Material)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'kalkulation_stammdaten' AND column_name = 'sort_order'
  ) THEN
    ALTER TABLE kalkulation_stammdaten ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
    WITH ordered AS (
      SELECT id,
             row_number() OVER (
               ORDER BY array_position(ARRAY['lohn','geraet','material','sonstiges','pflanze','entsorgung','fremdunternehmer'], category),
                        name, id
             ) AS rn
        FROM kalkulation_stammdaten
    )
    UPDATE kalkulation_stammdaten s SET sort_order = o.rn FROM ordered o WHERE o.id = s.id;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'kalkulation_kataloge' AND column_name = 'sort_order'
  ) THEN
    ALTER TABLE kalkulation_kataloge ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;
    WITH cats AS (SELECT id, row_number() OVER (ORDER BY name, id) AS rn FROM kalkulation_kataloge)
    UPDATE kalkulation_kataloge k SET sort_order = c.rn FROM cats c WHERE c.id = k.id;
    UPDATE kalkulation_stammdaten SET sort_order = sort_order + (SELECT COUNT(*) FROM kalkulation_kataloge);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'kalkulation_katalog_artikel' AND column_name = 'category'
  ) THEN
    ALTER TABLE kalkulation_katalog_artikel ADD COLUMN category TEXT NOT NULL DEFAULT 'material'
      CHECK (category IN ('lohn','geraet','material','sonstiges','pflanze','entsorgung','fremdunternehmer'));
  END IF;
END $$;

-- Jahresplanung (Plankostenrechnung): Planungszeitraum (12 Monate), Mitarbeiter, Geräte, Einzel- und Gemeinkosten
CREATE TABLE IF NOT EXISTS jahresplanungen (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  note TEXT,
  start_year INTEGER NOT NULL CHECK (start_year >= 2000 AND start_year <= 2100),
  start_month INTEGER NOT NULL DEFAULT 1 CHECK (start_month >= 1 AND start_month <= 12),
  productive_weeks NUMERIC(5,2) NOT NULL DEFAULT 42 CHECK (productive_weeks >= 0 AND productive_weeks <= 52),
  lohnnebenkosten_pct NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (lohnnebenkosten_pct >= 0 AND lohnnebenkosten_pct <= 300),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS jahresplanung_bereiche (
  plan_id INTEGER NOT NULL REFERENCES jahresplanungen(id) ON DELETE CASCADE,
  bereich_id INTEGER NOT NULL REFERENCES kalkulation_arbeitsbereiche(id) ON DELETE CASCADE,
  umlage_pct NUMERIC(6,2) NOT NULL DEFAULT 0 CHECK (umlage_pct >= 0 AND umlage_pct <= 100),
  umsatz NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (umsatz >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (plan_id, bereich_id)
);
CREATE TABLE IF NOT EXISTS jahresplanung_mitarbeiter (
  id SERIAL PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES jahresplanungen(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  pay_type TEXT CHECK (pay_type IN ('lohn','gehalt')),
  pay_amount NUMERIC(12,2) CHECK (pay_amount IS NULL OR pay_amount > 0),
  employed_from DATE,
  employed_to DATE,
  productive_hours NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (productive_hours >= 0),
  area_split JSONB NOT NULL DEFAULT '{}'::jsonb,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS jahresplanung_geraete (
  id SERIAL PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES jahresplanungen(id) ON DELETE CASCADE,
  device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  bereich_id INTEGER REFERENCES kalkulation_arbeitsbereiche(id) ON DELETE SET NULL,
  hours_year NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (hours_year >= 0),
  fixed_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (fixed_cost >= 0),
  variable_rate NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (variable_rate >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS jahresplanung_einzelkosten (
  id SERIAL PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES jahresplanungen(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'sonstiges' CHECK (category IN ('material','pflanze','fremdunternehmer','sonstiges')),
  description TEXT NOT NULL,
  amount_year NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount_year >= 0),
  bereich_id INTEGER REFERENCES kalkulation_arbeitsbereiche(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS jahresplanung_gemeinkosten (
  id SERIAL PRIMARY KEY,
  plan_id INTEGER NOT NULL REFERENCES jahresplanungen(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'agk' CHECK (kind IN ('agk','bgk')),
  description TEXT NOT NULL,
  amount_year NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (amount_year >= 0),
  bereich_id INTEGER REFERENCES kalkulation_arbeitsbereiche(id) ON DELETE SET NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_jp_bereiche_plan ON jahresplanung_bereiche(plan_id);
CREATE INDEX IF NOT EXISTS idx_jp_mitarbeiter_plan ON jahresplanung_mitarbeiter(plan_id);
CREATE INDEX IF NOT EXISTS idx_jp_geraete_plan ON jahresplanung_geraete(plan_id);
CREATE INDEX IF NOT EXISTS idx_jp_einzelkosten_plan ON jahresplanung_einzelkosten(plan_id);
CREATE INDEX IF NOT EXISTS idx_jp_gemeinkosten_plan ON jahresplanung_gemeinkosten(plan_id);

-- ---------- Lager: Mindest-/Höchstbestand ----------
ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS min_stock NUMERIC(10,2);
ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS max_stock NUMERIC(10,2);
ALTER TABLE stock_items DROP CONSTRAINT IF EXISTS stock_items_min_stock_check;
ALTER TABLE stock_items ADD CONSTRAINT stock_items_min_stock_check CHECK (min_stock IS NULL OR min_stock >= 0);
ALTER TABLE stock_items DROP CONSTRAINT IF EXISTS stock_items_max_stock_check;
ALTER TABLE stock_items ADD CONSTRAINT stock_items_max_stock_check CHECK (max_stock IS NULL OR max_stock >= 0);
ALTER TABLE stock_items DROP CONSTRAINT IF EXISTS stock_items_min_max_check;
ALTER TABLE stock_items ADD CONSTRAINT stock_items_min_max_check CHECK (min_stock IS NULL OR max_stock IS NULL OR min_stock <= max_stock);

-- ---------- Bestellungen / Preisvereinbarungen (aus Preisanfragen) ----------
CREATE TABLE IF NOT EXISTS kalkulation_bestellungen (
  id SERIAL PRIMARY KEY,
  bestellnummer TEXT NOT NULL UNIQUE,
  kalkulation_id INTEGER NOT NULL REFERENCES kalkulationen(id) ON DELETE CASCADE,
  preisanfrage_id INTEGER REFERENCES kalkulation_preisanfragen(id) ON DELETE SET NULL,
  supplier_id INTEGER REFERENCES kalkulation_preisanfrage_suppliers(id) ON DELETE SET NULL,
  address_id INTEGER REFERENCES addresses(id) ON DELETE SET NULL,
  supplier_name TEXT NOT NULL,
  supplier_contact TEXT,
  supplier_email TEXT,
  supplier_street TEXT,
  supplier_zip TEXT,
  supplier_city TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'bestellt' CHECK (status IN ('bestellt', 'storniert')),
  order_date DATE NOT NULL DEFAULT CURRENT_DATE,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_kalk_bestellungen_kalk ON kalkulation_bestellungen(kalkulation_id);
CREATE INDEX IF NOT EXISTS idx_kalk_bestellungen_pf ON kalkulation_bestellungen(preisanfrage_id);
CREATE TABLE IF NOT EXISTS kalkulation_bestellung_items (
  id SERIAL PRIMARY KEY,
  bestellung_id INTEGER NOT NULL REFERENCES kalkulation_bestellungen(id) ON DELETE CASCADE,
  preisanfrage_position_id INTEGER REFERENCES kalkulation_preisanfrage_positions(id) ON DELETE SET NULL,
  position_no TEXT,
  short_text TEXT,
  description TEXT,
  quantity NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit TEXT NOT NULL DEFAULT '',
  unit_price NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_kalk_bestellung_items_best ON kalkulation_bestellung_items(bestellung_id);

-- ---------- Lieferscheinprüfung (Wareneingang) + Verknüpfung mit Bestellung ----------
ALTER TABLE delivery_notes ADD COLUMN IF NOT EXISTS bestellung_id INTEGER REFERENCES kalkulation_bestellungen(id) ON DELETE SET NULL;
ALTER TABLE delivery_notes ADD COLUMN IF NOT EXISTS check_status TEXT NOT NULL DEFAULT 'offen';
ALTER TABLE delivery_notes DROP CONSTRAINT IF EXISTS delivery_notes_check_status_check;
ALTER TABLE delivery_notes ADD CONSTRAINT delivery_notes_check_status_check CHECK (check_status IN ('offen', 'geprueft', 'beanstandet'));
ALTER TABLE delivery_notes ADD COLUMN IF NOT EXISTS check_note TEXT;
ALTER TABLE delivery_notes ADD COLUMN IF NOT EXISTS check_result JSONB;
ALTER TABLE delivery_notes ADD COLUMN IF NOT EXISTS checked_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE delivery_notes ADD COLUMN IF NOT EXISTS checked_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_delivery_notes_bestellung ON delivery_notes(bestellung_id);

-- ---------- Urlaubsanträge, Genehmigung ----------
ALTER TABLE absences ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'genehmigt';
ALTER TABLE absences DROP CONSTRAINT IF EXISTS absences_status_check;
ALTER TABLE absences ADD CONSTRAINT absences_status_check CHECK (status IN ('beantragt', 'genehmigt', 'abgelehnt'));
ALTER TABLE absences ADD COLUMN IF NOT EXISTS decided_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE absences ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ;
ALTER TABLE absences ADD COLUMN IF NOT EXISTS decision_note TEXT;
-- Halbe Urlaubstage werden nicht mehr unterstützt: frühere Spalten entfernen
ALTER TABLE absences DROP COLUMN IF EXISTS half_day_start;
ALTER TABLE absences DROP COLUMN IF EXISTS half_day_end;

-- ---------- Buchhaltung: Lexware Office, Digitaler Posteingang, Rechnungen ----------
ALTER TABLE addresses ADD COLUMN IF NOT EXISTS lexware_contact_id TEXT;
ALTER TABLE addresses ADD COLUMN IF NOT EXISTS lexware_version INTEGER;
ALTER TABLE addresses ADD COLUMN IF NOT EXISTS lexware_synced_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS accounting_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  company_name TEXT NOT NULL DEFAULT '',
  company_street TEXT,
  company_zip TEXT,
  company_city TEXT,
  company_country TEXT NOT NULL DEFAULT 'DE',
  company_email TEXT,
  company_phone TEXT,
  company_website TEXT,
  company_vat_id TEXT,
  company_tax_number TEXT,
  company_iban TEXT,
  company_bic TEXT,
  company_bank TEXT,
  lexware_api_key TEXT,
  lexware_base_url TEXT NOT NULL DEFAULT 'https://api.lexware.io',
  lexware_last_test_at TIMESTAMPTZ,
  lexware_last_test_ok BOOLEAN,
  lexware_last_test_message TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO accounting_settings (id, company_name, company_street, company_zip, company_city, company_country)
VALUES (1, 'Sebastian Abel', 'In der Clamm 14', '68766', 'Hockenheim', 'DE')
ON CONFLICT (id) DO NOTHING;

-- Nicht mehr genutzte Tabellen aus dem früheren Bereich „Buchhaltung“ (Posteingang, lokale Rechnungen) entfernen
DROP TABLE IF EXISTS invoice_items CASCADE;
DROP TABLE IF EXISTS invoices CASCADE;
DROP TABLE IF EXISTS inbox_documents CASCADE;
DROP TABLE IF EXISTS invoice_counters CASCADE;

-- Herkunft automatisch archivierter Kalkulations-Dokumente (Kostenvoranschlag, Angebot, Auftragsbestätigung):
-- landen in der Bauakte unter „Pläne und Dateien“ und sind für Mitarbeiter nicht sichtbar
ALTER TABLE project_files ADD COLUMN IF NOT EXISTS kalkulation_id INTEGER;
ALTER TABLE project_files ADD COLUMN IF NOT EXISTS kalkulation_doc_type TEXT;

-- Frühere Versionsspalte entfernen (Dokumente werden stattdessen über neue Nummern unterschieden)
ALTER TABLE kalkulation_documents DROP COLUMN IF EXISTS version;

-- Übergaben des Projekt-Leistungsverzeichnisses als Rechnungsentwurf an Lexware Office.
-- In Galamanager werden keine Rechnungen geführt; hier wird nur die Übergabe protokolliert.
CREATE TABLE IF NOT EXISTS lexware_invoice_handovers (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  lexware_invoice_id TEXT,
  lexware_resource_uri TEXT,
  voucher_status TEXT,
  voucher_number TEXT,
  recipient_name TEXT,
  issue_date DATE,
  service_date DATE,
  payment_term_days INTEGER,
  tax_rate NUMERIC(5,2),
  currency TEXT NOT NULL DEFAULT 'EUR',
  net_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  tax_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  gross_total NUMERIC(14,2) NOT NULL DEFAULT 0,
  item_count INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lexware_invoice_handovers_project ON lexware_invoice_handovers(project_id);

-- Rückbau Katalog-Komfort (Matchcode, Warengruppe, Lieferant, Staffelpreise, Preis-Historie):
-- nicht mehr benötigte Tabellen/Spalten entfernen (idempotent)
DROP TABLE IF EXISTS kalkulation_katalog_preis_historie;
DROP TABLE IF EXISTS kalkulation_katalog_staffelpreise;
ALTER TABLE kalkulation_katalog_artikel DROP COLUMN IF EXISTS matchcode;
ALTER TABLE kalkulation_katalog_artikel DROP COLUMN IF EXISTS warengruppe;
ALTER TABLE kalkulation_katalog_artikel DROP COLUMN IF EXISTS supplier_address_id;
ALTER TABLE kalkulation_katalog_artikel DROP COLUMN IF EXISTS supplier_name;

-- Rückbau LV-Vorlagen (LV als Vorlage speichern / Vorlagen verwalten): nicht mehr benötigte Tabelle entfernen
DROP TABLE IF EXISTS lv_vorlagen;

-- Aufmaß / Mengennachweis: Blätter je Projekt mit Zeilen, die auf LV-Positionen verweisen
CREATE TABLE IF NOT EXISTS lv_aufmasse (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  measured_on DATE NOT NULL DEFAULT CURRENT_DATE,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'entwurf' CHECK (status IN ('entwurf','geprueft')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lv_aufmasse_project ON lv_aufmasse(project_id);
CREATE TABLE IF NOT EXISTS lv_aufmass_positionen (
  id SERIAL PRIMARY KEY,
  aufmass_id INTEGER NOT NULL REFERENCES lv_aufmasse(id) ON DELETE CASCADE,
  lv_item_id INTEGER REFERENCES lv_items(id) ON DELETE SET NULL,
  position_label TEXT,
  description TEXT NOT NULL,
  formula TEXT,
  quantity NUMERIC(12,3) NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  unit TEXT NOT NULL DEFAULT '',
  note TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lv_aufmass_positionen_aufmass ON lv_aufmass_positionen(aufmass_id);
CREATE INDEX IF NOT EXISTS idx_lv_aufmass_positionen_item ON lv_aufmass_positionen(lv_item_id);
-- Erweiterung Mengennachweis: aktiver Mengennachweis, Formeln/Werte, Hilfswerte/Kommentarzeilen, negative Abzüge
ALTER TABLE lv_aufmasse ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE lv_aufmass_positionen ADD COLUMN IF NOT EXISTS formula_key TEXT;
ALTER TABLE lv_aufmass_positionen ADD COLUMN IF NOT EXISTS formula_values JSONB;
ALTER TABLE lv_aufmass_positionen ADD COLUMN IF NOT EXISTS reference_kind TEXT NOT NULL DEFAULT 'menge';
ALTER TABLE lv_aufmass_positionen DROP CONSTRAINT IF EXISTS lv_aufmass_positionen_quantity_check;
ALTER TABLE lv_aufmass_positionen DROP CONSTRAINT IF EXISTS lv_aufmass_positionen_reference_kind_check;
ALTER TABLE lv_aufmass_positionen ADD CONSTRAINT lv_aufmass_positionen_reference_kind_check
  CHECK (reference_kind IN ('menge','hilfswert','kommentar'));
-- Mengennachweiszusammenfassungen: mehrere Mengennachweise zu einer Zusammenfassung bündeln
CREATE TABLE IF NOT EXISTS lv_aufmass_summaries (
  id SERIAL PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  note TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lv_aufmass_summaries_project ON lv_aufmass_summaries(project_id);
CREATE TABLE IF NOT EXISTS lv_aufmass_summary_sheets (
  summary_id INTEGER NOT NULL REFERENCES lv_aufmass_summaries(id) ON DELETE CASCADE,
  aufmass_id INTEGER NOT NULL REFERENCES lv_aufmasse(id) ON DELETE CASCADE,
  PRIMARY KEY (summary_id, aufmass_id)
);

-- Nachträge sind Vorkalkulationen mit kind = 'nachtrag' (Aufbau wie Kalkulation, erscheinen bei Status auftrag_erhalten im Projekt)
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'kalkulation';
ALTER TABLE kalkulationen DROP CONSTRAINT IF EXISTS kalkulationen_kind_check;
ALTER TABLE kalkulationen ADD CONSTRAINT kalkulationen_kind_check CHECK (kind IN ('kalkulation','nachtrag'));
-- Anschreiben, Vorbemerkungen (vor LV), Nachbemerkungen (nach LV) und Zahlungsbedingungen je Vorkalkulation/Nachtrag
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS anschreiben TEXT;
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS vorbemerkungen TEXT;
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS nachbemerkungen TEXT;
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS payment_terms_type TEXT NOT NULL DEFAULT 'sofort_netto';
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS payment_terms_pct NUMERIC(6,2);
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS payment_terms_days INTEGER;
ALTER TABLE kalkulationen ADD COLUMN IF NOT EXISTS payment_terms_text TEXT;
-- Kopierte Nachtrags-Leistungsverzeichnisse im Projekt-LV (Herkunft: Nachtrag-Kalkulation)
ALTER TABLE lv_titles ADD COLUMN IF NOT EXISTS nachtrag_kalkulation_id INTEGER REFERENCES kalkulationen(id) ON DELETE SET NULL;
ALTER TABLE lv_items ADD COLUMN IF NOT EXISTS nachtrag_kalkulation_id INTEGER REFERENCES kalkulationen(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_lv_titles_nachtrag ON lv_titles(nachtrag_kalkulation_id);
CREATE INDEX IF NOT EXISTS idx_lv_items_nachtrag ON lv_items(nachtrag_kalkulation_id);

-- Änderungshistorie für LV und Kalkulation (wer, wann, was)
CREATE TABLE IF NOT EXISTS aenderungshistorie (
  id SERIAL PRIMARY KEY,
  bereich TEXT NOT NULL CHECK (bereich IN ('lv','kalkulation')),
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  kalkulation_id INTEGER REFERENCES kalkulationen(id) ON DELETE SET NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER,
  action TEXT NOT NULL,
  summary TEXT NOT NULL,
  details JSONB,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_aenderungshistorie_project ON aenderungshistorie(project_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_aenderungshistorie_kalk ON aenderungshistorie(kalkulation_id, created_at DESC);
`;

const COLORS = {
  admin: '#b45309',
  bauleiter: '#0e7490',
  mitarbeiter: '#2f855a',
};

async function seedDemoData(client) {
  const hash = (pw) => bcrypt.hash(pw, 10);
  const adminHash = await hash('Admin123!');
  const bauleiterHash = await hash('Bauleiter123!');
  const mitarbeiterHash = await hash('Mitarbeiter123!');

  const users = [
    ['Sebastian Abel', 'admin@galamanager.de', adminHash, 'admin', 40, '05154 123456', COLORS.admin],
    ['Lena Hoffmann', 'bauleiter@galamanager.de', bauleiterHash, 'bauleiter', 40, '05154 123457', '#0e7490'],
    ['Max Schulz', 'mitarbeiter@galamanager.de', mitarbeiterHash, 'mitarbeiter', 40, '05154 123458', '#2f855a'],
    ['Anna Weber', 'anna@galamanager.de', mitarbeiterHash, 'mitarbeiter', 35, '05154 123459', '#7c3aed'],
    ['Jonas Klein', 'jonas@galamanager.de', mitarbeiterHash, 'mitarbeiter', 40, '05154 123460', '#be123c'],
  ];
  const userIds = {};
  for (const u of users) {
    const r = await client.query(
      `INSERT INTO users (name, email, password_hash, role, weekly_hours, phone, color) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      u
    );
    userIds[u[1]] = r.rows[0].id;
  }
  const adminId = userIds['admin@galamanager.de'];
  const bauleiterId = userIds['bauleiter@galamanager.de'];

  const today = new Date();
  const monday = startOfWeek(today);
  const add = (n) => isoDate(addDays(monday, n));

  const projectRows = [
    ['GA-2026-014', 'Neugestaltung Stadtgarten', 'Stadtwerke Aerzen', 'Schlosspark 1, 31855 Aerzen', 'Komplette Neugestaltung des Stadtgartens mit neuen Wegen, Sitzmauern, Staudenbeeten und Bewässerung.', 'laufend', add(-14), add(30), 320, '#2f855a', adminId],
    ['GA-2026-018', 'Vorgarten Familie Müller', 'Familie Müller', 'Lindenweg 12, 31785 Hameln', 'Vorgarten neu anlegen: Pflasterarbeiten, Bepflanzung und Rasenfläche.', 'laufend', add(-7), add(10), 190, '#0e7490', bauleiterId],
    ['GA-2026-021', 'Gewerbegebiet Nord – Außenanlagen', 'Nordbau GmbH', 'Industriestraße 8, 31855 Aerzen', 'Außenanlagen inkl. Parkplätze, Grünstreifen und Beleuchtung für neues Gewerbegebiet.', 'geplant', add(7), add(60), 480, '#b45309', adminId],
    ['GA-2026-011', 'Pflegeauftrag Wohnanlage Sonnenhof', 'Wohnbau Sonnenhof eG', 'Am Sonnenhof 3, 31840 Hessisch Oldendorf', 'Laufende Grünpflege: Rasen mähen, Hecken schneiden, Beete pflegen.', 'laufend', add(-30), add(120), 260, '#7c3aed', adminId],
    ['GA-2026-007', 'Dachbegrünung Kita Regenbogen', 'Stadt Aerzen', 'Schulstraße 5, 31855 Aerzen', 'Extensive Dachbegrünung mit Sedum-Pflanzen und Substrataufbau.', 'abgeschlossen', add(-60), add(-21), 80, '#be123c', bauleiterId],
  ];
  const projectIds = [];
  for (const p of projectRows) {
    const r = await client.query(
      `INSERT INTO projects (project_number, name, client, address, description, status, start_date, end_date, planned_hours, color, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      p
    );
    projectIds.push(r.rows[0].id);
  }

  // Deterministischer Zufall, damit die Demo-Daten stabil sind
  let seed = 42;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };

  const workerIds = [bauleiterId, userIds['mitarbeiter@galamanager.de'], userIds['anna@galamanager.de'], userIds['jonas@galamanager.de']];
  const activities = ['Pflasterarbeiten', 'Bepflanzung', 'Erdarbeiten', 'Rasen mähen', 'Heckenschnitt', 'Baustellenvorbereitung', 'Bewässerung montieren', 'Mauerarbeiten'];

  // Zeiten: letzte 3 Wochen + laufende Woche (bis heute)
  for (let week = -3; week <= 0; week++) {
    const weekMonday = addDays(monday, week * 7);
    for (let w = 0; w < workerIds.length; w++) {
      const uid = workerIds[w];
      for (let day = 0; day < 5; day++) {
        const date = addDays(weekMonday, day);
        if (date > today) continue;

        // Laufende Projekte: Stadtgarten (0), Vorgarten (1), Pflege (3)
        // In Woche -3 arbeiteten Anna und Jonas am inzwischen abgeschlossenen Projekt (4).
        let projectId;
        if (week === -3 && (w === 2 || w === 3)) {
          projectId = projectIds[4];
        } else {
          projectId = [projectIds[0], projectIds[1], projectIds[3]][(w + day + (week + 4)) % 3];
        }
        const isToday = isoDate(date) === isoDate(today);
        const isYesterday = isoDate(date) === isoDate(addDays(today, -1));

        let status = 'genehmigt';
        let reviewedBy = adminId;
        let reviewNote = null;
        if (isToday) {
          status = 'eingereicht';
          reviewedBy = null;
        } else if (isYesterday && w % 2 === 1) {
          status = 'eingereicht';
          reviewedBy = null;
        } else if (week === -2 && day === 2 && w === 2) {
          status = 'abgelehnt';
          reviewNote = 'Bitte Projekt und Tätigkeit prüfen.';
        }

        const startHour = 7 + (rnd() > 0.5 ? 0 : 0.5);
        const breakMin = 30;
        let hours = 8 + (rnd() > 0.6 ? 0.5 : rnd() > 0.3 ? 0 : -0.5);
        if (status === 'abgelehnt') hours = 6.5;
        const sh = Math.floor(startHour);
        const sm = startHour % 1 ? '30' : '00';
        const endMinutes = Math.round(startHour * 60 + hours * 60 + breakMin);
        const eh = Math.floor(endMinutes / 60);
        const em = String(endMinutes % 60).padStart(2, '0');

        await client.query(
          `INSERT INTO time_entries (user_id, project_id, date, start_time, end_time, break_minutes, hours, activity, note, status, review_note, reviewed_by, reviewed_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [
            uid,
            projectId,
            isoDate(date),
            `${String(sh).padStart(2, '0')}:${sm}`,
            `${String(eh).padStart(2, '0')}:${em}`,
            breakMin,
            hours,
            activities[(w + day + (week + 4)) % activities.length],
            null,
            status,
            reviewNote,
            reviewedBy,
            reviewedBy ? new Date() : null,
          ]
        );
      }
    }
  }

  // Planung: aktuelle Woche Mo–Fr + nächste Woche Mo–Mi
  const planningWeeks = [0, 1];
  for (const week of planningWeeks) {
    const weekMonday = addDays(monday, week * 7);
    const lastDay = week === 0 ? 4 : 2;
    for (let w = 0; w < workerIds.length; w++) {
      const uid = workerIds[w];
      for (let day = 0; day <= lastDay; day++) {
        const date = addDays(weekMonday, day);
        const projectIdx = (w * 2 + day + (week === 0 ? 0 : 1)) % 4;
        await client.query(
          `INSERT INTO planning (project_id, user_id, date, start_time, end_time, note, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [projectIds[projectIdx], uid, isoDate(date), '07:00', '16:00', null, bauleiterId]
        );
      }
    }
  }

  // Leistungsverzeichnis (Demo) für die ersten Projekte
  const lvDemo = [
    {
      project: projectIds[0],
      titles: [
        {
          no: '01',
          name: 'Erdarbeiten',
          items: [
            ['01.01', 'Oberboden abtragen und seitlich lagern', 250, 'm³'],
            ['01.02', 'Boden liefern und profilgerecht einbauen', 120, 'm³'],
          ],
        },
        {
          no: '02',
          name: 'Pflasterarbeiten',
          items: [
            ['02.01', 'Pflasterfläche aus Betonstein herstellen', 480, 'm²'],
            ['02.02', 'Beton-Randsteine setzen', 180, 'lfm'],
          ],
        },
        {
          no: '03',
          name: 'Bepflanzung',
          items: [
            ['03.01', 'Staudenbeete anlegen und bepflanzen', 120, 'm²'],
            ['03.02', 'Laubbäume pflanzen inkl. Pfahlgerüst', 8, 'Stück'],
          ],
        },
      ],
    },
    {
      project: projectIds[1],
      titles: [
        {
          no: '01',
          name: 'Pflasterarbeiten',
          items: [
            ['01.01', 'Verbundpflaster verlegen', 65, 'm²'],
            ['01.02', 'Sockelsteine setzen', 28, 'lfm'],
          ],
        },
        {
          no: '02',
          name: 'Bepflanzung',
          items: [['02.01', 'Rollrasen liefern und verlegen', 40, 'm²']],
        },
      ],
    },
  ];
  for (const lv of lvDemo) {
    let tOrder = 0;
    for (const t of lv.titles) {
      tOrder += 1;
      const tr = await client.query(
        `INSERT INTO lv_titles (project_id, title_no, name, sort_order) VALUES ($1,$2,$3,$4) RETURNING id`,
        [lv.project, t.no, t.name, tOrder]
      );
      let iOrder = 0;
      for (const it of t.items) {
        iOrder += 1;
        await client.query(
          `INSERT INTO lv_items (title_id, position_no, description, quantity, unit, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [tr.rows[0].id, it[0], it[1], it[2], it[3], iOrder]
        );
      }
    }
  }

  // Materiallisten (Demo)
  const materialDemo = [
    [projectIds[0], 'Beton-Verbundpflaster „Nevada“', 480, 'm²', 'Farbe Anthrazit, 8 cm'],
    [projectIds[0], 'Beton-Randsteine 8/20', 180, 'lfm', null],
    [projectIds[0], 'Staudenmischung „Sonnig“', 120, 'm²', null],
    [projectIds[1], 'Verbundpflaster „Terra“', 65, 'm²', null],
    [projectIds[1], 'Rollrasen', 40, 'm²', null],
    [projectIds[3], 'Rindenmulch', 12, 'm³', null],
  ];
  for (const m of materialDemo) {
    await client.query(
      `INSERT INTO materials (project_id, name, quantity, unit, note, created_by) VALUES ($1,$2,$3,$4,$5,$6)`,
      [...m, bauleiterId]
    );
  }

  // Lagermaterial (Demo-Bestand der Firma)
  const stockDemo = [
    ['Beton-Verbundpflaster „Nevada“ anthrazit', 'm²', 480, '8 cm, für Hof- und Wegeflächen'],
    ['Beton-Randsteine 8/20', 'lfm', 260, null],
    ['Rollrasen', 'm²', 600, 'Verlegung innerhalb 24 h'],
    ['Rindenmulch', 'm³', 35, null],
    ['Staudenmischung „Sonnig“', 'm²', 150, null],
    ['Pflanzenerde', 'm³', 40, null],
    ['Splitt 0/32', 't', 60, null],
  ];
  for (const s of stockDemo) {
    await client.query('INSERT INTO stock_items (name, unit, stock, note) VALUES ($1,$2,$3,$4)', s);
  }

  // Adressen (Demo): Kunden und Lieferanten
  const addressDemo = [
    ['kunde', 'Stadtwerke Aerzen', 'Herr Timo Brandt', 'Schlosspark 1', '31855', 'Aerzen', '05154 9001-0', 'kontakt@stadtwerke-aerzen.de', 'Auftraggeber Stadtgarten'],
    ['kunde', 'Familie Müller', 'Frau Sabine Müller', 'Lindenweg 12', '31785', 'Hameln', '05151 23456', 'familie.mueller@example.de', null],
    ['lieferant', 'Baustoffhandel Weser GmbH', 'Herr Markus Engel', 'Hafenstraße 14', '31785', 'Hameln', '05151 7788-0', 'verkauf@baustoff-weser.de', 'Pflaster, Randsteine, Splitt – Lieferung frei Baustelle'],
    ['lieferant', 'Staudengärtnerei Grüner Winkel', 'Frau Eva Sommer', 'Am Mühlenbach 3', '31840', 'Hessisch Oldendorf', '05152 3344', 'info@gruener-winkel.de', 'Stauden, Gräser, Gehölze'],
    ['lieferant', 'Containerdienst Nord', 'Herr Jan Peters', 'Industriering 9', '31855', 'Aerzen', '05154 6677', 'disposition@container-nord.de', 'Absetzcontainer für Entsorgung'],
  ];
  for (const a of addressDemo) {
    await client.query(
      `INSERT INTO addresses (type, name, contact_name, street, zip, city, phone, email, note, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [...a, bauleiterId]
    );
  }

  // Geräte (Demo): Geräte mit Zeitwert und Kleingeräte (pauschal)
  const deviceDemo = [
    ['Minibagger 1,8 t', 'geraet', 45, 'mit Tieflöffel und Grabenräumlöffel'],
    ['Rasenmäher Großfläche', 'geraet', 28, 'Aufsitzmäher, 120 cm Schnittbreite'],
    ['Rüttelplatte', 'geraet', 12, '90 kg, für Pflasterarbeiten'],
    ['Motorheckenschere', 'kleingeraet', null, 'Akku, 60 cm Schwert'],
    ['Hochentaster', 'kleingeraet', null, 'Akku, für Baumpflege'],
    ['Kettensäge', 'kleingeraet', null, null],
    ['Rasenkantenstecher', 'kleingeraet', null, 'pauschal'],
  ];
  const deviceIds = {};
  for (const d of deviceDemo) {
    const r = await client.query(
      `INSERT INTO devices (name, kind, hourly_rate, note, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [...d, bauleiterId]
    );
    deviceIds[d[0]] = r.rows[0].id;
  }
  const projectDeviceDemo = [
    [projectIds[0], 'Minibagger 1,8 t', 'Aushub Pflasterfläche', 8],
    [projectIds[0], 'Rüttelplatte', null, 6],
    [projectIds[1], 'Rasenmäher Großfläche', null, 5],
    [projectIds[1], 'Motorheckenschere', null, null],
  ];
  for (const [projectId, name, note, hours] of projectDeviceDemo) {
    await client.query(
      `INSERT INTO project_devices (project_id, device_id, booked_on, hours, note, created_by)
       VALUES ($1,$2,CURRENT_DATE,$3,$4,$5)`,
      [projectId, deviceIds[name], hours, note, bauleiterId]
    );
  }

  // Bundesweite Feiertage für Vorjahr, aktuelles Jahr und Folgejahr
  const currentYear = new Date().getFullYear();
  const nationalHolidays = [
    ['01-01', 'Neujahr'],
    ['05-01', 'Tag der Arbeit'],
    ['10-03', 'Tag der Deutschen Einheit'],
    ['12-25', '1. Weihnachtstag'],
    ['12-26', '2. Weihnachtstag'],
  ];
  for (const year of [currentYear - 1, currentYear, currentYear + 1]) {
    for (const [monthDay, name] of nationalHolidays) {
      await client.query(
        `INSERT INTO holidays (date, name, created_by) VALUES ($1,$2,$3) ON CONFLICT (date) DO NOTHING`,
        [`${year}-${monthDay}`, name, adminId]
      );
    }
  }

  console.log('Demo-Daten wurden angelegt.');
}

// Stammdaten der Kalkulation (Lohn, Material, Gerät, Pflanze, Fremdunternehmer, Sonstiges) einmalig mit Beispielwerten füllen
async function seedKalkulationStammdaten(client) {
  const { rows } = await client.query('SELECT COUNT(*) AS c FROM kalkulation_stammdaten');
  if (Number(rows[0].c) > 0) return;
  const entries = [
    ['lohn', 'Facharbeiter GaLaBau', 'h', 32.0, 'Geselle / Fachkraft'],
    ['lohn', 'Helfer', 'h', 22.0, 'Helfer / Anlernkraft'],
    ['lohn', 'Vorarbeiter', 'h', 38.0, 'Kolonnenführer / Vorarbeiter'],
    ['material', 'Pflastersteine Beton', 'm²', 28.5, 'Standardformat, inkl. Bettung'],
    ['material', 'Splitt 0/32', 't', 32.0, 'Tragschicht / Fugenmaterial'],
    ['material', 'Zement', 'Sack', 6.5, '25 kg'],
    ['material', 'Beton-Randsteine', 'lfm', 12.8, 'gerade Ausführung'],
    ['geraet', 'Minibagger 2 t', 'h', 38.0, 'inkl. Betriebsstoffe'],
    ['geraet', 'Rüttelplatte', 'h', 9.5, 'inkl. Betriebsstoffe'],
    ['geraet', 'Radlader', 'h', 45.0, 'inkl. Betriebsstoffe'],
    ['pflanze', 'Hainbuche Heister', 'Stück', 45.0, 'Höhe 125–150 cm, Ballen'],
    ['pflanze', 'Stauden-Mix', 'Stück', 4.2, 'Topfware, Mischung'],
    ['pflanze', 'Rollrasen', 'm²', 6.8, 'inkl. Verlegung nicht enthalten'],
    ['fremdunternehmer', 'Erdarbeiten Subunternehmer', 'h', 55.0, 'Maschine und Fahrer'],
    ['fremdunternehmer', 'Pflasterarbeiten Subunternehmer', 'm²', 24.0, 'Verlegung durch Nachunternehmer'],
    ['entsorgung', 'Entsorgung Bauschutt', 'm³', 35.0, 'inkl. Container'],
    ['sonstiges', 'Baustelle einrichten', 'pauschal', 450.0, 'Beschilderung, Absicherung'],
    ['sonstiges', 'Kleinmaterial', 'pauschal', 1.0, 'Schrauben, Kleber, Verbrauchsmaterial'],
  ];
  let sortOrder = 0;
  for (const [category, name, unit, price, note] of entries) {
    sortOrder += 1;
    await client.query(
      'INSERT INTO kalkulation_stammdaten (category, name, unit, unit_price, note, sort_order) VALUES ($1,$2,$3,$4,$5,$6)',
      [category, name, unit, price, note, sortOrder]
    );
  }
  console.log('Kalkulations-Stammdaten wurden angelegt.');
}

// Nachrüstung: Bestandteile wurden bisher als Gesamtmengen der Position erfasst. Für die Umstellung auf
// (Mengenansatz je Einheit der LV-Position) werden vorhandene Mengen einmalig durch die Positionsmenge
// geteilt, damit die bisherigen Positionspreise erhalten bleiben.
async function migrateComponentBasis(client) {
  const rows = (await client.query('SELECT id FROM kalkulationen WHERE component_basis IS NULL')).rows;
  for (const row of rows) {
    await client.query(
      `UPDATE kalkulation_components c
          SET quantity = ROUND(c.quantity / p.quantity, 2)
         FROM kalkulation_positions p
        WHERE c.position_id = p.id AND p.kalkulation_id = $1 AND p.quantity > 0`,
      [row.id]
    );
    await client.query("UPDATE kalkulationen SET component_basis = 'einheit' WHERE id = $1", [row.id]);
  }
}

// Nachrüstung: vorhandene Vorkalkulationen erhalten einen Kalkulationsansatz (bisherige Zuschläge
// werden als BGK je Kostenart im Verfahren Zuschlagskalkulation 1 / ungleichbelastend übernommen).
async function migrateKalkulationAnsatz(client) {
  const rows = (await client.query('SELECT * FROM kalkulationen WHERE ansatz IS NULL')).rows;
  for (const row of rows) {
    const a = defaultAnsatz('zuschlag1');
    a.distribution = 'ungleich';
    a.bgk = {
      lohn_geraete: 0,
      lohn_rest: Number(row.surcharge_lohn) || 0,
      geraet: Number(row.surcharge_geraet) || 0,
      material: Number(row.surcharge_material) || 0,
      sonstiges: Number(row.surcharge_sonstiges) || 0,
      pflanze: Number(row.surcharge_pflanze) || 0,
      entsorgung: 0,
      fremdunternehmer: Number(row.surcharge_fremdunternehmer) || 0,
    };
    a.agk = Object.fromEntries(KALK_CATEGORY_KEYS.map((k) => [k, 0]));
    a.wug = Object.fromEntries(KALK_CATEGORY_KEYS.map((k) => [k, 0]));
    a.agk_pct = 0;
    a.wug_pct = 0;
    a.fixkosten_pct_umsatz = 0;
    a.soll_db_std = 0;
    a.ziel_db_std = 0;
    await client.query('UPDATE kalkulationen SET ansatz = $1::jsonb WHERE id = $2', [JSON.stringify(a), row.id]);
  }
  // Bisherige Entsorgungs-Stammdaten in die Kostenart Entsorgung umbuchen (nur Beispiel-Stammdaten)
  await client.query(
    "UPDATE kalkulation_stammdaten SET category = 'entsorgung' WHERE name = 'Entsorgung Bauschutt' AND category = 'sonstiges' AND created_by IS NULL"
  );
}

// Arbeitsbereich als Kalkulationsgrundlage einmalig anlegen
async function seedKalkulationArbeitsbereiche(client) {
  const { rows } = await client.query('SELECT COUNT(*)::int AS c FROM kalkulation_arbeitsbereiche');
  if (Number(rows[0].c) > 0) return;
  await client.query(
    `INSERT INTO kalkulation_arbeitsbereiche (number, name, method, distribution, settings)
     VALUES ('AB-01', 'GaLaBau', 'zuschlag1', 'ungleich', $1::jsonb)`,
    [JSON.stringify(defaultAnsatz('zuschlag1'))]
  );
  console.log('Arbeitsbereich AB-01 (GaLaBau) wurde angelegt.');
}

// Bisherige manuell gepflegte Nachträge (Tabelle lv_nachtraege) in kalkulierte Nachträge (kalkulationen mit kind = 'nachtrag') übernehmen
async function migrateLegacyNachtraege(client) {
  const legacy = (await client.query("SELECT to_regclass('public.lv_nachtraege') AS t")).rows[0]?.t;
  if (!legacy) return;
  const rows = (await client.query('SELECT * FROM lv_nachtraege ORDER BY id')).rows;
  if (rows.length === 0) {
    await client.query('DROP TABLE IF EXISTS lv_nachtraege');
    return;
  }
  const statusMap = {
    entwurf: 'angebot_in_bearbeitung',
    eingereicht: 'angebot_abgegeben',
    beauftragt: 'auftrag_erhalten',
    abgelehnt: 'auftrag_nicht_erhalten',
  };
  await client.query('BEGIN');
  try {
    const yearRes = await client.query("SELECT EXTRACT(YEAR FROM (now() AT TIME ZONE 'Europe/Berlin'))::int AS year");
    const year = Number(yearRes.rows[0].year);
    for (const n of rows) {
      const prefix = `N-${year}-`;
      const existingNumbers = (
        await client.query('SELECT kalkulation_number FROM kalkulationen WHERE kalkulation_number LIKE $1', [`${prefix}%`])
      ).rows;
      let max = 0;
      for (const r of existingNumbers) {
        const seq = parseInt(String(r.kalkulation_number).slice(prefix.length), 10);
        if (Number.isFinite(seq)) max = Math.max(max, seq);
      }
      const number = `${prefix}${String(max + 1).padStart(3, '0')}`;
      const status = statusMap[n.status] || 'angebot_in_bearbeitung';
      const project = (await client.query('SELECT client, address, name FROM projects WHERE id = $1', [n.project_id]))
        .rows[0];
      const noteParts = [
        n.decision_note,
        `Aus bisherigem Nachtrag ${n.number || ''} übernommen`.replace(/\s+/g, ' ').trim(),
      ].filter(Boolean);
      const kalkRes = await client.query(
        `INSERT INTO kalkulationen (
           kalkulation_number, title, client_name, site_address, description, note, status, kind,
           project_id, auftrag_datum, vat_rate, ansatz, component_basis, created_by, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'nachtrag',$8,$9,19,$10::jsonb,'einheit',$11,$12,$12)
         RETURNING id`,
        [
          number,
          n.title,
          project?.client || null,
          project?.address || null,
          n.reason || null,
          noteParts.join(' · ') || null,
          status,
          n.project_id,
          status === 'auftrag_erhalten' ? n.decided_on : null,
          JSON.stringify(defaultAnsatz('zuschlag1')),
          n.created_by || null,
          n.created_at || new Date(),
        ]
      );
      const kalkId = kalkRes.rows[0].id;
      const titleRes = await client.query(
        `INSERT INTO kalkulation_titles (kalkulation_id, parent_id, kind, title_no, name, sort_order)
         VALUES ($1, NULL, 'titel', '01', 'Nachtragspositionen', 1) RETURNING id`,
        [kalkId]
      );
      await client.query(
        `INSERT INTO kalkulation_positions (
           kalkulation_id, title_id, position_no, short_text, description, quantity, unit, position_type, sort_order, price_override)
         VALUES ($1,$2,'01.0010',$3,$4,$5,$6,'normal',1,$7)`,
        [
          kalkId,
          titleRes.rows[0].id,
          n.title,
          n.reason || n.title,
          Number(n.quantity) || 0,
          n.unit || '',
          n.unit_price === null || n.unit_price === undefined ? null : Number(n.unit_price),
        ]
      );
    }
    await client.query('DROP TABLE IF EXISTS lv_nachtraege');
    await client.query('COMMIT');
    console.log('Bisherige Nachträge in kalkulierte Nachträge übernommen.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  }
}

// Frühere flache Kalkulationspositionen (kalkulation_items) in das LV der Vorkalkulation übernehmen
// (je Position ein Bestandteil mit denselben Mengen/Preisen). Die alte Tabelle bleibt leer zurück.
async function migrateLegacyKalkulationItems(client) {
  const legacy = (await client.query("SELECT to_regclass('public.kalkulation_items') AS t")).rows[0]?.t;
  if (!legacy) return;
  const oldRows = (await client.query('SELECT * FROM kalkulation_items ORDER BY kalkulation_id, sort_order, id')).rows;
  if (oldRows.length === 0) return;
  const groups = new Map();
  for (const r of oldRows) {
    if (!groups.has(r.kalkulation_id)) groups.set(r.kalkulation_id, []);
    groups.get(r.kalkulation_id).push(r);
  }
  await client.query('BEGIN');
  try {
    for (const [kalkId, items] of groups) {
      const hasNew = await client.query('SELECT 1 FROM kalkulation_positions WHERE kalkulation_id = $1 LIMIT 1', [
        kalkId,
      ]);
      const kalkExists = await client.query('SELECT 1 FROM kalkulationen WHERE id = $1', [kalkId]);
      if (hasNew.rowCount > 0 || kalkExists.rowCount === 0) continue;
      const titleRes = await client.query(
        `INSERT INTO kalkulation_titles (kalkulation_id, parent_id, kind, title_no, name, sort_order)
         VALUES ($1, NULL, 'los', '01', 'Leistungsverzeichnis', 1) RETURNING id`,
        [kalkId]
      );
      const titleId = titleRes.rows[0].id;
      let order = 0;
      for (const it of items) {
        order += 1;
        const posRes = await client.query(
          `INSERT INTO kalkulation_positions (
             kalkulation_id, title_id, position_no, short_text, description, quantity, unit, position_type, sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'normal',$8) RETURNING id`,
          [kalkId, titleId, String(order).padStart(4, '0'), it.description, it.description, it.quantity, it.unit, order]
        );
        // Menge je Einheit der LV-Position = 1 (alte Zeile war eine Position mit Gesamtmenge it.quantity)
        await client.query(
          `INSERT INTO kalkulation_components (
             position_id, category, stammdaten_id, description, quantity, unit, unit_cost, sort_order)
           VALUES ($1,$2,$3,$4,1,$5,$6,1)`,
          [posRes.rows[0].id, it.category, it.stammdaten_id, it.description, it.unit, it.unit_cost]
        );
      }
      await client.query("UPDATE kalkulationen SET component_basis = 'einheit' WHERE id = $1", [kalkId]);
    }
    await client.query('DELETE FROM kalkulation_items WHERE kalkulation_id = ANY($1::int[])', [
      [...groups.keys()],
    ]);
    await client.query('COMMIT');
    console.log('Alte Kalkulationspositionen in die LV-Struktur übernommen.');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  }
}

export async function initDb() {
  const client = await pool.connect();
  try {
    await client.query(SCHEMA);
    await migrateLegacyNachtraege(client);
    await ensureCommissionedNachtragLv(client);
    await migrateLegacyKalkulationItems(client);
    await migrateComponentBasis(client);
    await migrateKalkulationAnsatz(client);
    const { rows } = await client.query('SELECT COUNT(*) AS c FROM users');
    if (rows[0].c === 0) {
      await client.query('BEGIN');
      try {
        await seedDemoData(client);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      }
    }
    await seedKalkulationStammdaten(client);
    await seedKalkulationArbeitsbereiche(client);
  } finally {
    client.release();
  }
}
