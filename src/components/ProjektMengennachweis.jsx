import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Pencil,
  Trash2,
  RefreshCw,
  Ruler,
  CheckCircle2,
  RotateCcw,
  Star,
  Copy,
  Layers,
  AlertTriangle,
  Download,
  LoaderCircle,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../hooks/useToast.js';
import { fmtDate, fmtEuro, fmtEuroUnit, fmtNum, todayISO } from '../lib/format.js';
import {
  MENGEN_FORMELN,
  MENGEN_FORMEL_MAP,
  evaluateMengenFormel,
  formatMengenFormelText,
  computeMengenVergleich,
} from '../../shared/mengennachweisFormeln.js';
import { sortiereMengenzeilen, sortiereNachOrdnungszahl } from '../../shared/ordnungszahl.js';
import { ConfirmDialog, EmptyState, Field, Loading, Modal } from './ui.jsx';

const STATUS_META = {
  entwurf: { label: 'Entwurf', tone: 'gray' },
  geprueft: { label: 'Geprüft', tone: 'green' },
};

const fmtQty = (v) => new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 }).format(Number(v) || 0);
const fmtQtySigned = (v) => {
  const n = Number(v) || 0;
  return `${n > 0 ? '+' : ''}${fmtQty(n)}`;
};

function initialFormulaValues(def) {
  const out = {};
  for (const f of def?.fields || []) {
    if (f.default !== undefined) out[f.key] = String(f.default);
  }
  return out;
}

