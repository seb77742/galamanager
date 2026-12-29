import { useEffect, useState } from 'react';
import {
  Plug,
  Save,
  RefreshCw,
  Send,
  CheckCircle2,
  AlertTriangle,
  Users,
  ExternalLink,
  FileText,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { fmtEuro } from '../lib/format.js';
import { Field, Loading } from './ui.jsx';

function fmtDateTime(value) {
  if (!value) return '–';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '–';
  return new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(d);
}

const VOUCHER_STATUS = {
  draft: { label: 'Entwurf', tone: 'gray' },
  open: { label: 'Offen', tone: 'amber' },
  paid: { label: 'Bezahlt', tone: 'green' },
  voided: { label: 'Storniert', tone: 'red' },
};

export default function AccountingLexware() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [settings, setSettings] = useState(null);
  const [counts, setCounts] = useState({ addresses: { total: 0, synced: 0 }, handovers: { total: 0, transferred: 0 } });
  const [handovers, setHandovers] = useState([]);
  const [baseUrl, setBaseUrl] = useState('https://api.lexware.io');
  const [apiKey, setApiKey] = useState('');
  const [clearKey, setClearKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncResult, setSyncResult] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([api('/lexware/status'), api('/lexware/handovers?limit=10')])
      .then(([res, ho]) => {
        if (!alive) return;
        setSettings(res.settings);
        setCounts(res.counts || { addresses: { total: 0, synced: 0 }, handovers: { total: 0, transferred: 0 } });
        setHandovers(ho.handovers || []);
        setBaseUrl(res.settings?.lexware?.base_url || 'https://api.lexware.io');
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
  }, [reloadKey]);

  function reload() {
    setReloadKey((k) => k + 1);
  }

  async function save(e) {
    e.preventDefault();
    if (!isAdmin) return;
    setError('');
    setBusy(true);
    try {
      const body = { lexware: { base_url: baseUrl } };
      if (apiKey.trim()) body.lexware.api_key = apiKey.trim();
      if (clearKey) body.clear_api_key = true;
      const res = await api('/lexware/settings', { method: 'PUT', body });
      setSettings(res.settings);
      setApiKey('');
      setClearKey(false);
      setBaseUrl(res.settings?.lexware?.base_url || baseUrl);
      toast('Einstellungen wurden gespeichert.');
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function testConnection() {
    setError('');
    setTestBusy(true);
    let savedOk = false;
    try {
      // Aktuelle Eingaben (Schlüssel/Adresse) zuerst speichern, damit der Test den sichtbaren Stand prüft
      const body = { lexware: { base_url: baseUrl, ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}) } };
      if (clearKey) body.clear_api_key = true;
      const saved = await api('/lexware/settings', { method: 'PUT', body });
      savedOk = true;
      setSettings(saved.settings);
      setApiKey('');
      setClearKey(false);
      setBaseUrl(saved.settings?.lexware?.base_url || baseUrl);
      const res = await api('/lexware/test', { method: 'POST' });
      toast(res.message || 'Verbindung erfolgreich.');
    } catch (err) {
      setError(err.message);
    } finally {
      setTestBusy(false);
      if (savedOk) reload();
    }
  }

  async function syncContacts() {
    setError('');
    setSyncBusy(true);
    setSyncResult(null);
    try {
      const res = await api('/lexware/sync-contacts', { method: 'POST', body: {} });
      setSyncResult(res);
      toast(
        `Kontakte synchronisiert: ${res.created} neu, ${res.updated} aktualisiert${res.failed ? `, ${res.failed} Fehler` : ''}.`
      );
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setSyncBusy(false);
    }
  }

  if (loading) return <Loading label="Lexware-Einstellungen werden geladen …" />;

  const lx = settings?.lexware || {};
  const configured = Boolean(lx.configured);
  const keyPlaceholder = configured
    ? `Hinterlegt${lx.key_last4 ? ` (••••${lx.key_last4})` : ''} – leer lassen zum Behalten`
    : 'API-Schlüssel aus Lexware Office';

  return (
    <div className="accounting-tab accounting-lexware">
      {error && <div className="alert alert-error">{error}</div>}
      {!isAdmin && (
        <div className="alert alert-info">
          Die Lexware-Office-Verbindung kann nur von Administratoren geändert werden.
        </div>
      )}

      <form onSubmit={save} className="form accounting-lexware-form">
        <section className="card accounting-setup-card">
          <div className="accounting-setup-head">
            <div className="accounting-setup-icon">
              <Plug size={20} />
            </div>
            <div>
              <h3>Lexware Office Verbindung</h3>
              <p className="cell-sub">
                REST-API (Public API) mit API-Schlüssel. Der Schlüssel wird in Lexware Office unter Add-ons → Public API erzeugt.
              </p>
            </div>
            <div className="spacer" />
            <span className={`badge badge-${configured ? 'green' : 'gray'}`}>
              <span className="badge-dot" />
              {configured ? 'Verbunden' : 'Nicht verbunden'}
            </span>
          </div>

          <div className="form-grid form-grid-2">
            <Field
              label="API-Schlüssel"
              hint={
                configured && lx.key_source === 'env'
                  ? 'Aktuell über Umgebungsvariable LEXWARE_API_KEY gesetzt.'
                  : 'Wird nicht an die Oberfläche zurückgegeben; leer lassen behält den bisherigen Schlüssel.'
              }
            >
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={keyPlaceholder}
                disabled={!isAdmin || busy}
                autoComplete="off"
              />
            </Field>
            <Field label="API-Adresse" hint="Standard: https://api.lexware.io (nur für Tests/Proxys ändern)">
              <input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.lexware.io"
                disabled={!isAdmin || busy}
              />
            </Field>
          </div>
          {isAdmin && configured && (
            <label className="checkline">
              <input type="checkbox" checked={clearKey} onChange={(e) => setClearKey(e.target.checked)} disabled={busy} />
              <span>Gespeicherten API-Schlüssel entfernen</span>
            </label>
          )}
          {isAdmin && (
            <div className="accounting-inline-actions">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || testBusy}
              >
                <Save size={15} /> {busy ? 'Speichern …' : 'Einstellungen speichern'}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={testConnection}
                disabled={(!configured && !apiKey.trim()) || testBusy || busy}
                title="Aktuelle Eingaben speichern und die Verbindung testen"
              >
                <RefreshCw size={15} /> {testBusy ? 'Teste Verbindung …' : 'Speichern & testen'}
              </button>
              <a
                className="btn btn-ghost"
                href="https://app.lexware.de/addons/public-api"
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink size={15} /> API-Schlüssel in Lexware Office
              </a>
            </div>
          )}
          <div className="accounting-test-state">
            {lx.last_test_at ? (
              <>
                {lx.last_test_ok ? (
                  <CheckCircle2 size={16} className="tone-green-text" />
                ) : (
                  <AlertTriangle size={16} className="tone-red-text" />
                )}
                <span>
                  Letzter Test: {fmtDateTime(lx.last_test_at)} · {lx.last_test_ok ? 'erfolgreich' : 'fehlgeschlagen'}
                  {lx.last_test_message ? ` – ${lx.last_test_message}` : ''}
                </span>
              </>
            ) : (
              <span className="muted">Noch keine Verbindung getestet.</span>
            )}
          </div>
        </section>
      </form>

      <section className="card accounting-setup-card">
        <div className="accounting-setup-head">
          <div className="accounting-setup-icon">
            <Users size={20} />
          </div>
          <div>
            <h3>Kontakte &amp; Übergabe</h3>
            <p className="cell-sub">
              Kostenvoranschlag, Angebot und Auftragsbestätigung entstehen in Galamanager. Rechnungen werden in Lexware
              Office geschrieben: Das Leistungsverzeichnis eines Projekts lässt sich dort als Rechnungsentwurf übergeben.
            </p>
          </div>
          <div className="spacer" />
          {isAdmin && (
            <button type="button" className="btn btn-primary" onClick={syncContacts} disabled={!configured || syncBusy}>
              <Send size={15} /> {syncBusy ? 'Synchronisiere …' : 'Kontakte synchronisieren'}
            </button>
          )}
        </div>
        <div className="accounting-sync-grid">
          <div className="accounting-sync-card">
            <span className="next-step-label">Adressen</span>
            <strong>
              {counts.addresses.synced} / {counts.addresses.total}
            </strong>
            <span className="cell-sub">Kunden &amp; Lieferanten mit Lexware-Kontakt</span>
          </div>
          <div className="accounting-sync-card">
            <span className="next-step-label">Übergaben</span>
            <strong>{counts.handovers.total}</strong>
            <span className="cell-sub">LV-Übergaben als Rechnungsentwurf an Lexware Office</span>
          </div>
        </div>
        {syncResult && (
          <div className="accounting-sync-result">
            <div className="alert alert-info">
              <strong>Synchronisation abgeschlossen:</strong> {syncResult.created} neu angelegt, {syncResult.updated} aktualisiert,{' '}
              {syncResult.failed} fehlgeschlagen (von {syncResult.total}).
            </div>
            {syncResult.failed > 0 && (
              <ul className="accounting-error-list">
                {syncResult.results
                  .filter((r) => !r.ok)
                  .slice(0, 10)
                  .map((r) => (
                    <li key={r.id}>
                      <strong>{r.name}:</strong> {r.error}
                    </li>
                  ))}
              </ul>
            )}
          </div>
        )}
        <p className="cell-sub accounting-footnote">
          Hinweis: Beim Übergeben wird in Lexware Office ein Rechnungsentwurf mit den LV-Positionen (ohne Bedarfspositionen)
          angelegt. Rechnungsnummer, Finalisierung, E-Rechnung und die GoBD-Ablage erfolgen ausschließlich in Lexware Office.
        </p>
      </section>

      <section className="card accounting-setup-card">
        <div className="accounting-setup-head">
          <div className="accounting-setup-icon">
            <FileText size={20} />
          </div>
          <div>
            <h3>Übergaben an Lexware Office</h3>
            <p className="cell-sub">
              Zuletzt aus dem Leistungsverzeichnis eines Projekts als Rechnungsentwurf übergeben.
            </p>
          </div>
        </div>
        {handovers.length === 0 ? (
          <p className="muted accounting-footnote">Noch keine Übergaben. Öffne ein Projekt → Leistungsverzeichnis → „Rechnung in Lexware Office“.</p>
        ) : (
          <div className="table-wrap">
            <table className="table accounting-table">
              <thead>
                <tr>
                  <th>Übergeben</th>
                  <th>Projekt</th>
                  <th>Empfänger</th>
                  <th className="num">Netto</th>
                  <th className="num">Brutto</th>
                  <th>Lexware-Beleg</th>
                  <th className="actions-col">Aktion</th>
                </tr>
              </thead>
              <tbody>
                {handovers.map((h) => {
                  const meta = VOUCHER_STATUS[h.voucher_status] || { label: h.voucher_status || 'Entwurf', tone: 'gray' };
                  return (
                    <tr key={h.id}>
                      <td className="nowrap">
                        {fmtDateTime(h.created_at)}
                        {h.created_by_name && <span className="cell-sub cell-block">{h.created_by_name}</span>}
                      </td>
                      <td>
                        {h.project_name ? (
                          <>
                            <span>{h.project_name}</span>
                            <span className="cell-sub cell-block">{h.project_number}</span>
                          </>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                      <td>{h.recipient_name}</td>
                      <td className="num nowrap">{fmtEuro(h.net_total)}</td>
                      <td className="num nowrap">
                        <strong>{fmtEuro(h.gross_total)}</strong>
                      </td>
                      <td>
                        <span className={`badge badge-${meta.tone}`}>
                          <span className="badge-dot" />
                          {meta.label}
                        </span>
                        {h.voucher_number && <span className="cell-sub cell-block">{h.voucher_number}</span>}
                      </td>
                      <td className="actions-col">
                        {h.edit_url ? (
                          <a
                            className="btn btn-sm btn-ghost"
                            href={h.edit_url}
                            target="_blank"
                            rel="noreferrer"
                            title="Rechnungsentwurf in Lexware Office öffnen"
                          >
                            <ExternalLink size={14} /> Öffnen
                          </a>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
