import { useEffect, useState } from 'react';
import {
  MapPin,
  Sun,
  CloudSun,
  Cloud,
  CloudFog,
  CloudRain,
  CloudSnow,
  CloudLightning,
  Droplets,
  Thermometer,
  LoaderCircle,
  RefreshCw,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { fmtDateLong, fmtNum } from '../lib/format.js';

// WMO-Wettercodes → Symbol
function WeatherSymbol({ code, size = 24 }) {
  if (code === 0) return <Sun size={size} />;
  if (code === 1 || code === 2) return <CloudSun size={size} />;
  if (code === 3) return <Cloud size={size} />;
  if (code === 45 || code === 48) return <CloudFog size={size} />;
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return <CloudRain size={size} />;
  if ([71, 73, 75, 77, 85, 86].includes(code)) return <CloudSnow size={size} />;
  if ([95, 96, 99].includes(code)) return <CloudLightning size={size} />;
  return <CloudSun size={size} />;
}

function fmtTemp(value) {
  if (value === null || value === undefined) return '–';
  return `${fmtNum(value, 1)} °C`;
}

function fmtPrecip(value) {
  if (value === null || value === undefined) return '–';
  return `${fmtNum(value, 1)} mm`;
}

function fmtFetched(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' }).format(d)} Uhr`;
}

/**
 * Wetterbereich auf der Projektseite: Wetter, Temperatur und Niederschlag für heute.
 * Die Daten werden automatisch vom Wetterdienst (Open-Meteo) für den Projektstandort geladen.
 * Der Bereich ist nicht einklappbar und immer vollständig sichtbar.
 */
export default function ProjectWeather({ projectId }) {
  const [weather, setWeather] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    api(`/projects/${projectId}/weather`)
      .then((d) => {
        if (!alive) return;
        setWeather(d.weather);
        setError('');
      })
      .catch((err) => {
        if (alive) setError(err.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [projectId, reloadKey]);

  function retry() {
    setLoading(true);
    setError('');
    setReloadKey((k) => k + 1);
  }

  if (loading && !weather) {
    return (
      <div className="card weather-card weather-card-state" aria-label="Wetter wird geladen">
        <LoaderCircle size={18} className="spin" />
        <span>Wetterdaten werden geladen …</span>
      </div>
    );
  }

  if (error && !weather) {
    return (
      <div className="card weather-card weather-card-state" role="status">
        <span>Wetterdaten konnten nicht geladen werden{error ? `: ${error}` : '.'}</span>
        <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
          <RefreshCw size={14} /> Erneut versuchen
        </button>
      </div>
    );
  }

  if (!weather) return null;

  const stamp = fmtFetched(weather.fetched_at);
  const prob = weather.precipitation_probability;

  return (
    <section className="card weather-card" aria-label="Wetter für heute">
      <div className="weather-head">
        <div className="weather-loc">
          <span className="weather-loc-icon">
            <MapPin size={16} />
          </span>
          <div>
            <strong>{weather.location}</strong>
            <span>
              Baustellenwetter · {fmtDateLong(weather.date)}
              {weather.fallback_location ? ' · Standardregion' : ''}
            </span>
          </div>
        </div>
        <div className="weather-head-right">
          <span className="weather-stamp">
            {stamp ? `Stand ${stamp} · ` : ''}
            {weather.source}
          </span>
        </div>
      </div>

      <div className="weather-metrics">
        <div className="weather-metric">
          <span className="weather-icon tone-sky">
            <WeatherSymbol code={weather.weather_code} size={25} />
          </span>
          <div>
            <span className="weather-metric-label">Wetter</span>
            <strong>{weather.weather_label}</strong>
          </div>
        </div>

        <div className="weather-metric">
          <span className="weather-icon tone-amber">
            <Thermometer size={24} />
          </span>
          <div>
            <span className="weather-metric-label">Temperatur</span>
            <strong>{fmtTemp(weather.temperature)}</strong>
            <span className="weather-sub">
              Min {fmtTemp(weather.temperature_min)} · Max {fmtTemp(weather.temperature_max)}
            </span>
          </div>
        </div>

        <div className="weather-metric">
          <span className="weather-icon tone-blue">
            <Droplets size={24} />
          </span>
          <div>
            <span className="weather-metric-label">Niederschlag</span>
            <strong>{fmtPrecip(weather.precipitation)}</strong>
            <span className="weather-sub">
              {prob !== null && prob !== undefined ? `${Math.round(prob)} % Regenwahrscheinlichkeit` : 'Tagesprognose'}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
