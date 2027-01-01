import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, RefreshCw, FilePlus2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../hooks/useToast.js';
import { fmtDate, fmtEuro, fmtEuroUnit, todayISO } from '../lib/format.js';
import { ConfirmDialog, EmptyState, Field, Loading, Modal } from './ui.jsx';

export const NACHTRAG_STATUS = [
  { value: 'entwurf', label: 'Entwurf', tone: 'gray' },
  { value: 'eingereicht', label: 'Eingereicht', tone: 'amber' },
  { value: 'beauftragt', label: 'Beauftragt', tone: 'green' },
  { value: 'abgelehnt', label: 'Abgelehnt', tone: 'red' },
];

const STATUS_MAP = Object.fromEntries(NACHTRAG_STATUS.map((s) => [s.value, s]));

function flattenLvItems(titles) {
  const out = [];
  const walk = (nodes) => {
    for (const n of nodes || []) {
      for (const it of n.items || []) out.push(it);
      walk(n.children || []);
    }
  };
  walk(titles);
  return out;
}

function NachtragModal({ projectId, nachtrag, lvItems, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(nachtrag);
  const [form, setForm] = useState(() => ({
    title: nachtrag?.title || '',
    reason: nachtrag?.reason || '',
    lv_item_id: nachtrag?.lv_item_id ? String(nachtrag.lv_item_id) : '',
    quantity: nachtrag?.quantity !== undefined && nachtrag?.quantity !== null ? String(nachtrag.quantity) : '1',
    unit: nachtrag?.unit || '',
    unit_price:
      nachtrag?.unit_price !== null && nachtrag?.unit_price !== undefined ? String(nachtrag.unit_price) : '',
    status: nachtrag?.status || 'entwurf',
    requested_on: nachtrag?.requested_on || todayISO(),
    decision_note: nachtrag?.decision_note || '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  function pickLv(e) {
    const value = e.target.value;
    const lv = value ? lvItems.find((it) => String(it.id) === value) : null;
    setForm((f) => ({
      ...f,
      lv_item_id: value,
      unit: lv ? lv.unit || f.unit : f.unit,
      title: f.title.trim() ? f.title : lv ? lv.short_text || lv.description || '' : f.title,
    }));
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.title.trim()) return setError('Bitte eine Bezeichnung für den Nachtrag angeben.');
    const qty = Number(String(form.quantity).replace(',', '.'));
    if (String(form.quantity).trim() === '' || !Number.isFinite(qty) || qty < 0) {
      return setError('Bitte eine gültige Menge angeben (0 oder größer).');
    }
    if (form.unit_price !== '') {
      const p = Number(String(form.unit_price).replace(',', '.'));
      if (!Number.isFinite(p) || p < 0) return setError('Bitte einen gültigen Einheitspreis angeben (0 oder größer).');
    }
    setBusy(true);
    try {
      const body = {
        title: form.title.trim(),
        reason: form.reason,
        lv_item_id: form.lv_item_id ? Number(form.lv_item_id) : null,
        quantity: qty,
        unit: form.unit.trim(),
        unit_price: form.unit_price === '' ? null : Number(String(form.unit_price).replace(',', '.')),
        status: form.status,
        requested_on: form.requested_on || null,
        decision_note: form.decision_note,
      };
      if (isEdit) {
        await api(`/nachtraege/${nachtrag.id}`, { method: 'PUT', body });
        toast('Nachtrag wurde aktualisiert.');
      } else {
        await api('/nachtraege', { method: 'POST', body: { ...body, project_id: projectId } });
        toast('Nachtrag wurde angelegt.');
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
      title={isEdit ? 'Nachtrag bearbeiten' : 'Neuer Nachtrag'}
      subtitle="Nachtrag mit Begründung, Status und Preis – beauftragte Nachträge zählen zum Auftragsbestand"
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Bezeichnung" required className="span-2">
            <input
              value={form.title}
              onChange={set('title')}
              placeholder="z. B. Zusätzliche Pflasterfläche Hof"
              required
              autoFocus
            />
          </Field>
          <Field label="Begründung" hint="Warum ist der Nachtrag erforderlich? (z. B. geänderter Kundenwunsch, Mehrbedarf vor Ort)" className="span-2">
            <textarea
              rows={3}
              value={form.reason}
              onChange={set('reason')}
              placeholder="z. B. Bauherr wünscht zusätzliche Entwässerungsrinne vor der Garage"
            />
          </Field>
          <Field label="LV-Bezug" hint="Optional – verknüpft den Nachtrag mit einer LV-Position" className="span-2">
            <select value={form.lv_item_id} onChange={pickLv}>
              <option value="">Kein LV-Bezug</option>
              {lvItems.map((it) => (
                <option key={it.id} value={String(it.id)}>
                  {[it.position_no, it.short_text || it.description].filter(Boolean).join(' · ')}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Menge" required>
            <input type="number" min="0" step="0.01" value={form.quantity} onChange={set('quantity')} required />
          </Field>
          <Field label="Einheit" hint="z. B. m², lfm, Stück, h">
            <input value={form.unit} onChange={set('unit')} placeholder="z. B. m²" />
          </Field>
          <Field label="Einheitspreis" hint="in € netto je Einheit, optional">
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.unit_price}
              onChange={set('unit_price')}
              placeholder="z. B. 48,50"
            />
          </Field>
          <Field label="Summe" hint="wird automatisch berechnet">
            <div className="form-static">
              {form.unit_price === ''
                ? '–'
                : fmtEuro((Number(String(form.quantity).replace(',', '.')) || 0) * (Number(String(form.unit_price).replace(',', '.')) || 0))}
            </div>
          </Field>
          <Field label="Status" required>
            <select value={form.status} onChange={set('status')} required>
              {NACHTRAG_STATUS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Nachtragsdatum" required>
            <input type="date" value={form.requested_on} onChange={set('requested_on')} required />
          </Field>
          {(form.status === 'beauftragt' || form.status === 'abgelehnt') && (
            <Field
              label={form.status === 'beauftragt' ? 'Beauftragung / Hinweis' : 'Ablehnungsgrund / Hinweis'}
              hint="optional"
              className="span-2"
            >
              <textarea
                rows={2}
                value={form.decision_note}
                onChange={set('decision_note')}
                placeholder={
                  form.status === 'beauftragt'
                    ? 'z. B. per E-Mail am 12.01. beauftragt'
                    : 'z. B. vom Bauherrn abgelehnt, wird nicht ausgeführt'
                }
              />
            </Field>
          )}
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Nachtrag anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Nachträge je Projekt: Status-Workflow (Entwurf → eingereicht → beauftragt/abgelehnt), Begründung und Summen
export default function ProjektNachtraege({ projectId }) {
  const toast = useToast();
  const [nachtraege, setNachtraege] = useState([]);
  const [summary, setSummary] = useState(null);
  const [lvItems, setLvItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [modal, setModal] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [statusBusy, setStatusBusy] = useState(null);

  useEffect(() => {
    let alive = true;
    Promise.all([api(`/nachtraege?project_id=${projectId}`), api(`/lv?project_id=${projectId}`)])
      .then(([n, lv]) => {
        if (!alive) return;
        setNachtraege(n.nachtraege || []);
        setSummary(n.summary || null);
        setLvItems(flattenLvItems(lv.titles || []));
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

  const openSum = useMemo(
    () => (nachtraege.filter((n) => n.status === 'entwurf' || n.status === 'eingereicht')).reduce((s, n) => s + (Number(n.total_price) || 0), 0),
    [nachtraege]
  );

  async function changeStatus(nachtrag, status) {
    setStatusBusy(nachtrag.id);
    try {
      await api(`/nachtraege/${nachtrag.id}`, { method: 'PUT', body: { status } });
      toast(`Nachtrag „${nachtrag.title}“: ${STATUS_MAP[status]?.label || status}`);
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
      await api(`/nachtraege/${deleting.id}`, { method: 'DELETE' });
      toast(`Nachtrag „${deleting.title}“ wurde gelöscht.`);
      setDeleting(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  if (loading) return <Loading label="Nachträge werden geladen …" />;

  return (
    <div className="nachtraege">
      {error && (
        <div className="alert alert-error alert-row">
          <span>Nachträge konnten nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={reload}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      {summary && (
        <div className="nachtrag-stats">
          <div className="nachtrag-stat">
            <span className="nachtrag-stat-label">Entwurf</span>
            <strong>{summary.counts.entwurf || 0}</strong>
            <span className="cell-sub">{fmtEuro(summary.sums.entwurf || 0)}</span>
          </div>
          <div className="nachtrag-stat">
            <span className="nachtrag-stat-label">Eingereicht</span>
            <strong>{summary.counts.eingereicht || 0}</strong>
            <span className="cell-sub">{fmtEuro(summary.sums.eingereicht || 0)}</span>
          </div>
          <div className="nachtrag-stat is-pos">
            <span className="nachtrag-stat-label">Beauftragt</span>
            <strong>{summary.counts.beauftragt || 0}</strong>
            <span className="cell-sub">{fmtEuro(summary.sums.beauftragt || 0)}</span>
          </div>
          <div className="nachtrag-stat">
            <span className="nachtrag-stat-label">Abgelehnt</span>
            <strong>{summary.counts.abgelehnt || 0}</strong>
            <span className="cell-sub">{fmtEuro(summary.sums.abgelehnt || 0)}</span>
          </div>
          <div className="nachtrag-stat">
            <span className="nachtrag-stat-label">Offen (Entwurf + eingereicht)</span>
            <strong>{fmtEuro(openSum)}</strong>
            <span className="cell-sub">in Prüfung / noch nicht entschieden</span>
          </div>
        </div>
      )}

      <div className="section-toolbar">
        <span className="cell-sub">
          {nachtraege.length} {nachtraege.length === 1 ? 'Nachtrag' : 'Nachträge'}
          {summary?.ordered_sum > 0 ? ` · beauftragt ${fmtEuro(summary.ordered_sum)}` : ''}
        </span>
        <div className="spacer" />
        <button type="button" className="btn btn-sm btn-primary" onClick={() => setModal({ nachtrag: null })}>
          <Plus size={15} /> Nachtrag anlegen
        </button>
      </div>

      {nachtraege.length === 0 ? (
        <EmptyState
          icon={FilePlus2}
          title="Noch keine Nachträge"
          text="Erfasse Nachträge mit Begründung und Status (Entwurf, eingereicht, beauftragt, abgelehnt). Beauftragte Nachträge fließen in den Auftragsbestand ein."
          action={
            <button type="button" className="btn btn-primary" onClick={() => setModal({ nachtrag: null })}>
              <Plus size={17} /> Nachtrag anlegen
            </button>
          }
        />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Nr.</th>
                <th>Bezeichnung / Begründung</th>
                <th>LV-Bezug</th>
                <th className="num">Menge</th>
                <th className="num">EP</th>
                <th className="num">Summe</th>
                <th>Status</th>
                <th>Datum</th>
                <th className="actions-col">Aktionen</th>
              </tr>
            </thead>
            <tbody>
              {nachtraege.map((n) => (
                <tr key={n.id}>
                  <td className="nowrap">
                    <span className="project-number">{n.number || '–'}</span>
                  </td>
                  <td>
                    <span className="cell-activity">{n.title}</span>
                    {n.reason && <span className="cell-sub cell-block">Begründung: {n.reason}</span>}
                    {n.decision_note && <span className="cell-sub cell-block">Hinweis: {n.decision_note}</span>}
                  </td>
                  <td className="nowrap">
                    {n.lv_item_id ? (
                      <>
                        {n.lv_position_no || '–'}
                        {n.lv_short_text && <span className="cell-sub cell-block">{n.lv_short_text}</span>}
                      </>
                    ) : (
                      <span className="muted">–</span>
                    )}
                  </td>
                  <td className="num nowrap">
                    {String(n.quantity).replace('.', ',')} {n.unit || ''}
                  </td>
                  <td className="num nowrap">
                    {n.unit_price !== null && n.unit_price !== undefined ? fmtEuroUnit(n.unit_price) : <span className="muted">–</span>}
                  </td>
                  <td className="num nowrap">
                    {n.total_price !== null && n.total_price !== undefined ? <strong>{fmtEuro(n.total_price)}</strong> : <span className="muted">–</span>}
                  </td>
                  <td>
                    <select
                      className={`status-select tone-${STATUS_MAP[n.status]?.tone || 'gray'}`}
                      value={n.status}
                      onChange={(e) => changeStatus(n, e.target.value)}
                      disabled={statusBusy === n.id}
                      aria-label={`Status von Nachtrag ${n.number || n.title}`}
                    >
                      {NACHTRAG_STATUS.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="nowrap">
                    {fmtDate(n.requested_on)}
                    {n.decided_on && <span className="cell-sub cell-block">Entschieden {fmtDate(n.decided_on)}</span>}
                  </td>
                  <td className="actions-col">
                    <div className="row-actions">
                      <button
                        type="button"
                        className="icon-btn"
                        title="Nachtrag bearbeiten"
                        onClick={() => setModal({ nachtrag: n })}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-danger"
                        title="Nachtrag löschen"
                        onClick={() => {
                          setDeleteError('');
                          setDeleting(n);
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

      {modal && (
        <NachtragModal
          projectId={projectId}
          nachtrag={modal.nachtrag}
          lvItems={lvItems}
          onClose={() => setModal(null)}
          onSaved={reload}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Nachtrag löschen?"
          confirmLabel="Nachtrag löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          <p>
            Soll der Nachtrag <strong>„{deleting.title}“</strong> ({deleting.number || 'ohne Nummer'}) gelöscht werden?
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
