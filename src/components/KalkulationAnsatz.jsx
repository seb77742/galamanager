import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  KALK_CATEGORIES,
  KALK_CATEGORY_KEYS,
  KALK_ANSATZ_METHODS,
  KALK_DISTRIBUTIONS,
  normalizeAnsatz,
  overrideFromLV,
} from '../lib/kalkulation.js';
import { api } from '../lib/api.js';
import { useToast } from '../hooks/useToast.js';
import { Field } from './ui.jsx';

// Eingabefelder für den DATAflor-Kalkulationsansatz (Arbeitsbereich, LV-Ansatz)
export default function AnsatzFields({ ansatz, onChange, disabled = false }) {
  const a = ansatz;
  const set = (patch) => onChange({ ...a, ...patch });
  const setEqual = (key, value) => onChange({ ...a, gleich: { ...a.gleich, [key]: value } });
  const setRate = (group, key, value) => onChange({ ...a, [group]: { ...a[group], [key]: value } });

  const method = a.method;
  const equal = a.distribution === 'gleich';
  const lohnGeraeteLabel = method === 'zuschlag2' ? 'Kleingeräte' : 'Gemeinkostengeräte';
  const lohnRestLabel = method === 'zuschlag2' ? 'Sonstige Kosten' : 'Variable Restgemeinkosten';
  const lohnBgkSum = (Number(a.bgk.lohn_geraete) || 0) + (Number(a.bgk.lohn_rest) || 0);

  return (
    <div className="kalk-ansatz-fields">
      <div className="form-grid form-grid-2">
        <Field label="Kalkulationsverfahren" hint="DATAflor-Verfahren zur Preisermittlung">
          <select value={method} onChange={(e) => set({ method: e.target.value })} disabled={disabled}>
            {KALK_ANSATZ_METHODS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Verteilung der Zuschläge"
          hint={
            equal
              ? 'Gleichbelastend: einheitliche Zuschlagssätze für alle Kostenarten.'
              : 'Ungleichbelastend: Zuschlagssätze je Kostenart (Lohn mit Aufteilung).'
          }
        >
          <select value={a.distribution} onChange={(e) => set({ distribution: e.target.value })} disabled={disabled}>
            {KALK_DISTRIBUTIONS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </Field>
      </div>

      {method === 'zuschlag1' ? (
        equal ? (
          <div className="form-grid form-grid-3 kalk-ansatz-gleich">
            <Field label="BGK in % der EKT" hint="Baustellengemeinkosten (alle Kostenarten)">
              <input
                type="number"
                min="0"
                step="0.1"
                value={a.gleich.bgk}
                onChange={(e) => setEqual('bgk', e.target.value)}
                disabled={disabled}
              />
            </Field>
            <Field label="AGK in % der EKT" hint="Allgemeine Geschäftskosten (alle Kostenarten)">
              <input
                type="number"
                min="0"
                step="0.1"
                value={a.gleich.agk}
                onChange={(e) => setEqual('agk', e.target.value)}
                disabled={disabled}
              />
            </Field>
            <Field label="WuG in % der EKT" hint="Wagnis und Gewinn (alle Kostenarten)">
              <input
                type="number"
                min="0"
                step="0.1"
                value={a.gleich.wug}
                onChange={(e) => setEqual('wug', e.target.value)}
                disabled={disabled}
              />
            </Field>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="table kalk-ansatz-table">
              <thead>
                <tr>
                  <th>Kostenart</th>
                  <th>BGK</th>
                  <th className="num">AGK %</th>
                  <th className="num">WuG %</th>
                </tr>
              </thead>
              <tbody>
                {KALK_CATEGORIES.map((c) => (
                  <tr key={c.key}>
                    <td className="nowrap">
                      <span className={`kalk-cat-dot tone-${c.tone}`} /> {c.label}
                    </td>
                    <td>
                      {c.key === 'lohn' ? (
                        <div className="kalk-ansatz-split">
                          <label>
                            <span>{lohnGeraeteLabel}</span>
                            <input
                              type="number"
                              min="0"
                              step="0.1"
                              value={a.bgk.lohn_geraete}
                              onChange={(e) => setRate('bgk', 'lohn_geraete', e.target.value)}
                              disabled={disabled}
                            />
                          </label>
                          <label>
                            <span>{lohnRestLabel}</span>
                            <input
                              type="number"
                              min="0"
                              step="0.1"
                              value={a.bgk.lohn_rest}
                              onChange={(e) => setRate('bgk', 'lohn_rest', e.target.value)}
                              disabled={disabled}
                            />
                          </label>
                          <em>Summe {lohnBgkSum.toLocaleString('de-DE')} %</em>
                        </div>
                      ) : (
                        <div className="kalk-ansatz-rate">
                          <input
                            type="number"
                            min="0"
                            step="0.1"
                            value={a.bgk[c.key]}
                            onChange={(e) => setRate('bgk', c.key, e.target.value)}
                            disabled={disabled}
                            aria-label={`BGK ${c.label} in Prozent`}
                          />
                          <span>%</span>
                        </div>
                      )}
                    </td>
                    <td className="num">
                      <div className="kalk-ansatz-rate">
                        <input
                          type="number"
                          min="0"
                          step="0.1"
                          value={a.agk[c.key]}
                          onChange={(e) => setRate('agk', c.key, e.target.value)}
                          disabled={disabled}
                          aria-label={`AGK ${c.label} in Prozent`}
                        />
                        <span>%</span>
                      </div>
                    </td>
                    <td className="num">
                      <div className="kalk-ansatz-rate">
                        <input
                          type="number"
                          min="0"
                          step="0.1"
                          value={a.wug[c.key]}
                          onChange={(e) => setRate('wug', c.key, e.target.value)}
                          disabled={disabled}
                          aria-label={`WuG ${c.label} in Prozent`}
                        />
                        <span>%</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : (
        <>
          {equal ? (
            <div className="form-grid form-grid-2 kalk-ansatz-gleich">
              <Field label="BGK in % der EKT" hint="Baustellengemeinkosten (alle Kostenarten gleich) – wird den Herstellkosten zugerechnet">
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={a.gleich.bgk}
                  onChange={(e) => setEqual('bgk', e.target.value)}
                  disabled={disabled}
                />
              </Field>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table kalk-ansatz-table">
                <thead>
                  <tr>
                    <th>Kostenart</th>
                    <th>BGK (Baustellengemeinkosten) in % der EKT</th>
                  </tr>
                </thead>
                <tbody>
                  {KALK_CATEGORIES.map((c) => (
                    <tr key={c.key}>
                      <td className="nowrap">
                        <span className={`kalk-cat-dot tone-${c.tone}`} /> {c.label}
                      </td>
                      <td>
                        {c.key === 'lohn' ? (
                          <div className="kalk-ansatz-split">
                            <label>
                              <span>{lohnGeraeteLabel}</span>
                              <input
                                type="number"
                                min="0"
                                step="0.1"
                                value={a.bgk.lohn_geraete}
                                onChange={(e) => setRate('bgk', 'lohn_geraete', e.target.value)}
                                disabled={disabled}
                              />
                            </label>
                            <label>
                              <span>{lohnRestLabel}</span>
                              <input
                                type="number"
                                min="0"
                                step="0.1"
                                value={a.bgk.lohn_rest}
                                onChange={(e) => setRate('bgk', 'lohn_rest', e.target.value)}
                                disabled={disabled}
                              />
                            </label>
                            <em>Summe {lohnBgkSum.toLocaleString('de-DE')} %</em>
                          </div>
                        ) : (
                          <div className="kalk-ansatz-rate">
                            <input
                              type="number"
                              min="0"
                              step="0.1"
                              value={a.bgk[c.key]}
                              onChange={(e) => setRate('bgk', c.key, e.target.value)}
                              disabled={disabled}
                              aria-label={`BGK ${c.label} in Prozent`}
                            />
                            <span>%</span>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="form-grid form-grid-2">
            <Field label="AGK in % der Herstellkosten" hint="Allgemeine Geschäftskosten – gleichbelastend auf alle Teilleistungen">
              <input
                type="number"
                min="0"
                step="0.1"
                value={a.agk_pct}
                onChange={(e) => set({ agk_pct: e.target.value })}
                disabled={disabled}
              />
            </Field>
            <Field label="WuG in % der Selbstkosten" hint="Wagnis und Gewinn – gleichbelastend auf alle Teilleistungen">
              <input
                type="number"
                min="0"
                step="0.1"
                value={a.wug_pct}
                onChange={(e) => set({ wug_pct: e.target.value })}
                disabled={disabled}
              />
            </Field>
          </div>
        </>
      )}

      <div className="kalk-ansatz-section">
        <div className="form-grid form-grid-2">
          <Field label="Preisberechnung bei Pflanzenpositionen" hint="DATAflor: Preis kalkulieren oder Katalogpreis abzgl. VK-Rabatt">
            <select
              value={a.plant_mode}
              onChange={(e) => set({ plant_mode: e.target.value })}
              disabled={disabled}
            >
              <option value="kalkulieren">Preis kalkulieren (EK-Rabatt + Zuschläge)</option>
              <option value="katalog_vk">Katalogpreis abzgl. VK-Rabatt</option>
            </select>
          </Field>
          {a.plant_mode === 'kalkulieren' ? (
            <Field label="Vorgabe EK-Rabatt (%)" hint="Katalogpreis abzgl. EK-Rabatt = EKT Pflanze, danach Zuschläge">
              <input
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={a.ek_rabatt_pct}
                onChange={(e) => set({ ek_rabatt_pct: e.target.value })}
                disabled={disabled}
              />
            </Field>
          ) : (
            <Field label="Vorgabe VK-Rabatt (%)" hint="Katalogpreis abzgl. VK-Rabatt = Preis (ohne Zuschläge)">
              <input
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={a.vk_rabatt_pct}
                onChange={(e) => set({ vk_rabatt_pct: e.target.value })}
                disabled={disabled}
              />
            </Field>
          )}
        </div>
      </div>

      {method === 'zuschlag1' && (
        <div className="kalk-ansatz-section">
          <span className="kalk-ansatz-section-title">Deckungsbeitragsrechnung (Zuschlagskalkulation 1)</span>
          <div className="form-grid form-grid-3">
            <Field label="Fixkosten (AGK) in % vom Umsatz" hint="Abzug vom Deckungsbeitrag">
              <input
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={a.fixkosten_pct_umsatz}
                onChange={(e) => set({ fixkosten_pct_umsatz: e.target.value })}
                disabled={disabled}
              />
            </Field>
            <Field label="Soll-DB / Std. (€)" hint="Deckungsbeitrag je Produktivstunde (Kostendeckung)">
              <input
                type="number"
                min="0"
                step="0.01"
                value={a.soll_db_std}
                onChange={(e) => set({ soll_db_std: e.target.value })}
                disabled={disabled}
              />
            </Field>
            <Field label="Ziel-DB / Std. (€)" hint="Deckungsbeitrag je Stunde inkl. Gewinnziel">
              <input
                type="number"
                min="0"
                step="0.01"
                value={a.ziel_db_std}
                onChange={(e) => set({ ziel_db_std: e.target.value })}
                disabled={disabled}
              />
            </Field>
          </div>
        </div>
      )}
      <p className="field-hint">
        Zuschläge in % (0–1000). EKT = Einzelkosten der Teilleistung, BGK = Baustellengemeinkosten, AGK = Allgemeine
        Geschäftskosten, WuG = Wagnis und Gewinn.
      </p>
    </div>
  );
}

// Kalkulationsansatz des LV (DATAflor: Arbeitsbereich vorbelegen, für das LV individuell anpassbar)
export function KalkulationsAnsatzPanel({ kalk, arbeitsbereiche, onSaved }) {
  const toast = useToast();
  const [ansatz, setAnsatz] = useState(() => normalizeAnsatz(kalk.ansatz));
  const [abId, setAbId] = useState(() => (kalk.arbeitsbereich_id ? String(kalk.arbeitsbereich_id) : ''));
  const [vatRate, setVatRate] = useState(() => String(kalk.vat_rate ?? 19));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);

  const selectedAb = arbeitsbereiche.find((a) => String(a.id) === abId);

  function applyArbeitsbereich() {
    if (!selectedAb) return;
    setAnsatz(
      normalizeAnsatz({
        ...selectedAb.settings,
        method: selectedAb.method,
        distribution: selectedAb.distribution,
      })
    );
    setError('');
    toast(`Werte aus Arbeitsbereich ${selectedAb.number} übernommen – noch speichern.`);
  }

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/kalkulation/${kalk.id}`, {
        method: 'PUT',
        body: {
          title: kalk.title,
          client_name: kalk.client_name || '',
          client_address: kalk.client_address || '',
          site_address: kalk.site_address || '',
          description: kalk.description || '',
          note: kalk.note || '',
          vat_rate: vatRate,
          arbeitsbereich_id: abId || null,
          ansatz,
        },
      });
      toast('Kalkulationsansatz wurde gespeichert.');
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`card kalk-ansatz-card ${open ? '' : 'is-collapsed'}`}>
      <div className="card-head card-head-wrap">
        <button
          type="button"
          className="kalk-ansatz-toggle"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          title={open ? 'Kalkulationsansatz einklappen' : 'Kalkulationsansatz ausklappen'}
        >
          <span className="kalk-ansatz-chevron" aria-hidden="true">
            <ChevronDown size={18} />
          </span>
          <span className="kalk-ansatz-heading">
            <h3>Kalkulationsansatz (DATAflor)</h3>
            <p>
              Arbeitsbereich als Kalkulationsgrundlage und LV-Ansatz: Verfahren (Zuschlagskalkulation 1 oder 2), BGK/AGK/WuG,
              Pflanzenpreise und Deckungsbeitrag – je LV individuell anpassbar.
            </p>
          </span>
        </button>
        <div className="card-head-actions kalk-ansatz-summary">
          <span className="badge badge-blue">
            <span className="badge-dot" />
            {KALK_ANSATZ_METHODS.find(([v]) => v === ansatz.method)?.[1]}
          </span>
          <span className="badge badge-gray">
            <span className="badge-dot" />
            {KALK_DISTRIBUTIONS.find(([v]) => v === ansatz.distribution)?.[1]}
          </span>
          <span className="cell-sub kalk-ansatz-ab">
            {selectedAb ? `${selectedAb.number} · ${selectedAb.name}` : 'Kein Arbeitsbereich (eigener Ansatz)'}
          </span>
        </div>
      </div>
      {open && (
      <form className="kalk-ansatz-form" onSubmit={save}>
      <div className="kalk-ab-row">
        <Field
          label="Arbeitsbereich"
          hint="Beim Anlegen übernommen; „Werte übernehmen“ setzt den Ansatz auf den Arbeitsbereich zurück."
          className="kalk-ab-select"
        >
          <select value={abId} onChange={(e) => setAbId(e.target.value)} disabled={busy}>
            <option value="">– kein Arbeitsbereich (eigener Ansatz) –</option>
            {arbeitsbereiche.map((ab) => (
              <option key={ab.id} value={ab.id}>
                {ab.number} · {ab.name}
              </option>
            ))}
          </select>
        </Field>
        <button
          type="button"
          className="btn btn-ghost kalk-ab-apply"
          onClick={applyArbeitsbereich}
          disabled={busy || !selectedAb}
          title={!selectedAb ? 'Bitte einen Arbeitsbereich wählen' : 'Ansatz aus dem Arbeitsbereich übernehmen'}
        >
          Werte aus Arbeitsbereich übernehmen
        </button>
        <div className="kalk-ab-vat">
          <Field label="Umsatzsteuer (%)" hint="für PDF-Dokumente">
            <input
              type="number"
              min="0"
              max="100"
              step="0.1"
              value={vatRate}
              onChange={(e) => setVatRate(e.target.value)}
              disabled={busy}
            />
          </Field>
        </div>
      </div>
      <AnsatzFields ansatz={ansatz} onChange={setAnsatz} disabled={busy} />
      {error && <div className="alert alert-error kalk-panel-alert">{error}</div>}
      <div className="form-actions kalk-panel-actions">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          {busy ? 'Speichern …' : 'Kalkulationsansatz speichern'}
        </button>
      </div>
      </form>
      )}
    </section>
  );
}

function normalizeOverrideInput(raw, ansatz) {
  const base = overrideFromLV(ansatz);
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    bgk: Object.fromEntries(KALK_CATEGORY_KEYS.map((k) => [k, String(r.bgk?.[k] ?? base.bgk[k])])),
    agk: Object.fromEntries(KALK_CATEGORY_KEYS.map((k) => [k, String(r.agk?.[k] ?? base.agk[k])])),
    wug: Object.fromEntries(KALK_CATEGORY_KEYS.map((k) => [k, String(r.wug?.[k] ?? base.wug[k])])),
    agk_pct: String(r.agk_pct ?? base.agk_pct),
    wug_pct: String(r.wug_pct ?? base.wug_pct),
  };
}

// Abweichende Zuschläge einer Einzelposition (DATAflor: Kalkulationsansatz der Position)
export function PositionOverrideForm({ position, kalk, onChanged }) {
  const toast = useToast();
  const isOverride = Boolean(position.ansatz_override);
  const a = normalizeAnsatz(kalk.ansatz);
  const [form, setForm] = useState(() => normalizeOverrideInput(position.ansatz_override, kalk.ansatz));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const setMap = (group, key, value) => setForm((f) => ({ ...f, [group]: { ...f[group], [key]: value } }));

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/kalkulation/${kalk.id}/positions/${position.id}/ansatz`, { method: 'PUT', body: form });
      toast('Abweichende Zuschläge der Position wurden gespeichert.');
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    setBusy(true);
    setError('');
    try {
      await api(`/kalkulation/${kalk.id}/positions/${position.id}/ansatz`, { method: 'DELETE' });
      toast('Position verwendet wieder die Zuschläge des LV-Ansatzes.');
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="kalk-pos-ansatz">
      <summary>
        <span>Zuschläge der Position</span>
        <span className={`badge badge-${isOverride ? 'amber' : 'gray'}`}>
          <span className="badge-dot" />
          {isOverride ? 'abweichend vom LV-Ansatz' : `${KALK_ANSATZ_METHODS.find(([v]) => v === a.method)?.[1]} · LV-Ansatz`}
        </span>
      </summary>
      <form className="kalk-pos-ansatz-form" onSubmit={save}>
        <p className="field-hint">
          Abweichende Zuschlagssätze gelten nur für diese Position (Vorkalkulation). Leer lassen bzw. zurücksetzen verwendet
          wieder den Kalkulationsansatz des LV.
        </p>
        <div className="table-wrap">
          <table className="table kalk-ansatz-table">
            <thead>
              {a.method === 'zuschlag2' ? (
                <tr>
                  <th>Kostenart</th>
                  <th className="num">BGK % (der EKT)</th>
                </tr>
              ) : (
                <tr>
                  <th>Kostenart</th>
                  <th className="num">BGK %</th>
                  <th className="num">AGK %</th>
                  <th className="num">WuG %</th>
                </tr>
              )}
            </thead>
            <tbody>
              {KALK_CATEGORIES.map((c) => (
                <tr key={c.key}>
                  <td className="nowrap">
                    <span className={`kalk-cat-dot tone-${c.tone}`} /> {c.label}
                  </td>
                  <td className="num">
                    <div className="kalk-ansatz-rate">
                      <input
                        type="number"
                        min="0"
                        step="0.1"
                        value={form.bgk[c.key]}
                        onChange={(e) => setMap('bgk', c.key, e.target.value)}
                        disabled={busy}
                        aria-label={`BGK ${c.label} Positionszuschlag`}
                      />
                      <span>%</span>
                    </div>
                  </td>
                  {a.method !== 'zuschlag2' && (
                    <>
                      <td className="num">
                        <div className="kalk-ansatz-rate">
                          <input
                            type="number"
                            min="0"
                            step="0.1"
                            value={form.agk[c.key]}
                            onChange={(e) => setMap('agk', c.key, e.target.value)}
                            disabled={busy}
                            aria-label={`AGK ${c.label} Positionszuschlag`}
                          />
                          <span>%</span>
                        </div>
                      </td>
                      <td className="num">
                        <div className="kalk-ansatz-rate">
                          <input
                            type="number"
                            min="0"
                            step="0.1"
                            value={form.wug[c.key]}
                            onChange={(e) => setMap('wug', c.key, e.target.value)}
                            disabled={busy}
                            aria-label={`WuG ${c.label} Positionszuschlag`}
                          />
                          <span>%</span>
                        </div>
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {a.method === 'zuschlag2' && (
          <div className="form-grid form-grid-2">
            <Field label="AGK in % der Herstellkosten">
              <input
                type="number"
                min="0"
                step="0.1"
                value={form.agk_pct}
                onChange={(e) => setForm((f) => ({ ...f, agk_pct: e.target.value }))}
                disabled={busy}
              />
            </Field>
            <Field label="WuG in % der Selbstkosten">
              <input
                type="number"
                min="0"
                step="0.1"
                value={form.wug_pct}
                onChange={(e) => setForm((f) => ({ ...f, wug_pct: e.target.value }))}
                disabled={busy}
              />
            </Field>
          </div>
        )}
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions kalk-pos-ansatz-actions">
          {isOverride && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={reset} disabled={busy}>
              Auf LV-Zuschläge zurücksetzen
            </button>
          )}
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
            {busy ? 'Speichern …' : 'Positionszuschläge speichern'}
          </button>
        </div>
      </form>
    </details>
  );
}
