import { useMemo, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { fmtEuro, fmtEuroUnit, fmtNum } from '../lib/format.js';
import {
  KALK_CATEGORIES,
  KALK_CATEGORY_MAP,
  KALK_UNITS,
  buildExternalQuellen,
  calcComponent,
  defaultAnsatz,
  isExternalStammdatenKey,
  normalizeAnsatz,
} from '../lib/kalkulation.js';
import { Field, Modal } from './ui.jsx';

const EMPTY_COMPONENT_FORM = {
  category: 'lohn',
  stammdaten_id: '',
  description: '',
  quantity: '1',
  unit: '',
  unit_cost: '',
};

let keySeq = 0;
const nextKey = () => {
  keySeq += 1;
  return keySeq;
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const toNum = (value) => Number(String(value ?? '').replace(',', '.'));

function componentFromRow(c) {
  return {
    key: nextKey(),
    category: c.category,
    stammdaten_id: c.stammdaten_id ? String(c.stammdaten_id) : '',
    description: c.description || '',
    quantity: String(c.quantity ?? ''),
    unit: c.unit || '',
    unit_cost: String(c.unit_cost ?? ''),
  };
}

// Stammdatenposition (vorkalkulierte Position) aus Beschreibung, Einheit und mehreren Teilleistungen anlegen/bearbeiten
export default function StammdatenPositionFormModal({
  item,
  stammdaten = [],
  arbeitsbereiche = [],
  materialQuellen = [],
  stockQuellen = [],
  deviceQuellen = [],
  kataloge = [],
  onClose,
  onSaved,
}) {
  const toast = useToast();
  const isEdit = Boolean(item);
  const [form, setForm] = useState(() => ({
    description: item?.description || '',
    long_text: item?.long_text || '',
    unit: item?.unit || '',
    note: item?.note || '',
    arbeitsbereich_id: item
      ? item.arbeitsbereich_id
        ? String(item.arbeitsbereich_id)
        : ''
      : arbeitsbereiche[0]
        ? String(arbeitsbereiche[0].id)
        : '',
  }));
  const [components, setComponents] = useState(() => (item?.components || []).map(componentFromRow));
  const [compForm, setCompForm] = useState(EMPTY_COMPONENT_FORM);
  const [editingKey, setEditingKey] = useState(null);
  const [compError, setCompError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const externalQuellen = useMemo(
    () => buildExternalQuellen({ materialQuellen, stockQuellen, deviceQuellen, kataloge }),
    [materialQuellen, stockQuellen, deviceQuellen, kataloge]
  );

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const setComp = (key) => (e) => setCompForm((f) => ({ ...f, [key]: e.target.value }));

  const selectedAb = arbeitsbereiche.find((ab) => String(ab.id) === form.arbeitsbereich_id) || null;
  const ansatz = selectedAb ? normalizeAnsatz(selectedAb.settings) : defaultAnsatz('zuschlag1');
  const methodLabel = ansatz.method === 'zuschlag2' ? 'Zuschlagskalkulation 2' : 'Zuschlagskalkulation 1';

  const catMeta = KALK_CATEGORY_MAP[compForm.category] || KALK_CATEGORIES[0];
  const categoryStamm = stammdaten.filter((s) => s.category === compForm.category);
  const categoryExternal =
    compForm.category === 'material'
      ? externalQuellen.material
      : compForm.category === 'geraet'
        ? externalQuellen.geraet
        : [];
  const categoryKataloge = externalQuellen.kataloge
    .map((g) => ({ ...g, items: g.items.filter((it) => it.category === compForm.category) }))
    .filter((g) => g.items.length > 0);
  const compCost = toNum(compForm.unit_cost);
  const compQty = toNum(compForm.quantity);
  const compValid =
    compForm.unit_cost.trim() !== '' &&
    compForm.quantity.trim() !== '' &&
    Number.isFinite(compCost) &&
    Number.isFinite(compQty);
  const compPreview = compValid
    ? calcComponent({ category: compForm.category, quantity: compQty, unitCost: compCost, ansatz })
    : null;

  const summary = (() => {
    const sum = { base: 0, bgk: 0, agk: 0, wug: 0, net: 0 };
    for (const c of components) {
      const q = toNum(c.quantity);
      const u = toNum(c.unit_cost);
      const r = calcComponent({
        category: c.category,
        quantity: Number.isFinite(q) ? q : 0,
        unitCost: Number.isFinite(u) ? u : 0,
        ansatz,
      });
      sum.base += r.base;
      sum.bgk += r.bgk;
      sum.agk += r.agk;
      sum.wug += r.wug;
      sum.net += r.net;
    }
    return {
      base: round2(sum.base),
      bgk: round2(sum.bgk),
      agk: round2(sum.agk),
      wug: round2(sum.wug),
      net: round2(sum.net),
    };
  })();

  function resetCompForm() {
    setEditingKey(null);
    setCompForm(EMPTY_COMPONENT_FORM);
    setCompError('');
  }

  function onChangeCategory(e) {
    const next = e.target.value;
    setCompForm((f) => {
      const st = f.stammdaten_id ? stammdaten.find((s) => String(s.id) === f.stammdaten_id) : null;
      return { ...f, category: next, stammdaten_id: st && st.category === next ? f.stammdaten_id : '' };
    });
  }

  function onPickStamm(e) {
    const value = e.target.value;
    if (isExternalStammdatenKey(value)) {
      const ext = [
        ...externalQuellen.material,
        ...externalQuellen.geraet,
        ...externalQuellen.kataloge.flatMap((g) => g.items),
      ].find((x) => x.key === value);
      if (!ext) {
        setCompForm((f) => ({ ...f, stammdaten_id: '' }));
        return;
      }
      setCompForm((f) => ({
        ...f,
        stammdaten_id: value,
        description: ext.name,
        unit: ext.unit,
        unit_cost: String(ext.price),
        quantity: f.quantity === '' ? '1' : f.quantity,
      }));
      return;
    }
    const s = stammdaten.find((x) => String(x.id) === value);
    if (!s) {
      setCompForm((f) => ({ ...f, stammdaten_id: '' }));
      return;
    }
    setCompForm((f) => ({
      ...f,
      category: s.category,
      stammdaten_id: value,
      description: s.name,
      unit: s.unit,
      unit_cost: String(s.unit_price),
      quantity: f.quantity === '' ? '1' : f.quantity,
    }));
  }

  function startEditComponent(c) {
    setEditingKey(c.key);
    setCompError('');
    setCompForm({
      category: c.category,
      stammdaten_id: c.stammdaten_id || '',
      description: c.description || '',
      quantity: String(c.quantity ?? ''),
      unit: c.unit || '',
      unit_cost: String(c.unit_cost ?? ''),
    });
  }

  function saveComponent() {
    setCompError('');
    if (!compForm.description.trim()) return setCompError('Bitte eine Bezeichnung für den Bestandteil angeben.');
    if (!Number.isFinite(compQty) || compQty < 0) {
      return setCompError('Bitte eine gültige Menge angeben (0 oder größer).');
    }
    if (!Number.isFinite(compCost) || compCost < 0) {
      return setCompError('Bitte gültige Einzelkosten angeben (0 oder größer).');
    }
    const next = {
      key: editingKey ?? nextKey(),
      category: compForm.category,
      stammdaten_id: isExternalStammdatenKey(compForm.stammdaten_id) ? '' : compForm.stammdaten_id || '',
      description: compForm.description.trim(),
      quantity: String(compQty),
      unit: compForm.unit.trim(),
      unit_cost: String(compCost),
    };
    setComponents((list) => {
      if (editingKey) return list.map((c) => (c.key === editingKey ? next : c));
      return [...list, next];
    });
    resetCompForm();
  }

  function removeComponent(c) {
    setComponents((list) => list.filter((x) => x.key !== c.key));
    if (editingKey === c.key) resetCompForm();
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.description.trim()) return setError('Bitte eine Beschreibung angeben.');
    if (!form.unit.trim()) return setError('Bitte eine Einheit angeben.');
    if (components.length === 0) return setError('Bitte mindestens einen Bestandteil hinzufügen.');
    setBusy(true);
    try {
      const body = {
        description: form.description,
        long_text: form.long_text,
        unit: form.unit,
        note: form.note,
        arbeitsbereich_id: form.arbeitsbereich_id || null,
        components: components.map((c) => ({
          category: c.category,
          stammdaten_id: c.stammdaten_id || null,
          description: c.description,
          quantity: c.quantity,
          unit: c.unit,
          unit_cost: c.unit_cost,
        })),
      };
      if (isEdit) {
        await api(`/kalkulation/stammdaten-positionen/${item.id}`, { method: 'PUT', body });
        toast('Stammdatenposition wurde aktualisiert.');
      } else {
        await api('/kalkulation/stammdaten-positionen', { method: 'POST', body });
        toast('Stammdatenposition wurde angelegt.');
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const ansatzLabel = selectedAb
    ? `${selectedAb.number} · ${selectedAb.name} (${methodLabel})`
    : `Standardansatz (${methodLabel}, ungleichbelastend)`;

  return (
    <Modal
      title={isEdit ? 'Stammdatenposition bearbeiten' : 'Neue Stammdatenposition'}
      subtitle="Vorkalkulierte Position mit Kurztext, Langtext, Einheit und Bestandteilen (Teilleistungen)"
      onClose={busy ? undefined : onClose}
      size="xl"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Kurztext" required className="span-2">
            <input
              value={form.description}
              onChange={set('description')}
              placeholder="z. B. Pflasterfläche herstellen, 8 cm, inkl. Bettung und Fugen"
              autoFocus
              required
            />
          </Field>
          <Field label="Langtext" hint="optional – ausführliche Leistungsbeschreibung" className="span-2">
            <textarea
              rows={3}
              value={form.long_text}
              onChange={set('long_text')}
              placeholder="z. B. Herstellen einer Pflasterfläche aus Betonsteinen 8 cm inkl. Bettung, Fugen und Unterbau …"
            />
          </Field>
          <Field label="Einheit" required hint="Bezugseinheit der Stammdatenposition, z. B. m², lfm, Stück, pauschal">
            <input value={form.unit} onChange={set('unit')} list="kalk-stammpos-units" placeholder="z. B. m²" required />
            <datalist id="kalk-stammpos-units">
              {KALK_UNITS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
          <Field
            label="Arbeitsbereich (für die Vorkalkulation)"
            hint="Liefert die Zuschlagssätze für den vorkalkulierten Preis dieser Stammdatenposition. In der LV-Position gelten die Bestandteile mit dem dortigen Kalkulationsansatz."
          >
            <select value={form.arbeitsbereich_id} onChange={set('arbeitsbereich_id')} disabled={busy}>
              <option value="">Standardansatz (ohne Arbeitsbereich)</option>
              {arbeitsbereiche.map((ab) => (
                <option key={ab.id} value={ab.id}>
                  {ab.number} · {ab.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Notiz" hint="optional" className="span-2">
            <input value={form.note} onChange={set('note')} placeholder="z. B. inkl. Unterbau, Variante 2026" />
          </Field>
        </div>

        <div className="kalk-comp-section">
          <h4>Bestandteile je 1 Einheit der Stammdatenposition ({components.length})</h4>
          {components.length === 0 ? (
            <p className="field-hint kalk-comp-empty">
              Noch keine Bestandteile – füge unten Teilleistungen (Lohn, Gerät, Material, Sonstiges, Pflanze, Entsorgung,
              Fremdleistung) mit Menge und Preis je Einheit hinzu. Die Summe ergibt den vorkalkulierten Preis je Einheit.
            </p>
          ) : (
            <div className="table-wrap">
              <table className="table kalk-comp-table">
                <thead>
                  <tr>
                    <th>Kostenart</th>
                    <th>Bezeichnung</th>
                    <th className="num">Menge je Einheit</th>
                    <th>Einheit</th>
                    <th className="num">EKT-Preis je Einheit</th>
                    <th className="num">EKT</th>
                    <th className="num">Netto</th>
                    <th className="actions-col">Aktionen</th>
                  </tr>
                </thead>
                <tbody>
                  {components.map((c) => {
                    const cat = KALK_CATEGORY_MAP[c.category] || { label: c.category, tone: 'gray' };
                    const q = toNum(c.quantity);
                    const u = toNum(c.unit_cost);
                    const r = calcComponent({
                      category: c.category,
                      quantity: Number.isFinite(q) ? q : 0,
                      unitCost: Number.isFinite(u) ? u : 0,
                      ansatz,
                    });
                    return (
                      <tr key={c.key}>
                        <td>
                          <span className={`badge badge-${cat.tone}`}>
                            <span className="badge-dot" />
                            {cat.label}
                          </span>
                        </td>
                        <td className="kalk-item-desc">{c.description}</td>
                        <td className="num nowrap">{Number.isFinite(q) ? fmtNum(q, 2) : '–'}</td>
                        <td>{c.unit || '–'}</td>
                        <td className="num nowrap">{Number.isFinite(u) ? fmtEuroUnit(r.baseUnitPrice) : '–'}</td>
                        <td className="num nowrap">{fmtEuro(r.base)}</td>
                        <td className="num nowrap">
                          <strong>{fmtEuro(r.net)}</strong>
                        </td>
                        <td className="actions-col">
                          <div className="row-actions">
                            <button
                              type="button"
                              className="icon-btn"
                              title="Bestandteil bearbeiten"
                              onClick={() => startEditComponent(c)}
                              disabled={busy}
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn icon-btn-danger"
                              title="Bestandteil entfernen"
                              onClick={() => removeComponent(c)}
                              disabled={busy}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="kalk-comp-form">
          <h4>{editingKey ? 'Bestandteil bearbeiten' : 'Bestandteil hinzufügen'}</h4>
          <p className="field-hint">
            Alle Angaben je <strong>1 Einheit der Stammdatenposition</strong> (z. B. 0,08 h/m², 1,05 m²/m²). Der Preis je
            Einheit wird mit dem oben gewählten Arbeitsbereich vorkalkuliert ({ansatzLabel}).
          </p>
          <div className="form-grid form-grid-2">
            <Field label="Kostenart (Teilleistung)" required>
              <select value={compForm.category} onChange={onChangeCategory} disabled={busy}>
                {KALK_CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Aus Stammdaten"
              hint="übernimmt Bezeichnung, Einheit und Preis - danach frei änderbar; enthält auch Material, Lagermaterial und Geräte mit Preis aus den Hauptbereichen"
            >
              <select value={compForm.stammdaten_id} onChange={onPickStamm} disabled={busy}>
                <option value="">- manuell / ohne Stammdaten -</option>
                {categoryStamm.length > 0 && (
                  <optgroup label="Kalkulations-Stammdaten">
                    {categoryStamm.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} · {fmtEuroUnit(s.unit_price)} / {s.unit}
                      </option>
                    ))}
                  </optgroup>
                )}
                {categoryExternal.length > 0 && (
                  <optgroup
                    label={
                      compForm.category === 'material'
                        ? 'Material & Lagermaterial (Hauptbereich)'
                        : 'Geräte (Hauptbereich)'
                    }
                  >
                    {categoryExternal.map((ext) => (
                      <option key={ext.key} value={ext.key}>
                        {ext.name} · {fmtEuroUnit(ext.price)} / {ext.unit} ({ext.source})
                      </option>
                    ))}
                  </optgroup>
                )}
                {categoryKataloge.map((group) => (
                  <optgroup key={group.katalog_id} label={`Katalog: ${group.name}`}>
                    {group.items.map((ext) => (
                      <option key={ext.key} value={ext.key}>
                        {ext.article_no ? `${ext.article_no} · ` : ''}
                        {ext.name} · {fmtEuroUnit(ext.price)} / {ext.unit}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </Field>
            <Field label="Bezeichnung" required className="span-2">
              <input
                value={compForm.description}
                onChange={setComp('description')}
                placeholder="z. B. Facharbeiter GaLaBau oder Pflastersteine Beton"
                disabled={busy}
              />
            </Field>
            <Field label="Menge je Einheit" required hint="Mengen-/Zeitansatz je 1 Einheit der Stammdatenposition">
              <input
                type="number"
                min="0"
                step="0.01"
                value={compForm.quantity}
                onChange={setComp('quantity')}
                disabled={busy}
              />
            </Field>
            <Field label="Einheit" required>
              <input
                value={compForm.unit}
                onChange={setComp('unit')}
                list="kalk-stammpos-comp-units"
                placeholder="z. B. h, m², Stück"
                disabled={busy}
              />
              <datalist id="kalk-stammpos-comp-units">
                {KALK_UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </Field>
            <Field label="EKT-Preis / Katalogpreis (netto je Einheit)" required className="span-2">
              <input
                type="number"
                min="0"
                step="0.01"
                value={compForm.unit_cost}
                onChange={setComp('unit_cost')}
                placeholder="z. B. 32,00"
                disabled={busy}
              />
            </Field>
          </div>
          {categoryStamm.length === 0 && categoryExternal.length === 0 && categoryKataloge.length === 0 && (
            <p className="field-hint">
              Für die Kostenart "{catMeta.label}" sind noch keine Stammdaten angelegt - der Bestandteil kann manuell erfasst
              werden oder{' '}
              <a href="/kalkulation?tab=stammdaten" className="inline-link">
                Stammdaten pflegen
              </a>
              .
            </p>
          )}
          <div className="kalk-item-preview kalk-item-preview-calc">
            <div>
              <span>EKT je Einheit</span>
              <strong>{compPreview ? fmtEuro(compPreview.base) : '–'}</strong>
              <span className="cell-sub">
                EP {compPreview ? fmtEuroUnit(compPreview.baseUnitPrice) : '–'} × Menge
              </span>
            </div>
            <div>
              <span>BGK je Einheit</span>
              <strong>{compPreview ? fmtEuro(compPreview.bgk) : '–'}</strong>
              <span className="cell-sub">{compPreview ? `${fmtNum(compPreview.rates.bgk, 2)} %` : '–'}</span>
            </div>
            <div>
              <span>AGK je Einheit</span>
              <strong>{compPreview ? fmtEuro(compPreview.agk) : '–'}</strong>
              <span className="cell-sub">{compPreview ? `${fmtNum(compPreview.rates.agk, 2)} %` : '–'}</span>
            </div>
            <div>
              <span>WuG je Einheit</span>
              <strong>{compPreview ? fmtEuro(compPreview.wug) : '–'}</strong>
              <span className="cell-sub">{compPreview ? `${fmtNum(compPreview.rates.wug, 2)} %` : '–'}</span>
            </div>
            <div>
              <span>EP Verkauf (je Einheit)</span>
              <strong>{compPreview ? fmtEuroUnit(compPreview.epUnit) : '–'}</strong>
            </div>
            <div>
              <span>Netto je Einheit</span>
              <strong>{compPreview ? fmtEuro(compPreview.net) : '–'}</strong>
            </div>
          </div>
          {compError && <div className="alert alert-error">{compError}</div>}
          <div className="form-actions kalk-comp-actions">
            {editingKey && (
              <button type="button" className="btn btn-ghost" onClick={resetCompForm} disabled={busy}>
                Bearbeiten abbrechen
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={saveComponent} disabled={busy}>
              {editingKey ? 'Bestandteil aktualisieren' : 'Bestandteil hinzufügen'}
            </button>
          </div>
        </div>

        <div className="kalk-sp-summary">
          <h4>Vorkalkulierter Preis je 1 Einheit ({form.unit || 'Einheit'})</h4>
          <div className="kalk-item-preview kalk-item-preview-calc">
            <div>
              <span>EKT</span>
              <strong>{fmtEuro(summary.base)}</strong>
              <span className="cell-sub">Summe Einzelkosten der Teilleistungen</span>
            </div>
            <div>
              <span>BGK</span>
              <strong>{fmtEuro(summary.bgk)}</strong>
              <span className="cell-sub">Baustellengemeinkosten</span>
            </div>
            <div>
              <span>AGK</span>
              <strong>{fmtEuro(summary.agk)}</strong>
              <span className="cell-sub">Allgemeine Geschäftskosten</span>
            </div>
            <div>
              <span>WuG</span>
              <strong>{fmtEuro(summary.wug)}</strong>
              <span className="cell-sub">Wagnis und Gewinn</span>
            </div>
            <div>
              <span>EP netto (je Einheit)</span>
              <strong>{fmtEuroUnit(summary.net)}</strong>
              <span className="cell-sub">vorkalkulierter Preis</span>
            </div>
            <div>
              <span>Ansatz</span>
              <strong className="kalk-sp-ansatz-name">{ansatzLabel}</strong>
              <span className="cell-sub">Zuschläge für die Vorkalkulation</span>
            </div>
          </div>
          <p className="field-hint">
            Wird die Stammdatenposition in einer LV-Position verwendet, werden ihre Bestandteile als Teilleistungen (Menge
            je LE) übernommen und dort mit dem Kalkulationsansatz des LV bzw. der Position berechnet.
          </p>
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Stammdatenposition anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
