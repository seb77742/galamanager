import { useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { fmtEuro, fmtEuroUnit, fmtNum } from '../lib/format.js';
import {
  KALK_CATEGORIES,
  KALK_CATEGORY_MAP,
  KALK_UNITS,
  calcComponent,
  normalizeAnsatz,
  plantModeLabel,
} from '../lib/kalkulation.js';
import { ConfirmDialog, Field, Modal } from './ui.jsx';
import { PositionOverrideForm } from './KalkulationAnsatz.jsx';

const EMPTY_COMPONENT_FORM = {
  category: 'lohn',
  stammdaten_id: '',
  description: '',
  quantity: '1',
  unit: '',
  unit_cost: '',
};

function CompCategoryBadge({ category }) {
  const c = KALK_CATEGORY_MAP[category] || { label: category || '–', tone: 'gray' };
  return (
    <span className={`badge badge-${c.tone}`}>
      <span className="badge-dot" />
      {c.label}
    </span>
  );
}

const POSITION_TYPES_MAP = {
  normal: 'Normalposition',
  bedarf: 'Bedarfs-/Eventualposition',
  wahl: 'Wahl-/Alternativposition',
  zulage: 'Zulageposition',
};

// LV-Position nach DATAflor kalkulieren: Teilleistungen (Bestandteile) aus Stammdaten/manuel,
// Zuschlagskalkulation 1/2 aus dem Kalkulationsansatz (LV bzw. abweichend je Position)
export default function KalkulationPositionCalc({ kalkulation, position, stammdaten, onClose, onChanged }) {
  const toast = useToast();
  const ansatz = normalizeAnsatz(kalkulation.ansatz);
  const override = position.ansatz_override || null;
  const method = ansatz.method;
  const [form, setForm] = useState(EMPTY_COMPONENT_FORM);
  const [editingId, setEditingId] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deletingComp, setDeletingComp] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  function resetForm() {
    setEditingId(null);
    setForm(EMPTY_COMPONENT_FORM);
    setError('');
  }

  function onChangeCategory(e) {
    const next = e.target.value;
    setForm((f) => {
      const st = f.stammdaten_id ? stammdaten.find((s) => String(s.id) === f.stammdaten_id) : null;
      return { ...f, category: next, stammdaten_id: st && st.category === next ? f.stammdaten_id : '' };
    });
  }

  function onPickStamm(e) {
    const value = e.target.value;
    const s = stammdaten.find((x) => String(x.id) === value);
    if (!s) {
      setForm((f) => ({ ...f, stammdaten_id: '' }));
      return;
    }
    setForm((f) => ({
      ...f,
      category: s.category,
      stammdaten_id: value,
      description: s.name,
      unit: s.unit,
      unit_cost: String(s.unit_price),
      quantity: f.quantity === '' ? '1' : f.quantity,
    }));
  }

  function startEdit(comp) {
    setEditingId(comp.id);
    setError('');
    setForm({
      category: comp.category,
      stammdaten_id: comp.stammdaten_id ? String(comp.stammdaten_id) : '',
      description: comp.description || '',
      quantity: String(comp.quantity ?? ''),
      unit: comp.unit || '',
      unit_cost: String(comp.unit_cost ?? ''),
    });
  }

  const catMeta = KALK_CATEGORY_MAP[form.category] || KALK_CATEGORIES[0];
  const cost = Number(String(form.unit_cost).replace(',', '.'));
  const qty = Number(String(form.quantity).replace(',', '.'));
  const validNumbers = form.unit_cost.trim() !== '' && Number.isFinite(cost) && form.quantity.trim() !== '' && Number.isFinite(qty);
  const preview = validNumbers
    ? calcComponent({ category: form.category, quantity: qty, unitCost: cost, ansatz, override })
    : null;
  const categoryStamm = stammdaten.filter((s) => s.category === form.category);

  async function submitComponent(e) {
    e.preventDefault();
    setError('');
    if (!form.description.trim()) return setError('Bitte eine Bezeichnung angeben.');
    if (!Number.isFinite(qty) || qty < 0) return setError('Bitte eine gültige Menge angeben (0 oder größer).');
    if (!Number.isFinite(cost) || cost < 0) return setError('Bitte gültige Einzelkosten angeben (0 oder größer).');
    setBusy(true);
    try {
      const body = {
        category: form.category,
        stammdaten_id: form.stammdaten_id || null,
        description: form.description,
        quantity: form.quantity,
        unit: form.unit,
        unit_cost: form.unit_cost,
      };
      if (editingId) {
        await api(`/kalkulation/${kalkulation.id}/positions/${position.id}/components/${editingId}`, {
          method: 'PUT',
          body,
        });
        toast('Bestandteil wurde aktualisiert.');
      } else {
        await api(`/kalkulation/${kalkulation.id}/positions/${position.id}/components`, { method: 'POST', body });
        toast('Bestandteil wurde hinzugefügt.');
      }
      resetForm();
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmDeleteComponent() {
    if (!deletingComp) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/kalkulation/${kalkulation.id}/positions/${position.id}/components/${deletingComp.id}`, {
        method: 'DELETE',
      });
      toast('Bestandteil wurde entfernt.');
      if (editingId === deletingComp.id) resetForm();
      setDeletingComp(null);
      onChanged();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  const methodLabel = method === 'zuschlag2' ? 'Zuschlagskalkulation 2' : 'Zuschlagskalkulation 1';

  return (
    <>
      <Modal
        title={`Position kalkulieren${position.position_no ? ` · ${position.position_no}` : ''}`}
        subtitle={position.short_text || (position.description || '').split('\n')[0] || 'LV-Position'}
        onClose={busy || deleteBusy ? undefined : onClose}
        size="xl"
      >
        <div className="kalk-pos-head">
          {position.description && position.description !== position.short_text && (
            <p className="kalk-pos-desc">{position.description}</p>
          )}
          <div className="kalk-pos-facts">
            <span>
              Menge <strong>{fmtNum(position.quantity, 2)}</strong> {position.unit || ''}
            </span>
            <span className="badge badge-gray">
              <span className="badge-dot" /> {POSITION_TYPES_MAP[position.position_type] || position.position_type}
            </span>
            <span className="badge badge-blue">
              <span className="badge-dot" /> {methodLabel}
            </span>
            {position.calculated ? (
              <span className="badge badge-green">
                <span className="badge-dot" /> kalkuliert
              </span>
            ) : (
              <span className="badge badge-amber">
                <span className="badge-dot" /> noch nicht kalkuliert
              </span>
            )}
          </div>
          <div className="kalk-pos-stats is-dataflor">
            <div>
              <span>EKT je Einheit</span>
              <strong>{fmtEuro(position.einzelkosten)}</strong>
              <span className="cell-sub">Einzelkosten der Teilleistungen</span>
            </div>
            <div>
              <span>BGK je Einheit</span>
              <strong>{fmtEuro(position.bgk)}</strong>
              <span className="cell-sub">Baustellengemeinkosten</span>
            </div>
            <div>
              <span>AGK je Einheit</span>
              <strong>{fmtEuro(position.agk)}</strong>
              <span className="cell-sub">Allgemeine Geschäftskosten</span>
            </div>
            <div>
              <span>WuG je Einheit</span>
              <strong>{fmtEuro(position.wug)}</strong>
              <span className="cell-sub">Wagnis und Gewinn</span>
            </div>
            <div>
              <span>EP netto (je Einheit)</span>
              <strong>{position.calculated ? fmtEuroUnit(position.unit_price) : '–'}</strong>
              <span className="cell-sub">Summe der Bestandteile je LE</span>
            </div>
            <div>
              <span>GP netto (Position)</span>
              <strong>{fmtEuro(position.netto)}</strong>
              <span className="cell-sub">
                {fmtNum(position.quantity, 2)} {position.unit || ''} × EP
              </span>
            </div>
          </div>
        </div>

        <PositionOverrideForm
          key={`${position.id}-${kalkulation.updated_at || ''}`}
          position={position}
          kalk={kalkulation}
          onChanged={onChanged}
        />

        <div className="kalk-comp-section">
          <h4>Teilleistungen / Kalkulationsbestandteile (je Einheit der LV-Position)</h4>
          {position.components.length === 0 ? (
            <p className="field-hint kalk-comp-empty">
              Noch keine Bestandteile – die Position ist noch nicht kalkuliert. Füge unten Teilleistungen aus den
              Stammdaten (Lohn, Gerät, Material, Sonstiges, Pflanze, Entsorgung, Fremdleistung) mit dem Mengen-/Zeitansatz
              je Einheit der LV-Position hinzu.
            </p>
          ) : (
            <div className="table-wrap">
              <table className="table kalk-comp-table">
                <thead>
                  <tr>
                    <th>Kostenart</th>
                    <th>Bezeichnung</th>
                    <th className="num">Menge je LE</th>
                    <th>Einheit</th>
                    <th className="num">EKT je LE</th>
                    <th className="num">BGK je LE</th>
                    <th className="num">AGK je LE</th>
                    <th className="num">WuG je LE</th>
                    <th className="num">EP Verkauf</th>
                    <th className="num">Netto je LE</th>
                    <th className="actions-col">Aktionen</th>
                  </tr>
                </thead>
                <tbody>
                  {position.components.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <CompCategoryBadge category={c.category} />
                      </td>
                      <td className="kalk-item-desc">{c.description}</td>
                      <td className="num nowrap">{fmtNum(c.quantity, 2)}</td>
                      <td>{c.unit || '–'}</td>
                      <td className="num nowrap">
                        {fmtEuroUnit(c.base_unit_price ?? c.unit_cost)}
                        {c.plant_mode && c.base_unit_price !== c.unit_cost && (
                          <span className="cell-sub kalk-cell-sub" title="Katalogpreis">
                            Liste {fmtEuroUnit(c.unit_cost)}
                          </span>
                        )}
                      </td>
                      <td className="num nowrap">
                        {fmtEuro(c.bgk_amount)}
                        <span className="cell-sub kalk-cell-sub">{fmtNum(c.bgk_pct, 2)} %</span>
                      </td>
                      <td className="num nowrap">
                        {fmtEuro(c.agk_amount)}
                        <span className="cell-sub kalk-cell-sub">{fmtNum(c.agk_pct, 2)} %</span>
                      </td>
                      <td className="num nowrap">
                        {fmtEuro(c.wug_amount)}
                        <span className="cell-sub kalk-cell-sub">{fmtNum(c.wug_pct, 2)} %</span>
                      </td>
                      <td className="num nowrap">{fmtEuroUnit(c.unit_price)}</td>
                      <td className="num nowrap">
                        <strong>{fmtEuro(c.net_price)}</strong>
                      </td>
                      <td className="actions-col">
                        <div className="row-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            title="Bestandteil bearbeiten"
                            onClick={() => startEdit(c)}
                            disabled={busy}
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-danger"
                            title="Bestandteil entfernen"
                            onClick={() => {
                              setDeleteError('');
                              setDeletingComp(c);
                            }}
                            disabled={busy}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <form className="kalk-comp-form" onSubmit={submitComponent}>
          <h4>{editingId ? 'Bestandteil bearbeiten' : 'Bestandteil hinzufügen'}</h4>
          <p className="field-hint">
            Alle Angaben je <strong>1 Einheit der LV-Position</strong> (Mengen-/Zeitansatz je LE, z. B. 0,10 h/m² oder
            1,05 m²/m² – nicht die Gesamtmenge der Position). Der Gesamtpreis der Position = LV-Menge × EP. Die Zuschläge
            BGK/AGK/WuG kommen aus dem Kalkulationsansatz ({methodLabel}
            {position.ansatz_override ? ', für diese Position abweichend' : ''}).
            {form.category === 'pflanze' ? ` Pflanzen: ${plantModeLabel(ansatz.plant_mode)}.` : ''}
          </p>
          <div className="form-grid form-grid-2">
            <Field label="Kostenart (Teilleistung)" required>
              <select value={form.category} onChange={onChangeCategory} disabled={busy}>
                {KALK_CATEGORIES.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Aus Stammdaten" hint="übernimmt Bezeichnung, Einheit und Preis – danach frei änderbar">
              <select value={form.stammdaten_id} onChange={onPickStamm} disabled={busy}>
                <option value="">– manuell / ohne Stammdaten –</option>
                {categoryStamm.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {fmtEuroUnit(s.unit_price)} / {s.unit}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Bezeichnung" required className="span-2">
              <input
                value={form.description}
                onChange={set('description')}
                placeholder="z. B. Facharbeiter GaLaBau oder Leistung"
                disabled={busy}
                required
              />
            </Field>
            <Field label="Menge je LE (Mengen-/Zeitansatz)" required hint="je 1 Einheit der LV-Position">
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.quantity}
                onChange={set('quantity')}
                disabled={busy}
                required
              />
            </Field>
            <Field label="Einheit" required>
              <input
                value={form.unit}
                onChange={set('unit')}
                list="kalk-comp-units"
                placeholder="z. B. h, m², Stück"
                disabled={busy}
              />
              <datalist id="kalk-comp-units">
                {KALK_UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </Field>
            <Field label="Einzelkosten / Katalogpreis (netto je Einheit)" required className="span-2">
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.unit_cost}
                onChange={set('unit_cost')}
                placeholder="z. B. 32,00"
                disabled={busy}
                required
              />
            </Field>
          </div>
          {categoryStamm.length === 0 && (
            <p className="field-hint">
              Für die Kostenart „{catMeta.label}“ sind noch keine Stammdaten angelegt – die Position kann manuell erfasst
              werden oder{' '}
              <a href="/kalkulation?tab=stammdaten" className="inline-link">
                Stammdaten pflegen
              </a>
              .
            </p>
          )}
          {form.category === 'pflanze' && <p className="field-hint">Pflanzenpreis: {plantModeLabel(ansatz.plant_mode)}</p>}
          <div className="kalk-item-preview kalk-item-preview-dataflor">
            <div>
              <span>EKT je LE</span>
              <strong>{preview ? fmtEuro(preview.base) : '–'}</strong>
              <span className="cell-sub">EP {preview ? fmtEuroUnit(preview.baseUnitPrice) : '–'} × Menge je LE</span>
            </div>
            <div>
              <span>BGK je LE</span>
              <strong>{preview ? fmtEuro(preview.bgk) : '–'}</strong>
              <span className="cell-sub">{preview ? `${fmtNum(preview.rates.bgk, 2)} %` : '–'}</span>
            </div>
            <div>
              <span>AGK je LE</span>
              <strong>{preview ? fmtEuro(preview.agk) : '–'}</strong>
              <span className="cell-sub">{preview ? `${fmtNum(preview.rates.agk, 2)} %` : '–'}</span>
            </div>
            <div>
              <span>WuG je LE</span>
              <strong>{preview ? fmtEuro(preview.wug) : '–'}</strong>
              <span className="cell-sub">{preview ? `${fmtNum(preview.rates.wug, 2)} %` : '–'}</span>
            </div>
            <div>
              <span>EP Verkauf (je LE)</span>
              <strong>{preview ? fmtEuroUnit(preview.epUnit) : '–'}</strong>
            </div>
            <div>
              <span>Netto je LE</span>
              <strong>{preview ? fmtEuro(preview.net) : '–'}</strong>
            </div>
          </div>
          {error && <div className="alert alert-error">{error}</div>}
          <div className="form-actions kalk-comp-actions">
            {editingId && (
              <button type="button" className="btn btn-ghost" onClick={resetForm} disabled={busy}>
                Bearbeiten abbrechen
              </button>
            )}
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Speichern …' : editingId ? 'Bestandteil speichern' : 'Bestandteil hinzufügen'}
            </button>
          </div>
        </form>

        <div className="form-actions kalk-comp-close">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy || deleteBusy}>
            Schließen
          </button>
        </div>
      </Modal>

      {deletingComp && (
        <ConfirmDialog
          title="Bestandteil entfernen?"
          confirmLabel="Bestandteil entfernen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeletingComp(null)}
          onConfirm={confirmDeleteComponent}
        >
          <p>
            Soll der Bestandteil <strong>„{deletingComp.description}“</strong> entfernt werden?
          </p>
          <p className="muted">Die Position wird danach neu kalkuliert.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
