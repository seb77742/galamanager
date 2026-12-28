import { useEffect, useState } from 'react';
import {
  Plug,
  Save,
  RefreshCw,
  Send,
  CheckCircle2,
  AlertTriangle,
  Building2,
  Users,
  Sparkles,
  ExternalLink,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { Field, Loading } from './ui.jsx';

const EMPTY_COMPANY = {
  name: '',
  street: '',
  zip: '',
  city: '',
  country: 'DE',
  email: '',
  phone: '',
  website: '',
  vat_id: '',
  tax_number: '',
  iban: '',
  bic: '',
  bank: '',
};

function fmtDateTime(value) {
  if (!value) return '–';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '–';
  return new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(d);
}

export default function AccountingLexware() {
  const { isAdmin } = useAuth();
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [settings, setSettings] = useState(null);
  const [counts, setCounts] = useState({ addresses: { total: 0, synced: 0 }, inbox: { total: 0, synced: 0 }, invoices: { total: 0, synced: 0 } });
  const [aiConfigured, setAiConfigured] = useState(false);
  const [company, setCompany] = useState(EMPTY_COMPANY);
  const [baseUrl, setBaseUrl] = useState('https://api.lexware.io');
  const [apiKey, setApiKey] = useState('');
  const [clearKey, setClearKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncResult, setSyncResult] = useState(null);

  useEffect(() => {
    let alive = true;
    api('/lexware/status')
      .then((res) => {
        if (!alive) return;
        setSettings(res.settings);
        setCounts(
          res.counts || {
            addresses: { total: 0, synced: 0 },
            inbox: { total: 0, synced: 0 },
            invoices: { total: 0, synced: 0 },
          }
        );
        setAiConfigured(Boolean(res.ai_ocr_configured));
        setCompany({ ...EMPTY_COMPANY, ...(res.settings?.company || {}) });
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  function reload() {
    setReloadKey((k) => k + 1);
  }

  function setCompanyField(key) {
    return (e) => setCompany((c) => ({ ...c, [key]: e.target.value }));
  }

  async function save(e) {
    e.preventDefault();
    if (!isAdmin) return;
    setError('');
    setBusy(true);
    try {
      const body = {
        company,
        lexware: { base_url: baseUrl },
      };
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
      // Aktuelle Eingaben (Schlüssel/Adresse/Firma) zuerst speichern, damit der Test den sichtbaren Stand prüft
      const body = {
        company,
        lexware: { base_url: baseUrl, ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}) },
      };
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
          Die Lexware-Office-Verbindung und die Rechnungssteller-Daten können nur von Administratoren geändert werden.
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

        <section className="card accounting-setup-card">
          <div className="accounting-setup-head">
            <div className="accounting-setup-icon">
              <Building2 size={20} />
            </div>
            <div>
              <h3>Rechnungssteller (eigene Firma)</h3>
              <p className="cell-sub">
                Daten für Rechnungs-PDF und E-Rechnung (XRechnung). Für XRechnung sind Name, Anschrift und USt-IdNr. oder Steuernummer erforderlich.
              </p>
            </div>
          </div>
          <div className="form-grid form-grid-3">
            <Field label="Firma / Name" required>
              <input value={company.name} onChange={setCompanyField('name')} disabled={!isAdmin || busy} required />
            </Field>
            <Field label="Straße" required>
              <input value={company.street} onChange={setCompanyField('street')} disabled={!isAdmin || busy} placeholder="Straße und Hausnummer" />
            </Field>
            <div className="form-grid form-grid-2">
              <Field label="PLZ" required>
                <input value={company.zip} onChange={setCompanyField('zip')} disabled={!isAdmin || busy} />
              </Field>
              <Field label="Ort" required>
                <input value={company.city} onChange={setCompanyField('city')} disabled={!isAdmin || busy} />
              </Field>
            </div>
            <Field label="Land" hint="ISO-Code">
              <input value={company.country} onChange={setCompanyField('country')} disabled={!isAdmin || busy} maxLength={2} />
            </Field>
            <Field label="E-Mail">
              <input type="email" value={company.email} onChange={setCompanyField('email')} disabled={!isAdmin || busy} />
            </Field>
            <Field label="Telefon">
              <input value={company.phone} onChange={setCompanyField('phone')} disabled={!isAdmin || busy} />
            </Field>
            <Field label="Webseite" hint="optional">
              <input value={company.website} onChange={setCompanyField('website')} disabled={!isAdmin || busy} />
            </Field>
            <Field label="USt-IdNr." hint="z. B. DE123456789">
              <input value={company.vat_id} onChange={setCompanyField('vat_id')} disabled={!isAdmin || busy} />
            </Field>
            <Field label="Steuernummer" hint="Alternative zur USt-IdNr. für XRechnung">
              <input value={company.tax_number} onChange={setCompanyField('tax_number')} disabled={!isAdmin || busy} />
            </Field>
            <Field label="Bank">
              <input value={company.bank} onChange={setCompanyField('bank')} disabled={!isAdmin || busy} placeholder="z. B. Sparkasse" />
            </Field>
            <Field label="IBAN">
              <input value={company.iban} onChange={setCompanyField('iban')} disabled={!isAdmin || busy} placeholder="DE…" />
            </Field>
            <Field label="BIC">
              <input value={company.bic} onChange={setCompanyField('bic')} disabled={!isAdmin || busy} />
            </Field>
          </div>
          {isAdmin && (
            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={busy}>
                <Save size={16} /> {busy ? 'Speichern …' : 'Einstellungen speichern'}
              </button>
            </div>
          )}
        </section>
      </form>

      <section className="card accounting-setup-card">
        <div className="accounting-setup-head">
          <div className="accounting-setup-icon">
            <Users size={20} />
          </div>
          <div>
            <h3>Synchronisation</h3>
            <p className="cell-sub">
              Kunden und Lieferanten aus dem Adressverzeichnis als Lexware-Kontakte anlegen bzw. aktualisieren. Belege und Rechnungen werden in den jeweiligen Bereichen übertragen.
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
            <span className="cell-sub">Kunden & Lieferanten mit Lexware-Kontakt</span>
          </div>
          <div className="accounting-sync-card">
            <span className="next-step-label">Posteingang</span>
            <strong>
              {counts.inbox.synced} / {counts.inbox.total}
            </strong>
            <span className="cell-sub">Belege an Lexware Office übertragen</span>
          </div>
          <div className="accounting-sync-card">
            <span className="next-step-label">Rechnungen</span>
            <strong>
              {counts.invoices.synced} / {counts.invoices.total}
            </strong>
            <span className="cell-sub">Rechnungen an Lexware Office übertragen</span>
          </div>
          <div className="accounting-sync-card">
            <span className="next-step-label">
              <Sparkles size={13} /> KI / OCR
            </span>
            <strong>{aiConfigured ? 'Konfiguriert' : 'Optional'}</strong>
            <span className="cell-sub">
              {aiConfigured
                ? 'Bilder und unklare PDFs werden per KI ausgelesen.'
                : 'Für Bilder optional AI_OCR_API_KEY (OpenAI-kompatible API) setzen; PDFs und E-Rechnungen werden ohne KI gelesen.'}
            </span>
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
          Hinweis: Die Übertragung von Belegen aus dem Posteingang erfolgt über die Lexware-Dateiablage als Buchhaltungsbeleg („Zu prüfen“). Rechnungen werden mit
          Status „Offen“ an Lexware Office übergeben; dort werden je nach Kontakt PDF- oder XRechnung-Dokumente erzeugt.
        </p>
      </section>
    </div>
  );
}
