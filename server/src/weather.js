import { pool } from './db.js';
import { HttpError } from './utils.js';

// Wetterdaten kommen von Open-Meteo (kostenlos, ohne API-Schlüssel) und werden
// je Standort und Tag in der Datenbank zwischengespeichert.
const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
const DEFAULT_LOCATION = {
  name: process.env.WEATHER_DEFAULT_NAME || 'Hameln',
  latitude: Number(process.env.WEATHER_DEFAULT_LAT) || 52.067,
  longitude: Number(process.env.WEATHER_DEFAULT_LON) || 9.356,
};
const CACHE_TTL_MS = (Number(process.env.WEATHER_CACHE_MINUTES) || 30) * 60 * 1000;
const REQUEST_TIMEOUT_MS = 6000;

// Wetterlage (WMO-Code) auf Deutsch
const WEATHER_LABELS = {
  0: 'Klar',
  1: 'Überwiegend klar',
  2: 'Teils bewölkt',
  3: 'Bedeckt',
  45: 'Nebel',
  48: 'Nebel mit Reif',
  51: 'Leichter Nieselregen',
  53: 'Nieselregen',
  55: 'Starker Nieselregen',
  56: 'Gefrierender Nieselregen',
  57: 'Starker gefrierender Nieselregen',
  61: 'Leichter Regen',
  63: 'Regen',
  65: 'Starker Regen',
  66: 'Gefrierender Regen',
  67: 'Starker gefrierender Regen',
  71: 'Leichter Schneefall',
  73: 'Schneefall',
  75: 'Starker Schneefall',
  77: 'Schneegriesel',
  80: 'Leichte Regenschauer',
  81: 'Regenschauer',
  82: 'Starke Regenschauer',
  85: 'Leichte Schneeschauer',
  86: 'Starke Schneeschauer',
  95: 'Gewitter',
  96: 'Gewitter mit leichtem Hagel',
  99: 'Gewitter mit starkem Hagel',
};

