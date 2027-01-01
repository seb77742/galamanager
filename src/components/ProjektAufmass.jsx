import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, RefreshCw, Ruler, CheckCircle2, RotateCcw } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../hooks/useToast.js';
import { fmtDate, fmtNum, todayISO } from '../lib/format.js';
import { ConfirmDialog, EmptyState, Field, Loading, Modal } from './ui.jsx';

const STATUS_META = {
  entwurf: { label: 'Entwurf', tone: 'gray' },
  geprueft: { label: 'Geprüft', tone: 'green' },
};

function fmtQty(v) {
  return new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 }).format(Number(v) || 0);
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
    if (!form.title.trim()) return setError('Bitte eine Bezeichnung für das Aufmaßblatt angeben.');
    setBusy(true);
    try {
      const body = { title: form.title.trim(), measured_on: form.measured_on || null, note: form.note };
      if (isEdit) {
        await api(`/aufmass/sheets/${sheet.id}`, { method: 'PUT', body });
        toast('Aufmaßblatt wurde aktualisiert.');
      } else {
        await api('/aufmass', { method: 'POST', body: { ...body, project_id: projectId } });
        toast('Aufmaßblatt wurde angelegt.');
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
      title={isEdit ? 'Aufmaßblatt bearbeiten' : 'Neues Aufmaßblatt'}
      subtitle="Aufmaß/Mengennachweis – Zeilen werden anschließend LV-Positionen zugeordnet"
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <Field label="Bezeichnung" required>
          <input
            value={form.title}
            onChange={set('title')}
            placeholder="z. B. Aufmaß Pflasterfläche Hof"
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
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Aufmaßblatt anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ItemModal({ sheet, item, lvItems, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(item);
  const [form, setForm] = useState(() => ({
    lv_item_id: item?.lv_item_id ? String(item.lv_item_id) : '',
    description: item?.description || '',
    formula: item?.formula || '',
    quantity: item?.quantity !== undefined && item?.quantity !== null ? String(item.quantity) : '',
    unit: item?.unit || '',
    note: item?.note || '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const selectedLv = form.lv_item_id ? lvItems.find((li) => String(li.id) === String(form.lv_item_id)) : null;

  function pickLv(e) {
    const value = e.target.value;
    const lv = value ? lvItems.find((li) => String(li.id) === value) : null;
    setForm((f) => ({
      ...f,
      lv_item_id: value,
      description: lv ? lv.short_text || lv.description : f.description,
      unit: lv ? lv.unit || '' : f.unit,
    }));
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    const qty = Number(String(form.quantity).replace(',', '.'));
    if (String(form.quantity).trim() === '' || !Number.isFinite(qty) || qty < 0) {
      return setError('Bitte eine gültige Menge angeben (0 oder größer).');
    }
    if (!form.description.trim() && !form.lv_item_id) {
      return setError('Bitte eine LV-Position wählen oder eine Beschreibung angeben.');
    }
    setBusy(true);
    try {
      const body = {
        lv_item_id: form.lv_item_id ? Number(form.lv_item_id) : null,
        description: form.description.trim(),
        formula: form.formula.trim(),
        quantity: qty,
        unit: form.unit.trim(),
        note: form.note.trim(),
      };
      if (isEdit) {
        await api(`/aufmass/items/${item.id}`, { method: 'PUT', body });
        toast('Aufmaßzeile wurde aktualisiert.');
      } else {
        await api(`/aufmass/sheets/${sheet.id}/items`, { method: 'POST', body });
        toast('Aufmaßzeile wurde hinzugefügt.');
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
      title={isEdit ? 'Aufmaßzeile bearbeiten' : 'Aufmaßzeile hinzufügen'}
      subtitle={`Aufmaßblatt: ${sheet.title}`}
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="LV-Position" hint="Optional – verknüpft die Zeile mit einer LV-Position" className="span-2">
            <select value={form.lv_item_id} onChange={pickLv}>
              <option value="">Keine LV-Position (freie Zeile)</option>
              {lvItems.map((li) => (
                <option key={li.id} value={String(li.id)}>
                  {[li.position_no, li.short_text || li.description].filter(Boolean).join(' · ')}
                </option>
              ))}
            </select>
          </Field>
          {selectedLv && (
            <div className="form-inline-note span-2">
              LV-Menge: <strong>{fmtQty(selectedLv.quantity)} {selectedLv.unit}</strong>
              {selectedLv.title_name ? ` · ${[selectedLv.title_no, selectedLv.title_name].filter(Boolean).join(' ')}` : ''}
            </div>
          )}
          <Field label="Beschreibung" required={!form.lv_item_id} className="span-2">
            <input
              value={form.description}
              onChange={set('description')}
              placeholder="z. B. Pflasterfläche Hof, 2 Rechtecke"
            />
          </Field>
          <Field label="Formel / Maße" hint="optional – z. B. 12,50 × 4,20 + 3,00 × 2,00">
            <input value={form.formula} onChange={set('formula')} placeholder="z. B. 12,50 × 4,20" />
          </Field>
          <div className="form-grid form-grid-2">
            <Field label="Menge" required>
              <input
                type="number"
                min="0"
                step="0.001"
                value={form.quantity}
                onChange={set('quantity')}
                placeholder="z. B. 52,5"
                required
              />
            </Field>
            <Field label="Einheit" hint="optional">
              <input value={form.unit} onChange={set('unit')} placeholder="z. B. m²" />
            </Field>
          </div>
          <Field label="Notiz" hint="optional" className="span-2">
            <input value={form.note} onChange={set('note')} placeholder="z. B. Aufmaß mit Bauherr abgestimmt" />
          </Field>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Zeile hinzufügen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Aufmaß / Mengennachweis: Blätter mit Zeilen, Verknüpfung zu LV-Positionen und Abgleich der Mengen
export default function ProjektAufmass({ projectId }) {
  const toast = useToast();
  const [data, setData] = useState({ sheets: [], lv_items: [], summary: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [sheetModal, setSheetModal] = useState(null);
  const [itemModal, setItemModal] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [statusBusy, setStatusBusy] = useState(null);

  useEffect(() => {
    let alive = true;
    api(`/aufmass?project_id=${projectId}`)
      .then((d) => {
        if (!alive) return;
        setData({ sheets: d.sheets || [], lv_items: d.lv_items || [], summary: d.summary || [] });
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

  const measuredRows = useMemo(
    () => (data.summary || []).filter((r) => r.measured_quantity > 0 || r.lv_quantity > 0),
    [data.summary]
  );
  const freeItems = useMemo(
    () => data.sheets.flatMap((s) => s.items.filter((it) => !it.lv_item_id)),
    [data.sheets]
  );
  const totalItems = useMemo(() => data.sheets.reduce((sum, s) => sum + s.items.length, 0), [data.sheets]);

  async function toggleStatus(sheet) {
    setStatusBusy(sheet.id);
    try {
      await api(`/aufmass/sheets/${sheet.id}`, {
        method: 'PUT',
        body: { status: sheet.status === 'geprueft' ? 'entwurf' : 'geprueft' },
      });
      toast(sheet.status === 'geprueft' ? 'Aufmaßblatt auf Entwurf zurückgesetzt.' : 'Aufmaßblatt als geprüft markiert.');
      reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setStatusBusy(null);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      if (deleting.type === 'sheet') {
        await api(`/aufmass/sheets/${deleting.sheet.id}`, { method: 'DELETE' });
        toast(`Aufmaßblatt „${deleting.sheet.title}“ wurde gelöscht.`);
      } else {
        await api(`/aufmass/items/${deleting.item.id}`, { method: 'DELETE' });
        toast('Aufmaßzeile wurde gelöscht.');
      }
      setDeleting(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  if (loading) return <Loading label="Aufmaß wird geladen …" />;

  return (
    <div className="aufmass">
      {error && (
        <div className="alert alert-error alert-row">
          <span>Aufmaß konnte nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={reload}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      <div className="section-toolbar">
        <span className="cell-sub">
          {data.sheets.length} {data.sheets.length === 1 ? 'Aufmaßblatt' : 'Aufmaßblätter'} · {totalItems}{' '}
          {totalItems === 1 ? 'Zeile' : 'Zeilen'}
        </span>
        <div className="spacer" />
        <button type="button" className="btn btn-sm btn-primary" onClick={() => setSheetModal({ sheet: null })}>
          <Plus size={15} /> Neues Aufmaßblatt
        </button>
      </div>

      <h4 className="section-subhead">Abgleich mit LV-Mengen</h4>
      {measuredRows.length === 0 ? (
        <p className="muted">Noch keine LV-Positionen mit Mengen vorhanden.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Pos.</th>
                <th>LV-Position</th>
                <th className="num">LV-Menge</th>
                <th className="num">Aufmaß</th>
                <th className="num">Differenz</th>
                <th>Einheit</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {measuredRows.map((r) => (
                <tr key={r.lv_item_id}>
                  <td className="nowrap lv-pos">{r.position_no || '–'}</td>
                  <td>
                    <span className="cell-activity">{r.short_text || r.description}</span>
                    {(r.title_no || r.title_name) && (
                      <span className="cell-sub cell-block">{[r.title_no, r.title_name].filter(Boolean).join(' ')}</span>
                    )}
                  </td>
                  <td className="num nowrap">{fmtQty(r.lv_quantity)}</td>
                  <td className="num nowrap">
                    <strong>{fmtQty(r.measured_quantity)}</strong>
                  </td>
                  <td className="num nowrap">
                    {r.difference === 0 ? (
                      <span className="muted">0</span>
                    ) : (
                      <span className={r.difference > 0 ? 'tone-green-text' : 'tone-red-text'}>
                        {r.difference > 0 ? '+' : ''}
                        {fmtQty(r.difference)}
                      </span>
                    )}
                  </td>
                  <td>{r.unit || '–'}</td>
                  <td>
                    {r.status === 'voll' ? (
                      <span className="badge badge-green">
                        <span className="badge-dot" />
                        {r.percent !== null ? `${fmtNum(r.percent, 0)} %` : 'vollständig'}
                      </span>
                    ) : r.status === 'teilweise' ? (
                      <span className="badge badge-amber">
                        <span className="badge-dot" />
                        {r.percent !== null ? `${fmtNum(r.percent, 0)} %` : 'teilweise'}
                      </span>
                    ) : (
                      <span className="badge badge-gray">
                        <span className="badge-dot" />
                        offen
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {freeItems.length > 0 && (
        <p className="muted aufmass-note">
          {freeItems.length} {freeItems.length === 1 ? 'Aufmaßzeile ist' : 'Aufmaßzeilen sind'} keiner LV-Position zugeordnet.
        </p>
      )}

      <h4 className="section-subhead">Aufmaßblätter</h4>
      {data.sheets.length === 0 ? (
        <EmptyState
          icon={Ruler}
          title="Noch keine Aufmaßblätter"
          text="Lege ein Aufmaßblatt an und erfasse die Mengen je LV-Position – daraus entsteht der Mengennachweis mit Abgleich zur LV-Menge."
          action={
            <button type="button" className="btn btn-primary" onClick={() => setSheetModal({ sheet: null })}>
              <Plus size={17} /> Neues Aufmaßblatt
            </button>
          }
        />
      ) : (
        <div className="aufmass-sheets">
          {data.sheets.map((sheet) => {
            const meta = STATUS_META[sheet.status] || STATUS_META.entwurf;
            return (
              <div key={sheet.id} className="aufmass-sheet">
                <div className="aufmass-sheet-head">
                  <div>
                    <strong>{sheet.title}</strong>{' '}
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
                  <div className="row-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => toggleStatus(sheet)}
                      disabled={statusBusy === sheet.id}
                      title={sheet.status === 'geprueft' ? 'Auf Entwurf zurücksetzen' : 'Als geprüft markieren'}
                    >
                      {sheet.status === 'geprueft' ? <RotateCcw size={14} /> : <CheckCircle2 size={14} />}
                      {sheet.status === 'geprueft' ? 'Auf Entwurf' : 'Als geprüft markieren'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => setItemModal({ sheet, item: null })}
                    >
                      <Plus size={14} /> Zeile
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      title="Aufmaßblatt bearbeiten"
                      onClick={() => setSheetModal({ sheet })}
                    >
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn icon-btn-danger"
                      title="Aufmaßblatt löschen"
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
                  <p className="muted aufmass-empty">Noch keine Zeilen – füge die erste Aufmaßzeile hinzu.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>LV-Pos.</th>
                          <th>Beschreibung</th>
                          <th>Formel / Maße</th>
                          <th className="num">Menge</th>
                          <th>Einheit</th>
                          <th>Notiz</th>
                          <th className="actions-col" />
                        </tr>
                      </thead>
                      <tbody>
                        {sheet.items.map((it) => (
                          <tr key={it.id}>
                            <td className="nowrap lv-pos">
                              {it.lv_item_id ? it.lv_position_no || it.position_label || 'verknüpft' : <span className="muted">frei</span>}
                            </td>
                            <td>
                              <span className="cell-activity">{it.description}</span>
                              {it.lv_item_id && it.lv_short_text && (
                                <span className="cell-sub cell-block">LV: {it.lv_short_text}</span>
                              )}
                            </td>
                            <td>{it.formula || <span className="muted">–</span>}</td>
                            <td className="num nowrap">
                              <strong>{fmtQty(it.quantity)}</strong>
                            </td>
                            <td>{it.unit || '–'}</td>
                            <td>{it.note || <span className="muted">–</span>}</td>
                            <td className="actions-col">
                              <div className="row-actions">
                                <button
                                  type="button"
                                  className="icon-btn"
                                  title="Zeile bearbeiten"
                                  onClick={() => setItemModal({ sheet, item: it })}
                                >
                                  <Pencil size={15} />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn icon-btn-danger"
                                  title="Zeile löschen"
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
                        ))}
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
          lvItems={data.lv_items}
          onClose={() => setItemModal(null)}
          onSaved={reload}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={deleting.type === 'sheet' ? 'Aufmaßblatt löschen?' : 'Aufmaßzeile löschen?'}
          confirmLabel="Löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          {deleting.type === 'sheet' ? (
            <p>
              Soll das Aufmaßblatt <strong>„{deleting.sheet.title}“</strong> mit allen Zeilen gelöscht werden?
            </p>
          ) : (
            <p>
              Soll die Zeile <strong>„{deleting.item.description}“</strong> gelöscht werden?
            </p>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