function SheetModal({ projectId, sheet, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(sheet);
  const [form, setForm] = useState(() => ({
    title: sheet?.title || '',
    measured_on: sheet?.measured_on || todayISO(),
    note: sheet?.note || '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.title.trim()) return setError('Bitte eine Bezeichnung für den Mengennachweis angeben.');
    setBusy(true);
    try {
      const body = { title: form.title.trim(), measured_on: form.measured_on || null, note: form.note };
      if (isEdit) {
        await api(`/aufmass/sheets/${sheet.id}`, { method: 'PUT', body });
        toast('Mengennachweis wurde aktualisiert.');
      } else {
        await api('/aufmass', { method: 'POST', body: { ...body, project_id: projectId } });
        toast('Mengennachweis wurde angelegt.');
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={isEdit ? 'Mengennachweis bearbeiten' : 'Neuer Mengennachweis'}
      subtitle="Mehrere Mengennachweise je Projekt möglich – z. B. je Aufmaßstand oder Abschlag · Mengenermittlung nach REB 23.003"
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <Field label="Bezeichnung" required>
          <input
            value={form.title}
            onChange={set('title')}
            placeholder="z. B. 1. Aufmaß Hof / Zufahrt"
            required
            autoFocus
          />
        </Field>
        <div className="form-grid form-grid-2">
          <Field label="Aufmaßdatum" required>
            <input type="date" value={form.measured_on} onChange={set('measured_on')} required />
          </Field>
          <Field label="Notiz" hint="optional">
            <input value={form.note} onChange={set('note')} placeholder="z. B. vor Ort mit Bauherr aufgenommen" />
          </Field>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Mengennachweis anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function SummaryModal({ projectId, summary, sheets, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(summary);
  const [form, setForm] = useState(() => ({
    name: summary?.name || '',
    note: summary?.note || '',
  }));
  const [sheetIds, setSheetIds] = useState(() => (summary?.sheet_ids || []).map(Number));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  function toggleSheet(id) {
    setSheetIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Bitte eine Bezeichnung für die Zusammenfassung angeben.');
    setBusy(true);
    try {
      const body = { name: form.name.trim(), note: form.note.trim(), sheet_ids: sheetIds };
      if (isEdit) {
        await api(`/aufmass/summaries/${summary.id}`, { method: 'PUT', body });
        toast('Zusammenfassung wurde aktualisiert.');
      } else {
        await api('/aufmass/summaries', { method: 'POST', body: { ...body, project_id: projectId } });
        toast('Zusammenfassung wurde angelegt.');
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={isEdit ? 'Zusammenfassung bearbeiten' : 'Neue Zusammenfassung'}
      subtitle="Mehrere Mengennachweise zu einer Mengennachweiszusammenfassung bündeln"
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <Field label="Bezeichnung" required>
          <input
            value={form.name}
            onChange={set('name')}
            placeholder="z. B. Gesamtaufstellung Schlussrechnung"
            required
            autoFocus
          />
        </Field>
        <Field label="Notiz" hint="optional">
          <input value={form.note} onChange={set('note')} placeholder="z. B. AR 1–3 zusammengefasst" />
        </Field>
        <div className="field">
          <span className="field-label">Enthaltene Mengennachweise</span>
          {sheets.length === 0 ? (
            <div className="form-static">Noch keine Mengennachweise vorhanden.</div>
          ) : (
            <div className="mn-check-list">
              {sheets.map((s) => (
                <label key={s.id} className="checkline">
                  <input type="checkbox" checked={sheetIds.includes(s.id)} onChange={() => toggleSheet(s.id)} />
                  <span>
                    <strong>{s.title}</strong>{' '}
                    <span className="cell-sub">
                      · {fmtDate(s.measured_on)}
                      {s.is_active ? ' · aktiv' : ''} · {s.items.length} {s.items.length === 1 ? 'Zeile' : 'Zeilen'}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Zusammenfassung anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ItemModal({ sheet, item, lvItems, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(item);
  const [form, setForm] = useState(() => {
    const key = item?.formula_key || (item ? 'freie_menge' : 'rechteck');
    const def = MENGEN_FORMEL_MAP[key] || MENGEN_FORMEL_MAP.rechteck;
    let values;
    if (item?.formula_values && Object.keys(item.formula_values).length > 0) {
      values = Object.fromEntries(Object.entries(item.formula_values).map(([k, v]) => [k, String(v ?? '')]));
    } else if (item) {
      values = key === 'freie_menge' ? { menge: String(item.quantity ?? '') } : initialFormulaValues(def);
    } else {
      values = initialFormulaValues(def);
    }
    return {
      lv_item_id: item?.lv_item_id ? String(item.lv_item_id) : '',
      formula_key: key,
      formula_values: values,
      reference_kind: item?.reference_kind || (key === 'kommentar' ? 'kommentar' : 'menge'),
      description: item?.description || '',
      unit: item?.unit || def?.defaultUnit || '',
      note: item?.note || '',
    };
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const formulaDef = MENGEN_FORMEL_MAP[form.formula_key] || MENGEN_FORMEL_MAP.rechteck;
  const selectedLv = form.lv_item_id ? lvItems.find((li) => String(li.id) === String(form.lv_item_id)) : null;

  const preview = useMemo(() => {
    try {
      const res = evaluateMengenFormel(form.formula_key, form.formula_values);
      return { ok: true, ...res };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }, [form.formula_key, form.formula_values]);

  const missingFormulaInputs =
    form.formula_key !== 'kommentar' &&
    formulaDef.fields.some((fld) =>
      fld.type === 'text'
        ? !String(form.formula_values?.[fld.key] ?? '').trim()
        : String(form.formula_values?.[fld.key] ?? '').trim() === '' && fld.default === undefined
    );

  function changeFormula(e) {
    const key = e.target.value;
    const def = MENGEN_FORMEL_MAP[key] || MENGEN_FORMEL_MAP.rechteck;
    setForm((f) => {
      const oldDef = MENGEN_FORMEL_MAP[f.formula_key];
      const oldFieldKeys = new Set((oldDef?.fields || []).map((x) => x.key));
      const values = {};
      for (const fld of def.fields) {
        if (f.formula_values?.[fld.key] !== undefined && oldFieldKeys.has(fld.key)) {
          values[fld.key] = f.formula_values[fld.key];
        } else if (fld.default !== undefined) {
          values[fld.key] = String(fld.default);
        }
      }
      let unit = f.unit;
      if (selectedLv) unit = selectedLv.unit || '';
      else if (!unit || unit === oldDef?.defaultUnit) unit = def.defaultUnit || '';
      return {
        ...f,
        formula_key: key,
        formula_values: values,
        reference_kind:
          key === 'kommentar' ? 'kommentar' : f.reference_kind === 'kommentar' ? 'menge' : f.reference_kind,
        unit,
      };
    });
  }

  function setValue(fieldKey, value) {
    setForm((f) => ({ ...f, formula_values: { ...f.formula_values, [fieldKey]: value } }));
  }

  function pickLv(e) {
    const value = e.target.value;
    const lv = value ? lvItems.find((li) => String(li.id) === value) : null;
    setForm((f) => ({
      ...f,
      lv_item_id: value,
      description: f.description.trim() ? f.description : lv ? lv.short_text || lv.description || '' : f.description,
      unit: lv ? lv.unit || '' : f.unit,
    }));
  }

  const effectiveUnit = selectedLv ? selectedLv.unit || '' : form.unit;

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!preview.ok) return setError(preview.error);
    if (form.formula_key === 'kommentar' && !form.description.trim()) {
      return setError('Bitte einen Kommentartext angeben.');
    }
    setBusy(true);
    try {
      const body = {
        lv_item_id: form.lv_item_id ? Number(form.lv_item_id) : null,
        description: form.description.trim(),
        formula_key: form.formula_key,
        formula_values: form.formula_key === 'kommentar' ? {} : preview.values,
        reference_kind: form.formula_key === 'kommentar' ? 'kommentar' : form.reference_kind,
        unit: effectiveUnit || '',
        note: form.note.trim(),
      };
      if (isEdit) {
        await api(`/aufmass/items/${item.id}`, { method: 'PUT', body });
        toast('Mengenzeile wurde aktualisiert.');
      } else {
        await api(`/aufmass/sheets/${sheet.id}/items`, { method: 'POST', body });
        toast('Mengenzeile wurde hinzugefügt.');
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={isEdit ? 'Mengenzeile bearbeiten' : 'Mengenzeile hinzufügen'}
      subtitle={`Mengennachweis: ${sheet.title}`}
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field
            label="LV-Position"
            hint="Position, zu der die Menge gehört (leer = freie Zeile ohne LV-Bezug)"
            className="span-2"
          >
            <select value={form.lv_item_id} onChange={pickLv}>
              <option value="">Keine LV-Position (freie Zeile)</option>
              {lvItems.map((li) => (
                <option key={li.id} value={String(li.id)}>
                  {[li.position_no, li.short_text || li.description].filter(Boolean).join(' · ')} ({fmtQty(li.quantity)} {li.unit})
                </option>
              ))}
            </select>
          </Field>

          <Field label="Formel" required>
            <select value={form.formula_key} onChange={changeFormula} required>
              {MENGEN_FORMELN.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Zeilenart"
            hint={
              form.formula_key === 'kommentar'
                ? 'Kommentarzeilen zählen nicht zur Menge.'
                : 'Hilfswerte (H) werden angezeigt, zählen aber nicht zur Positionsmenge.'
            }
          >
            {form.formula_key === 'kommentar' ? (
              <div className="form-static">Kommentarzeile (keine Menge)</div>
            ) : (
              <select
                value={form.reference_kind === 'kommentar' ? 'menge' : form.reference_kind}
                onChange={(e) => setForm((f) => ({ ...f, reference_kind: e.target.value }))}
              >
                <option value="menge">Mengenzeile (zählt zur Positionsmenge)</option>
                <option value="hilfswert">Hilfswert (H) – zählt nicht zur Positionsmenge</option>
              </select>
            )}
          </Field>

          {formulaDef.fields.length > 0 && (
            <div className="span-2 mn-formula-fields">
              <div className="form-grid form-grid-2">
                {formulaDef.fields.map((fld) => (
                  <Field
                    key={fld.key}
                    label={`${fld.label}${fld.unit ? ` (${fld.unit})` : ''}`}
                    hint={fld.key === 'anzahl' ? 'optional – Standard 1' : undefined}
                  >
                    {fld.type === 'text' ? (
                      <input
                        value={form.formula_values?.[fld.key] ?? ''}
                        onChange={(e) => setValue(fld.key, e.target.value)}
                        placeholder={fld.placeholder || ''}
                      />
                    ) : (
                      <input
                        type="number"
                        min="0"
                        step="0.001"
                        value={form.formula_values?.[fld.key] ?? ''}
                        onChange={(e) => setValue(fld.key, e.target.value)}
                        placeholder={fld.key === 'anzahl' ? '1' : fld.label}
                      />
                    )}
                  </Field>
                ))}
              </div>
            </div>
          )}

          <div className="span-2 mn-result">
            {form.formula_key === 'kommentar' ? (
              <span className="cell-sub">Kommentarzeile – keine Menge</span>
            ) : preview.ok ? (
              <>
                <span>Ergebnis</span>
                <strong>
                  {fmtQty(preview.quantity)} {effectiveUnit}
                </strong>
                {preview.ansatz && (
                  <span className="cell-sub" title="Rechenansatz nach REB 23.003">
                    REB-Ansatz: {preview.ansatz}
                  </span>
                )}
                {form.reference_kind === 'hilfswert' && <span className="badge badge-amber">Hilfswert (H)</span>}
              </>
            ) : (
              <span className="cell-sub">
                {missingFormulaInputs ? (
                  'Bitte Werte für die Formel eingeben.'
                ) : (
                  <>
                    <AlertTriangle size={14} /> {preview.error}
                  </>
                )}
              </span>
            )}
          </div>

          <Field label="Einheit" hint={selectedLv ? 'aus der LV-Position übernommen' : 'optional – Standard aus der Formel'}>
            <input
              value={effectiveUnit}
              onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
              readOnly={Boolean(selectedLv)}
              placeholder={formulaDef.defaultUnit || 'z. B. m²'}
            />
          </Field>

          <Field
            label={form.formula_key === 'kommentar' ? 'Kommentar' : 'Beschreibung / Bemerkung'}
            required={form.formula_key === 'kommentar'}
            hint={form.formula_key === 'kommentar' ? 'Pflicht bei Kommentarzeilen' : 'optional'}
            className="span-2"
          >
            <input
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder={
                form.formula_key === 'kommentar'
                  ? 'z. B. Abzug wegen Baustelleneinrichtung'
                  : 'z. B. Pflasterfläche Hof, 2 Rechtecke'
              }
            />
          </Field>
          <Field label="Notiz" hint="optional" className="span-2">
            <input
              value={form.note}
              onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
              placeholder="z. B. Aufmaß mit Bauherr abgestimmt"
            />
          </Field>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Mengenzeile hinzufügen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Mengennachweis: mehrere Mengennachweise je Projekt, formelbasierte Mengenzeilen,
// Zusammenfassungen und Mengen-Soll/Ist-Vergleich je LV-Position
export default function ProjektMengennachweis({ projectId, onArchived }) {
  const toast = useToast();
  const [data, setData] = useState({ sheets: [], summaries: [], lv_items: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [sheetModal, setSheetModal] = useState(null);
  const [itemModal, setItemModal] = useState(null);
  const [summaryModal, setSummaryModal] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [source, setSource] = useState('active');

  useEffect(() => {
    let alive = true;
    api(`/aufmass?project_id=${projectId}`)
      .then((d) => {
        if (!alive) return;
        setData({
          sheets: (d.sheets || []).map((s) => ({ ...s, items: sortiereMengenzeilen(s.items || []) })),
          summaries: d.summaries || [],
          lv_items: sortiereNachOrdnungszahl(d.lv_items || [], (li) => li.position_no),
        });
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

  const reload = () => setReloadKey((k) => k + 1);

  const { sheets, summaries, lv_items: lvItems } = data;
  const activeSheet = sheets.find((s) => s.is_active) || null;
  const totalLines = sheets.reduce((sum, s) => sum + s.items.length, 0);

  const selectedSheetIds = useMemo(() => {
    if (source === 'all') return sheets.map((s) => s.id);
    if (source === 'active') return activeSheet ? [activeSheet.id] : [];
    if (source.startsWith('sheet:')) {
      const id = Number(source.slice(6));
      return sheets.some((s) => s.id === id) ? [id] : [];
    }
    if (source.startsWith('summary:')) {
      const id = Number(source.slice(8));
      return summaries.find((s) => s.id === id)?.sheet_ids || [];
    }
    return [];
  }, [source, sheets, activeSheet, summaries]);

  const vergleich = useMemo(
    () => computeMengenVergleich(lvItems, sheets, selectedSheetIds),
    [lvItems, sheets, selectedSheetIds]
  );

  const sourceLabel = useMemo(() => {
    if (source === 'active') return activeSheet ? `Aktiv: ${activeSheet.title}` : 'Kein aktiver Mengennachweis';
    if (source === 'all') return `Alle Mengennachweise (${sheets.length})`;
    if (source.startsWith('sheet:')) {
      const id = Number(source.slice(6));
      return sheets.find((s) => s.id === id)?.title || 'Mengennachweis';
    }
    if (source.startsWith('summary:')) {
      const id = Number(source.slice(8));
      return summaries.find((s) => s.id === id)?.name || 'Zusammenfassung';
    }
    return '';
  }, [source, activeSheet, sheets, summaries]);

  async function runSheetAction(sheet, action) {
    setBusyKey(`${action}-${sheet.id}`);
    try {
      if (action === 'activate') {
        await api(`/aufmass/sheets/${sheet.id}/activate`, { method: 'POST' });
        setSource('active');
        toast(`Mengennachweis „${sheet.title}“ ist jetzt aktiv.`);
      } else if (action === 'copy') {
        await api(`/aufmass/sheets/${sheet.id}/copy`, { method: 'POST' });
        toast(`Mengennachweis „${sheet.title}“ wurde kopiert.`);
      } else if (action === 'status') {
        const nextStatus = sheet.status === 'geprueft' ? 'entwurf' : 'geprueft';
        await api(`/aufmass/sheets/${sheet.id}`, { method: 'PUT', body: { status: nextStatus } });
        toast(nextStatus === 'geprueft' ? 'Mengennachweis als geprüft markiert.' : 'Mengennachweis auf Entwurf zurückgesetzt.');
      } else if (action === 'copyItem') {
        await api(`/aufmass/items/${sheet.id}/copy`, { method: 'POST' });
        toast('Mengenzeile wurde kopiert.');
      }
      reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyKey('');
    }
  }

  async function downloadPdf(sheet) {
    setBusyKey(`pdf-${sheet.id}`);
    try {
      const res = await fetch(`/api/aufmass/sheets/${sheet.id}/pdf`, { credentials: 'include' });
      if (!res.ok) {
        let message = 'Mengennachweis-PDF konnte nicht erstellt werden.';
        try {
          const data = await res.json();
          if (data?.error) message = data.error;
        } catch {
          // keine JSON-Fehlermeldung
        }
        throw new Error(message);
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const match = /filename="?([^";]+)"?/.exec(cd);
      const filename = match ? match[1] : `Mengennachweis_${sheet.id}.pdf`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast('Mengennachweis als PDF ausgegeben und in der Bauakte (Aufmaße) abgelegt.');
      onArchived?.();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusyKey('');
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      if (deleting.type === 'sheet') {
        await api(`/aufmass/sheets/${deleting.sheet.id}`, { method: 'DELETE' });
        toast(`Mengennachweis „${deleting.sheet.title}“ wurde gelöscht.`);
        if (source === `sheet:${deleting.sheet.id}` || (source === 'active' && deleting.sheet.is_active)) setSource('active');
      } else if (deleting.type === 'item') {
        await api(`/aufmass/items/${deleting.item.id}`, { method: 'DELETE' });
        toast('Mengenzeile wurde gelöscht.');
      } else if (deleting.type === 'summary') {
        await api(`/aufmass/summaries/${deleting.summary.id}`, { method: 'DELETE' });
        toast(`Zusammenfassung „${deleting.summary.name}“ wurde gelöscht.`);
        if (source === `summary:${deleting.summary.id}`) setSource('active');
      }
      setDeleting(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  if (loading) return <Loading label="Mengennachweis wird geladen …" />;

  return (
    <div className="mengennachweis">
      {error && (
        <div className="alert alert-error alert-row">
          <span>Mengennachweis konnte nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={reload}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      <div className="section-toolbar">
        <span className="cell-sub">
          {sheets.length} {sheets.length === 1 ? 'Mengennachweis' : 'Mengennachweise'} · {totalLines}{' '}
          {totalLines === 1 ? 'Mengenzeile' : 'Mengenzeilen'}
          {activeSheet ? ` · aktiv: ${activeSheet.title}` : ''}
        </span>
        <div className="spacer" />
        <button type="button" className="btn btn-sm btn-primary" onClick={() => setSheetModal({ sheet: null })}>
          <Plus size={15} /> Neuer Mengennachweis
        </button>
      </div>

      <h4 className="section-subhead">Mengen-Soll/Ist-Vergleich</h4>
      <div className="mn-controls">
        <label className="mn-source">
          <span className="field-label">Mengen aus</span>
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="active">{activeSheet ? `Aktiver Mengennachweis: ${activeSheet.title}` : 'Aktiver Mengennachweis (keiner aktiv)'}</option>
            <option value="all">Alle Mengennachweise ({sheets.length})</option>
            {sheets.length > 0 && (
              <optgroup label="Einzelne Mengennachweise">
                {sheets.map((s) => (
                  <option key={s.id} value={`sheet:${s.id}`}>
                    {s.title} ({fmtDate(s.measured_on)})
                  </option>
                ))}
              </optgroup>
            )}
            {summaries.length > 0 && (
              <optgroup label="Zusammenfassungen">
                {summaries.map((s) => (
                  <option key={s.id} value={`summary:${s.id}`}>
                    {s.name} ({s.sheet_ids.length} Mengennachweise)
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        <span className="cell-sub mn-source-info">
          {sourceLabel}
          {selectedSheetIds.length === 0 ? ' · keine Mengen ausgewählt' : ''}
        </span>
      </div>

      {lvItems.length === 0 ? (
        <p className="muted">Für den Vergleich ist noch kein Leistungsverzeichnis mit Positionen vorhanden.</p>
      ) : (
        <>
          <div className="table-wrap">
            <table className="table mn-compare-table">
              <thead>
                <tr>
                  <th>Pos.</th>
                  <th>LV-Position</th>
                  <th>Einheit</th>
                  <th className="num">Sollmenge (LV)</th>
                  <th className="num">Mengennachweis</th>
                  <th className="num">Abweichung</th>
                  <th className="num">EP</th>
                  <th className="num">Sollbetrag</th>
                  <th className="num">Istbetrag</th>
                  <th className="num">+/- Betrag</th>
                </tr>
              </thead>
              <tbody>
                {vergleich.positions.map((r) => (
                  <tr key={r.lv_item_id} className={r.warning ? 'mn-row-warn' : ''}>
                    <td className="nowrap lv-pos">{r.position_no || '–'}</td>
                    <td>
                      <span className="cell-activity">{r.short_text || r.description}</span>
                      {(r.title_no || r.title_name) && (
                        <span className="cell-sub cell-block">{[r.title_no, r.title_name].filter(Boolean).join(' ')}</span>
                      )}
                    </td>
                    <td>{r.unit || '–'}</td>
                    <td className="num nowrap">{fmtQty(r.lv_quantity)}</td>
                    <td className="num nowrap">
                      <strong>{fmtQty(r.measured_quantity)}</strong>
                    </td>
                    <td className="num nowrap">
                      {r.measured_quantity === 0 && r.lv_quantity === 0 ? (
                        <span className="muted">–</span>
                      ) : (
                        <span className={r.warning ? 'mn-warn-text' : ''}>
                          {fmtQtySigned(r.difference)}
                          {r.deviation_pct !== null ? ` (${fmtNum(r.deviation_pct, 1)} %)` : ''}
                          {r.warning && (
                            <span className="badge badge-red mn-warn-badge">
                              <AlertTriangle size={12} /> &gt; 10 %
                            </span>
                          )}
                        </span>
                      )}
                    </td>
                    <td className="num nowrap">
                      {r.unit_price !== null ? fmtEuroUnit(r.unit_price) : <span className="muted">–</span>}
                    </td>
                    <td className="num nowrap">
                      {r.soll_betrag !== null ? fmtEuro(r.soll_betrag) : <span className="muted">–</span>}
                    </td>
                    <td className="num nowrap">
                      {r.ist_betrag !== null ? <strong>{fmtEuro(r.ist_betrag)}</strong> : <span className="muted">–</span>}
                    </td>
                    <td className="num nowrap">
                      {r.betrag_diff !== null ? (
                        <span className={r.warning ? 'mn-warn-text' : r.betrag_diff >= 0 ? 'tone-green-text' : 'tone-red-text'}>
                          {r.betrag_diff > 0 ? '+' : ''}
                          {fmtEuro(r.betrag_diff)}
                        </span>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={7}>
                    <strong>Summe</strong>
                    <span className="cell-sub cell-block">
                      {vergleich.totals.warning_count > 0
                        ? `${vergleich.totals.warning_count} ${vergleich.totals.warning_count === 1 ? 'Position' : 'Positionen'} über ±10 % Abweichung`
                        : 'Alle Abweichungen innerhalb ±10 %'}
                    </span>
                  </td>
                  <td className="num nowrap">
                    <strong>{fmtEuro(vergleich.totals.soll_betrag)}</strong>
                  </td>
                  <td className="num nowrap">
                    <strong>{fmtEuro(vergleich.totals.ist_betrag)}</strong>
                  </td>
                  <td className="num nowrap">
                    <strong>
                      {vergleich.totals.betrag_diff > 0 ? '+' : ''}
                      {fmtEuro(vergleich.totals.betrag_diff)}
                    </strong>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p className="muted mn-note">
            Abweichungen von mehr als ±10 % zur Auftragsmenge werden rot markiert. Hilfswerte (H) und Kommentarzeilen
            zählen nicht zur Positionsmenge.
            {vergleich.totals.free_line_count > 0
              ? ` Zusätzlich ${vergleich.totals.free_line_count} freie ${
                  vergleich.totals.free_line_count === 1 ? 'Mengenzeile' : 'Mengenzeilen'
                } ohne LV-Position (Summe ${fmtQty(vergleich.totals.free_quantity)}).`
              : ''}
          </p>
        </>
      )}

      <h4 className="section-subhead">Mengennachweiszusammenfassungen</h4>
      <div className="mn-summary-bar">
        <span className="cell-sub">
          Mehrere Mengennachweise zu einer Zusammenfassung bündeln, z. B. für die Gesamtaufstellung zur Schlussrechnung.
        </span>
        <div className="spacer" />
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => setSummaryModal({ summary: null })}
          disabled={sheets.length === 0}
          title={sheets.length === 0 ? 'Zuerst einen Mengennachweis anlegen' : undefined}
        >
          <Layers size={15} /> Neue Zusammenfassung
        </button>
      </div>
      {summaries.length > 0 && (
        <div className="mn-summaries">
          {summaries.map((s) => {
            const contained = s.sheet_ids
              .map((id) => sheets.find((x) => x.id === id))
              .filter(Boolean);
            return (
              <div key={s.id} className="mn-summary">
                <div className="mn-summary-head">
                  <div>
                    <strong>{s.name}</strong>
                    <span className="cell-sub cell-block">
                      {contained.length} {contained.length === 1 ? 'Mengennachweis' : 'Mengennachweise'}
                      {s.note ? ` · ${s.note}` : ''}
                    </span>
                  </div>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="icon-btn"
                      title="Zusammenfassung bearbeiten"
                      onClick={() => setSummaryModal({ summary: s })}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn-danger"
                      title="Zusammenfassung löschen"
                      onClick={() => {
                        setDeleteError('');
                        setDeleting({ type: 'summary', summary: s });
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
                <div className="cell-sub mn-summary-sheets">
                  {contained.length === 0
                    ? 'Keine Mengennachweise zugeordnet.'
                    : contained.map((sh) => sh.title).join(' · ')}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <h4 className="section-subhead">Mengennachweise</h4>
      {sheets.length === 0 ? (
        <EmptyState
          icon={Ruler}
          title="Noch keine Mengennachweise"
          text="Lege einen Mengennachweis an und erfasse die aufgemessenen Mengen mit Formeln (z. B. Rechteck, Trapez, Quader, freie Formel) je LV-Position. Der Mengen-Soll/Ist-Vergleich zeigt Auftragsmenge, Mengennachweis-Menge, Abweichung und Beträge."
          action={
            <button type="button" className="btn btn-primary" onClick={() => setSheetModal({ sheet: null })}>
              <Plus size={17} /> Neuer Mengennachweis
            </button>
          }
        />
      ) : (
        <div className="aufmass-sheets">
          {sheets.map((sheet) => {
            const meta = STATUS_META[sheet.status] || STATUS_META.entwurf;
            return (
              <div key={sheet.id} className={`aufmass-sheet ${sheet.is_active ? 'mn-sheet-active' : ''}`}>
                <div className="aufmass-sheet-head">
                  <div>
                    <strong>{sheet.title}</strong>{' '}
                    {sheet.is_active && (
                      <span className="badge badge-green">
                        <span className="badge-dot" />
                        Aktiv
                      </span>
                    )}{' '}
                    <span className={`badge badge-${meta.tone}`}>
                      <span className="badge-dot" />
                      {meta.label}
                    </span>
                    <span className="cell-sub cell-block">
                      {fmtDate(sheet.measured_on)}
                      {sheet.created_by_name ? ` · ${sheet.created_by_name}` : ''} · {sheet.items.length}{' '}
                      {sheet.items.length === 1 ? 'Zeile' : 'Zeilen'}
                      {sheet.note ? ` · ${sheet.note}` : ''}
                    </span>
                  </div>
                  <div className="row-actions mn-sheet-actions">
                    {!sheet.is_active && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => runSheetAction(sheet, 'activate')}
                        disabled={busyKey === `activate-${sheet.id}`}
                        title="Als aktiven Mengennachweis setzen"
                      >
                        <Star size={14} /> Als aktiv setzen
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => downloadPdf(sheet)}
                      disabled={busyKey === `pdf-${sheet.id}`}
                      title="Mengennachweis als PDF ausgeben (Kopie wird automatisch in der Bauakte abgelegt)"
                    >
                      {busyKey === `pdf-${sheet.id}` ? <LoaderCircle size={14} className="spin" /> : <Download size={14} />} PDF
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => runSheetAction(sheet, 'copy')}
                      disabled={busyKey === `copy-${sheet.id}`}
                      title="Mengennachweis kopieren"
                    >
                      <Copy size={14} /> Kopieren
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => runSheetAction(sheet, 'status')}
                      disabled={busyKey === `status-${sheet.id}`}
                      title={sheet.status === 'geprueft' ? 'Auf Entwurf zurücksetzen' : 'Als geprüft markieren'}
                    >
                      {sheet.status === 'geprueft' ? <RotateCcw size={14} /> : <CheckCircle2 size={14} />}
                      {sheet.status === 'geprueft' ? 'Auf Entwurf' : 'Geprüft'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => setItemModal({ sheet, item: null })}
                    >
                      <Plus size={14} /> Mengenzeile
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      title="Mengennachweis bearbeiten"
                      onClick={() => setSheetModal({ sheet })}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn-danger"
                      title="Mengennachweis löschen"
                      onClick={() => {
                        setDeleteError('');
                        setDeleting({ type: 'sheet', sheet });
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
                {sheet.items.length === 0 ? (
                  <p className="muted aufmass-empty">Noch keine Mengenzeilen – füge die erste Zeile mit Formel hinzu.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Nr.</th>
                          <th>Pos.</th>
                          <th>Formel / Rechenansatz</th>
                          <th className="num">Menge</th>
                          <th>Einheit</th>
                          <th>Beschreibung / Bemerkung</th>
                          <th className="actions-col" />
                        </tr>
                      </thead>
                      <tbody>
                        {sheet.items.map((it, idx) => {
                          const isComment = it.reference_kind === 'kommentar' || it.formula_key === 'kommentar';
                          const def = MENGEN_FORMEL_MAP[it.formula_key];
                          const formulaText = def
                            ? it.formula_key === 'kommentar'
                              ? 'Kommentarzeile'
                              : formatMengenFormelText(it.formula_key, it.formula_values || {})
                            : it.formula || 'Freie Menge';
                          return (
                            <tr key={it.id} className={it.reference_kind === 'hilfswert' ? 'mn-row-helper' : ''}>
                              <td className="nowrap muted">{idx + 1}</td>
                              <td className="nowrap lv-pos">
                                {it.lv_item_id ? (
                                  <>
                                    {it.lv_position_no || it.position_label || 'verknüpft'}
                                    {it.lv_short_text && <span className="cell-sub cell-block mn-pos-text">{it.lv_short_text}</span>}
                                  </>
                                ) : (
                                  <span className="muted">frei</span>
                                )}
                              </td>
                              <td>
                                <span className="mn-formula-text">{formulaText}</span>
                                {it.reference_kind === 'hilfswert' && (
                                  <>
                                    {' '}
                                    <span className="badge badge-amber">H (Hilfswert)</span>
                                  </>
                                )}
                              </td>
                              <td className="num nowrap">
                                {isComment ? (
                                  <span className="muted">–</span>
                                ) : (
                                  <strong>
                                    {fmtQty(it.quantity)}
                                    {it.reference_kind === 'hilfswert' ? ' (H)' : ''}
                                  </strong>
                                )}
                              </td>
                              <td>{it.unit || '–'}</td>
                              <td>
                                <span>{it.description}</span>
                                {it.note && <span className="cell-sub cell-block">{it.note}</span>}
                              </td>
                              <td className="actions-col">
                                <div className="row-actions">
                                  {!isComment && (
                                    <button
                                      type="button"
                                      className="icon-btn"
                                      title="Mengenzeile kopieren"
                                      onClick={() => runSheetAction(it, 'copyItem')}
                                      disabled={busyKey === `copyItem-${it.id}`}
                                    >
                                      <Copy size={15} />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    title="Mengenzeile bearbeiten"
                                    onClick={() => setItemModal({ sheet, item: it })}
                                  >
                                    <Pencil size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn icon-btn-danger"
                                    title="Mengenzeile löschen"
                                    onClick={() => {
                                      setDeleteError('');
                                      setDeleting({ type: 'item', item: it });
                                    }}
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
            );
          })}
        </div>
      )}

      {sheetModal && (
        <SheetModal
          projectId={projectId}
          sheet={sheetModal.sheet}
          onClose={() => setSheetModal(null)}
          onSaved={reload}
        />
      )}
      {itemModal && (
        <ItemModal
          sheet={itemModal.sheet}
          item={itemModal.item}
          lvItems={lvItems}
          onClose={() => setItemModal(null)}
          onSaved={reload}
        />
      )}
      {summaryModal && (
        <SummaryModal
          projectId={projectId}
          summary={summaryModal.summary}
          sheets={sheets}
          onClose={() => setSummaryModal(null)}
          onSaved={reload}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={
            deleting.type === 'sheet'
              ? 'Mengennachweis löschen?'
              : deleting.type === 'summary'
                ? 'Zusammenfassung löschen?'
                : 'Mengenzeile löschen?'
          }
          confirmLabel="Löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          {deleting.type === 'sheet' ? (
            <p>
              Soll der Mengennachweis <strong>„{deleting.sheet.title}“</strong> mit allen {deleting.sheet.items.length}{' '}
              Mengenzeilen gelöscht werden?
            </p>
          ) : deleting.type === 'summary' ? (
            <p>
              Soll die Zusammenfassung <strong>„{deleting.summary.name}“</strong> gelöscht werden? Die enthaltenen
              Mengennachweise bleiben erhalten.
            </p>
          ) : (
            <p>
              Soll die Mengenzeile <strong>„{deleting.item.description}“</strong> gelöscht werden?
            </p>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
