import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, Pencil, Trash2 } from 'lucide-react';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { fmtEuro, fmtEuroUnit, fmtNum } from '../lib/format.js';
import {
  KALK_CATEGORIES,
  KALK_CATEGORY_MAP,
  KALK_UNITS,
  buildExternalQuellen,
  calcComponent,
  resolveStaffelPrice,
  isExternalStammdatenKey,
  normalizeAnsatz,
  plantModeLabel,
} from '../lib/kalkulation.js';
import { ConfirmDialog, Field, Modal } from './ui.jsx';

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

function positionFormFrom(p) {
  return {
    quantity: p?.quantity !== undefined && p?.quantity !== null ? String(p.quantity) : '0',
    unit: p?.unit || '',
    short_text: p?.short_text || '',
    description: p?.description || '',
  };
}

// LV-Position kalkulieren: Teilleistungen (Bestandteile) aus Stammdaten/manuel,
// Zuschlagskalkulation 1/2 aus dem Kalkulationsansatz (LV bzw. abweichend je Position)
export default function KalkulationPositionCalc({
  kalkulation,
  position,
  positions = [],
  stammdaten,
  stammdatenPositionen = [],
  materialQuellen = [],
  stockQuellen = [],
  deviceQuellen = [],
  kataloge = [],
  onSelectPosition,
  onClose,
  onChanged,
}) {
  const toast = useToast();
  const ansatz = normalizeAnsatz(kalkulation.ansatz);
  const override = position.ansatz_override || null;
  const method = ansatz.method;
  const [posBusy, setPosBusy] = useState(false);
  const [posError, setPosError] = useState('');
  const [posForm, setPosForm] = useState(() => positionFormFrom(position));
  const [statsOpen, setStatsOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_COMPONENT_FORM);
  const [editingId, setEditingId] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deletingComp, setDeletingComp] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [spId, setSpId] = useState('');
  const [spBusy, setSpBusy] = useState(false);
  const [spError, setSpError] = useState('');

  const pickedSp = stammdatenPositionen.find((s) => String(s.id) === spId) || null;
  const externalQuellen = useMemo(
    () => buildExternalQuellen({ materialQuellen, stockQuellen, deviceQuellen, kataloge }),
    [materialQuellen, stockQuellen, deviceQuellen, kataloge]
  );

  function findExternal(key) {
    if (!isExternalStammdatenKey(key)) return null;
    return [
      ...externalQuellen.material,
      ...externalQuellen.geraet,
      ...externalQuellen.kataloge.flatMap((g) => g.items),
    ].find((x) => x.key === key) || null;
  }

  const posQtyValue = posForm.quantity.trim() === '' ? 0 : Number(String(posForm.quantity).replace(',', '.'));
  const posDirty =
    posQtyValue !== (Number(position.quantity) || 0) ||
    posForm.unit.trim() !== (position.unit || '') ||
    posForm.short_text.trim() !== (position.short_text || '') ||
    posForm.description.trim() !== (position.description || '');

  // Navigation zwischen den LV-Positionen (Buttons + Pfeiltasten, außer in Eingabefeldern)
  const navPositions = positions.length > 0 ? positions : [position];
  const posIndex = navPositions.findIndex((p) => p.id === position.id);
  const hasPrev = posIndex > 0;
  const hasNext = posIndex >= 0 && posIndex < navPositions.length - 1;
  const navBusy = busy || spBusy || deleteBusy || posBusy || posDirty || Boolean(deletingComp);

  useEffect(() => {
    const list = positions.length > 0 ? positions : [position];
    const onKeyDown = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const target = e.target;
      const tag = (target?.tagName || '').toLowerCase();
      // In Eingabefeldern (Cursor/Select/Auswahl) Pfeiltasten nicht abfangen
      if (target?.isContentEditable || tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (navBusy) return;
      const idx = list.findIndex((p) => p.id === position.id);
      if (idx < 0) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        if (idx <= 0) return;
        e.preventDefault();
        onSelectPosition?.(list[idx - 1].id);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        if (idx >= list.length - 1) return;
        e.preventDefault();
        onSelectPosition?.(list[idx + 1].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [positions, position, navBusy, onSelectPosition]);

  const set = (key) => (e) => {
    const value = e.target.value;
    setForm((f) => {
      if (key === 'quantity') {
        const ext = findExternal(f.stammdaten_id);
        if (ext?.staffelpreise?.length) {
          return {
            ...f,
            quantity: value,
            unit_cost: String(resolveStaffelPrice(ext.price, ext.staffelpreise, value)),
          };
        }
      }
      return { ...f, [key]: value };
    });
  };
  const setPos = (key) => (e) => {
    setPosError('');
    setPosForm((f) => ({ ...f, [key]: e.target.value }));
  };

  function resetPositionForm() {
    setPosForm(positionFormFrom(position));
    setPosError('');
  }

  async function submitPosition(e) {
    e.preventDefault();
    setPosError('');
    const qty = posForm.quantity.trim() === '' ? 0 : Number(String(posForm.quantity).replace(',', '.'));
    if (!Number.isFinite(qty) || qty < 0) {
      setPosError('Bitte eine gültige Menge angeben (0 oder größer).');
      return;
    }
    if (!posForm.short_text.trim() && !posForm.description.trim()) {
      setPosError('Bitte Kurz- oder Langtext angeben.');
      return;
    }
    setPosBusy(true);
    try {
      const res = await api(`/kalkulation/${kalkulation.id}/positions/${position.id}`, {
        method: 'PUT',
        body: {
          quantity: qty,
          unit: posForm.unit,
          short_text: posForm.short_text,
          description: posForm.description,
          position_type: position.position_type || 'normal',
        },
      });
      if (res?.position) setPosForm(positionFormFrom(res.position));
      toast('Positionsdaten wurden aktualisiert.');
      onChanged();
    } catch (err) {
      setPosError(err.message || 'Positionsdaten konnten nicht gespeichert werden.');
    } finally {
      setPosBusy(false);
    }
  }

  function resetForm() {
    setEditingId(null);
    setForm(EMPTY_COMPONENT_FORM);
    setError('');
    setFormOpen(false);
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
    if (isExternalStammdatenKey(value)) {
      const ext = [
        ...externalQuellen.material,
        ...externalQuellen.geraet,
        ...externalQuellen.kataloge.flatMap((g) => g.items),
      ].find((x) => x.key === value);
      if (!ext) {
        setForm((f) => ({ ...f, stammdaten_id: '' }));
        return;
      }
      setForm((f) => {
        const quantity = f.quantity === '' ? '1' : f.quantity;
        return {
          ...f,
          stammdaten_id: value,
          description: ext.name,
          unit: ext.unit,
          unit_cost: String(resolveStaffelPrice(ext.price, ext.staffelpreise, quantity)),
          quantity,
        };
      });
      return;
    }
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
    setFormOpen(true);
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
  const categoryExternal =
    form.category === 'material'
      ? externalQuellen.material
      : form.category === 'geraet'
        ? externalQuellen.geraet
        : [];
  const categoryKataloge = externalQuellen.kataloge
    .map((g) => ({ ...g, items: g.items.filter((it) => it.category === form.category) }))
    .filter((g) => g.items.length > 0);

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
        stammdaten_id:
          form.stammdaten_id && !isExternalStammdatenKey(form.stammdaten_id) ? form.stammdaten_id : null,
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

  async function addFromStammdatenPosition() {
    setSpError('');
    if (!spId) return setSpError('Bitte eine Stammdatenposition auswählen.');
    setSpBusy(true);
    try {
      const res = await api(
        `/kalkulation/${kalkulation.id}/positions/${position.id}/components/from-stammdatenposition`,
        { method: 'POST', body: { stammdaten_position_id: Number(spId) } }
      );
      toast(
        `Stammdatenposition „${res.stammdaten_position?.description || 'Stammdatenposition'}“ mit ${
          res.components?.length || 0
        } Bestandteilen übernommen.`
      );
      setSpId('');
      onChanged();
    } catch (err) {
      setSpError(err.message);
    } finally {
      setSpBusy(false);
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
        onClose={busy || deleteBusy || spBusy || posBusy ? undefined : onClose}
        size="xl"
        footer={
          <>
            <div className="kalk-pos-nav">
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => hasPrev && onSelectPosition?.(navPositions[posIndex - 1].id)}
                disabled={!hasPrev || navBusy}
                title={
                  posDirty
                    ? 'Erst Positionsdaten speichern oder zurücksetzen'
                    : 'Vorherige Position (Pfeiltaste links)'
                }
                aria-label="Vorherige Position"
              >
                <ChevronLeft size={16} /> Vorherige
              </button>
              <span className="kalk-pos-nav-count">
                Position {posIndex >= 0 ? posIndex + 1 : 1} von {navPositions.length}
                <span className="cell-sub"> · Pfeiltasten ← →</span>
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => hasNext && onSelectPosition?.(navPositions[posIndex + 1].id)}
                disabled={!hasNext || navBusy}
                title={
                  posDirty
                    ? 'Erst Positionsdaten speichern oder zurücksetzen'
                    : 'Nächste Position (Pfeiltaste rechts)'
                }
                aria-label="Nächste Position"
              >
                Nächste <ChevronRight size={16} />
              </button>
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onClose}
              disabled={busy || deleteBusy || spBusy || posBusy}
            >
              Schließen
            </button>
          </>
        }
      >
        <div className="kalk-pos-head">
          <div className="kalk-pos-facts">
            <span className="kalk-pos-edit-heading">Positionsdaten anpassen</span>
            <span className="badge badge-gray">
              <span className="badge-dot" /> {POSITION_TYPES_MAP[position.position_type] || position.position_type}
            </span>
            <span className="badge badge-blue">
              <span className="badge-dot" /> {methodLabel}
            </span>
            {position.has_price_override && (
              <span
                className="badge badge-amber"
                title="EP netto ist im LV manuell überschrieben – im EP-Feld leeren, um wieder aus Bestandteilen zu kalkulieren."
              >
                <span className="badge-dot" /> EP manuell
              </span>
            )}
            <span
              className="kalk-pos-hours"
              title="Kalkulierte Lohnstunden für die Gesamtmenge (LV-Menge × Lohnansatz je Einheit)"
            >
              Stunden gesamt <strong>{fmtNum(position.lohn_hours, 2)} h</strong>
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
          <form className="kalk-pos-edit-form" onSubmit={submitPosition}>
            <div className="form-grid kalk-pos-edit-grid">
              <Field label="Menge">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={posForm.quantity}
                  onChange={setPos('quantity')}
                  disabled={posBusy || busy}
                />
              </Field>
              <Field label="Einheit">
                <input
                  value={posForm.unit}
                  onChange={setPos('unit')}
                  list="kalk-calc-pos-units"
                  placeholder="z. B. m²"
                  disabled={posBusy || busy}
                />
                <datalist id="kalk-calc-pos-units">
                  {KALK_UNITS.map((u) => (
                    <option key={u} value={u} />
                  ))}
                </datalist>
              </Field>
              <Field label="Kurztext" className="kalk-pos-edit-short">
                <input
                  value={posForm.short_text}
                  onChange={setPos('short_text')}
                  placeholder="Kurzbezeichnung der Leistung"
                  disabled={posBusy || busy}
                />
              </Field>
              <Field label="Langtext / Beschreibung" className="span-all">
                <textarea
                  rows={3}
                  value={posForm.description}
                  onChange={setPos('description')}
                  placeholder="Ausführliche Leistungsbeschreibung der LV-Position"
                  disabled={posBusy || busy}
                />
              </Field>
            </div>
            {posError && <div className="alert alert-error kalk-pos-edit-alert">{posError}</div>}
            <div className="kalk-pos-edit-actions">
              <span className="kalk-pos-edit-state">
                {posDirty
                  ? 'Ungespeicherte Änderungen – bitte speichern oder zurücksetzen, bevor du die Position wechselst.'
                  : 'Menge, Einheit sowie Kurz- und Langtext der LV-Position bearbeiten'}
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={resetPositionForm}
                disabled={!posDirty || posBusy || busy}
              >
                Zurücksetzen
              </button>
              <button type="submit" className="btn btn-sm btn-primary" disabled={!posDirty || posBusy || busy}>
                {posBusy ? 'Speichern …' : 'Positionsdaten speichern'}
              </button>
            </div>
          </form>
          <div className="kalk-pos-stats-wrap">
            <button
              type="button"
              className="kalk-pos-stats-toggle"
              aria-expanded={statsOpen}
              aria-controls="kalk-pos-stats"
              onClick={() => setStatsOpen((v) => !v)}
            >
              <span className="kalk-pos-stats-toggle-label">
                <span className="kalk-pos-stats-toggle-title">Kalkulationswerte (6 Felder)</span>
                <span className="kalk-pos-stats-toggle-fields">EKT · BGK · AGK · WuG · EP netto · GP netto</span>
              </span>
              <span className={`kalk-pos-stats-chevron ${statsOpen ? '' : 'is-collapsed'}`}>
                <ChevronDown size={16} />
              </span>
            </button>
            {statsOpen && (
              <div className="kalk-pos-stats is-kalk" id="kalk-pos-stats">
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
            )}
          </div>
        </div>

        <div className="kalk-sp-pick">
          <div>
            <h4>Aus Stammdatenposition übernehmen</h4>
            <p className="field-hint">
              Übernimmt alle vorkalkulierten Bestandteile (Menge je LE) einer Stammdatenposition in diese LV-Position. Die
              Preise werden hier mit dem Kalkulationsansatz des LV bzw. der Position berechnet.
            </p>
          </div>
          {stammdatenPositionen.length === 0 ? (
            <p className="field-hint kalk-sp-pick-empty">
              Noch keine Stammdatenpositionen angelegt –{' '}
              <a href="/kalkulation?tab=stammdaten" className="inline-link">
                Stammdatenpositionen pflegen
              </a>
              .
            </p>
          ) : (
            <div className="kalk-sp-pick-row">
              <select
                value={spId}
                onChange={(e) => {
                  setSpId(e.target.value);
                  setSpError('');
                }}
                disabled={spBusy || busy}
                aria-label="Stammdatenposition auswählen"
              >
                <option value="">Stammdatenposition wählen …</option>
                {stammdatenPositionen.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.description} · {sp.unit} · {sp.component_count} {sp.component_count === 1 ? 'Bestandteil' : 'Bestandteile'}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-primary"
                onClick={addFromStammdatenPosition}
                disabled={!spId || spBusy || busy}
              >
                {spBusy ? 'Wird übernommen …' : 'Bestandteile übernehmen'}
              </button>
            </div>
          )}
          {pickedSp && (
            <p className="field-hint kalk-sp-pick-info">
              {pickedSp.component_count} Bestandteile je 1 {pickedSp.unit}:{' '}
              {pickedSp.components
                .map(
                  (c) =>
                    `${KALK_CATEGORY_MAP[c.category]?.label || c.category} ${c.description} (${fmtNum(c.quantity, 2)} ${
                      c.unit || ''
                    } × ${fmtEuroUnit(c.unit_cost)})`
                )
                .join(' · ')}
            </p>
          )}
          {spError && <div className="alert alert-error">{spError}</div>}
        </div>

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

        <form className={`kalk-comp-form ${formOpen ? 'is-open' : 'is-collapsed'}`} onSubmit={submitComponent}>
          <button
            type="button"
            className="kalk-comp-form-toggle"
            aria-expanded={formOpen}
            aria-controls="kalk-comp-form-body"
            onClick={() => setFormOpen((v) => !v)}
          >
            <span className="kalk-comp-form-toggle-label">
              <span className="kalk-comp-form-toggle-title">
                {editingId ? 'Bestandteil bearbeiten' : 'Bestandteil hinzufügen'}
              </span>
              <span className="kalk-comp-form-toggle-sub">
                {formOpen
                  ? 'Klicken zum Einklappen'
                  : editingId
                    ? 'Klicken zum Bearbeiten'
                    : 'Klicken zum Ausfüllen – Kostenart, Bezeichnung, Menge je LE, Einheit und EKT-Preis'}
              </span>
            </span>
            <span className={`kalk-comp-form-chevron ${formOpen ? '' : 'is-collapsed'}`}>
              <ChevronDown size={16} />
            </span>
          </button>
          {formOpen && (
            <div className="kalk-comp-form-body" id="kalk-comp-form-body">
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
            <Field
              label="Aus Stammdaten"
              hint="übernimmt Bezeichnung, Einheit und Preis – danach frei änderbar; enthält auch Material, Lagermaterial und Geräte mit Preis aus den Hauptbereichen"
            >
              <select value={form.stammdaten_id} onChange={onPickStamm} disabled={busy}>
                <option value="">– manuell / ohne Stammdaten –</option>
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
                      form.category === 'material'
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
          {categoryStamm.length === 0 && categoryExternal.length === 0 && categoryKataloge.length === 0 && (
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
          <div className="kalk-item-preview kalk-item-preview-calc">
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
            </div>
          )}
        </form>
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