// Ortsname aus der Adresse (letzter Teil nach dem Komma, ohne PLZ), z. B. „31840 Hessisch Oldendorf“ → „Hessisch Oldendorf“
export function cityFromAddress(address) {
  const parts = String(address || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return '';
  const last = parts[parts.length - 1];
  return last.replace(/^\d{4,5}\s*/, '').trim() || last;
}

export function weatherLabel(code) {
  return WEATHER_LABELS[code] || 'Unbekannt';
}

function todayInBerlin() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
}

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Wetterdienst antwortet mit HTTP ${res.status}`);
  return res.json();
}

const geoCache = new Map();

// Ort in Koordinaten auflösen (Open-Meteo Geocoding, im Speicher zwischengespeichert)
async function geocode(city) {
  if (!city) return null;
  const key = city.toLowerCase();
  if (geoCache.has(key)) return geoCache.get(key);
  try {
    const url = `${GEO_URL}?${new URLSearchParams({ name: city, count: '1', language: 'de', format: 'json' })}`;
    const data = await fetchJson(url);
    const r = data?.results?.[0];
    if (r && Number.isFinite(r.latitude) && Number.isFinite(r.longitude)) {
      const geo = { name: r.name || city, latitude: r.latitude, longitude: r.longitude, fallback: false };
      geoCache.set(key, geo);
      return geo;
    }
  } catch {
    // Netzwerkfehler → Fallback-Standort wird vom Aufrufer gesetzt
  }
  return null;
}

function toNum(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

// Tagesprognose für heute abrufen
async function fetchForecast(geo) {
  const params = new URLSearchParams({
    latitude: String(geo.latitude),
    longitude: String(geo.longitude),
    current: 'temperature_2m,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max',
    timezone: 'Europe/Berlin',
    forecast_days: '1',
  });
  const data = await fetchJson(`${FORECAST_URL}?${params}`);
  const day = data?.daily;
  const cur = data?.current;
  if (!day || !Array.isArray(day.time) || !day.time[0] || !cur) {
    throw new Error('Ungültige Wetterdaten erhalten.');
  }
  const code = toNum(day.weather_code?.[0]) ?? toNum(cur.weather_code);
  return {
    date: day.time[0],
    weather_code: code,
    weather_label: weatherLabel(code),
    temperature: toNum(cur.temperature_2m),
    temperature_min: toNum(day.temperature_2m_min?.[0]),
    temperature_max: toNum(day.temperature_2m_max?.[0]),
    precipitation: toNum(day.precipitation_sum?.[0]),
    precipitation_probability: toNum(day.precipitation_probability_max?.[0]),
  };
}

// Tagesdaten (ohne aktuellen Messwert) für einen bestimmten Tag aus der Vorhersage (bis ca. 92 Tage zurück / 16 Tage voraus)
async function fetchDailyForecast(geo, date) {
  const params = new URLSearchParams({
    latitude: String(geo.latitude),
    longitude: String(geo.longitude),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max',
    timezone: 'Europe/Berlin',
    start_date: date,
    end_date: date,
  });
  const data = await fetchJson(`${FORECAST_URL}?${params}`);
  const day = data?.daily;
  const code = toNum(day?.weather_code?.[0]);
  if (!day || !Array.isArray(day.time) || day.time[0] !== date || code === null) {
    throw new Error('Ungültige Wetterdaten erhalten.');
  }
  return {
    date,
    weather_code: code,
    weather_label: weatherLabel(code),
    temperature: null,
    temperature_min: toNum(day.temperature_2m_min?.[0]),
    temperature_max: toNum(day.temperature_2m_max?.[0]),
    precipitation: toNum(day.precipitation_sum?.[0]),
    precipitation_probability: toNum(day.precipitation_probability_max?.[0]),
  };
}

// Historische Tagesdaten für vergangene Tage (Open-Meteo Archiv)
async function fetchArchiveDay(geo, date) {
  const params = new URLSearchParams({
    latitude: String(geo.latitude),
    longitude: String(geo.longitude),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum',
    timezone: 'Europe/Berlin',
    start_date: date,
    end_date: date,
  });
  const data = await fetchJson(`${ARCHIVE_URL}?${params}`);
  const day = data?.daily;
  const code = toNum(day?.weather_code?.[0]);
  if (!day || !Array.isArray(day.time) || day.time[0] !== date || code === null) {
    throw new Error('Ungültige Wetterdaten erhalten.');
  }
  return {
    date,
    weather_code: code,
    weather_label: weatherLabel(code),
    temperature: null,
    temperature_min: toNum(day.temperature_2m_min?.[0]),
    temperature_max: toNum(day.temperature_2m_max?.[0]),
    precipitation: toNum(day.precipitation_sum?.[0]),
    precipitation_probability: null,
  };
}

/**
 * Tageswetter für ein Projekt an einem bestimmten Tag (z. B. für das Bautagebuch-PDF).
 * Nutzt den Tages-Cache; sonst Open-Meteo-Vorhersage (auch für einzelne vergangene/künftige Tage)
 * bzw. für ältere vergangene Tage das Open-Meteo-Archiv. Gibt `null` zurück, wenn keine Daten verfügbar sind.
 */
export async function getProjectWeatherForDate(project, date) {
  const city = cityFromAddress(project.address);
  const locationKey = city ? city.toLowerCase() : 'standard';
  const today = todayInBerlin();

  const cached = (
    await pool.query('SELECT payload, fetched_at FROM weather_cache WHERE location_key = $1 AND date = $2', [
      locationKey,
      date,
    ])
  ).rows[0];

  if (cached) {
    const age = Date.now() - new Date(cached.fetched_at).getTime();
    // Heutigen Tag nur kurz cachen (wie die Wetterkarte), vergangene Tage dauerhaft aus dem Cache liefern
    if (age >= 0 && (date !== today || age < CACHE_TTL_MS)) {
      return { ...cached.payload, cached: true };
    }
  }

  try {
    const geo = (await geocode(city)) || { ...DEFAULT_LOCATION, fallback: true };
    let day;
    try {
      day = await fetchDailyForecast(geo, date);
    } catch (err) {
      if (date < today) day = await fetchArchiveDay(geo, date);
      else throw err;
    }
    const payload = {
      ...day,
      location: geo.name,
      fallback_location: Boolean(geo.fallback),
      latitude: geo.latitude,
      longitude: geo.longitude,
      source: 'Open-Meteo',
      fetched_at: new Date().toISOString(),
    };
    await pool.query(
      `INSERT INTO weather_cache (location_key, date, payload, fetched_at)
       VALUES ($1, $2, $3::jsonb, now())
       ON CONFLICT (location_key, date) DO UPDATE SET payload = EXCLUDED.payload, fetched_at = now()`,
      [locationKey, date, JSON.stringify(payload)]
    );
    return { ...payload, cached: false };
  } catch (err) {
    if (cached) return { ...cached.payload, cached: true, stale: true };
    console.error(`Wetterdaten für ${date} nicht verfügbar:`, err.message);
    return null;
  }
}

/**
 * Tageswetter für ein Projekt (Standort aus der Baustellenadresse).
 * Frische Cache-Treffer (< 30 Min.) werden direkt geliefert; sonst wird neu geladen.
 * Ist der Wetterdienst nicht erreichbar, wird – falls vorhanden – der heutige Cache-Stand genutzt.
 */
export async function getProjectWeather(project) {
  const city = cityFromAddress(project.address);
  const locationKey = city ? city.toLowerCase() : 'standard';
  const today = todayInBerlin();

  const cached = (
    await pool.query('SELECT payload, fetched_at FROM weather_cache WHERE location_key = $1 AND date = $2', [
      locationKey,
      today,
    ])
  ).rows[0];

  if (cached) {
    const age = Date.now() - new Date(cached.fetched_at).getTime();
    if (age >= 0 && age < CACHE_TTL_MS) {
      return { ...cached.payload, cached: true };
    }
  }

  try {
    // Ohne (gefundene) Ortsangabe: Standardregion des Betriebs (Standard: Hameln) verwenden
    const geo = (await geocode(city)) || { ...DEFAULT_LOCATION, fallback: true };
    const forecast = await fetchForecast(geo);
    const payload = {
      ...forecast,
      location: geo.name,
      fallback_location: Boolean(geo.fallback),
      latitude: geo.latitude,
      longitude: geo.longitude,
      source: 'Open-Meteo',
      fetched_at: new Date().toISOString(),
    };
    await pool.query(
      `INSERT INTO weather_cache (location_key, date, payload, fetched_at)
       VALUES ($1, $2, $3::jsonb, now())
       ON CONFLICT (location_key, date) DO UPDATE SET payload = EXCLUDED.payload, fetched_at = now()`,
      [locationKey, today, JSON.stringify(payload)]
    );
    // Alte Einträge gelegentlich aufräumen (best effort)
    pool.query("DELETE FROM weather_cache WHERE date < CURRENT_DATE - 14").catch(() => {});
    return { ...payload, cached: false };
  } catch (err) {
    if (cached) return { ...cached.payload, cached: true, stale: true };
    console.error('Wetterdienst nicht erreichbar:', err.message);
    throw new HttpError(503, 'Wetterdaten sind aktuell nicht verfügbar. Bitte später erneut versuchen.');
  }
}
