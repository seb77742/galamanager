import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  Wrench,
  RefreshCw,
  FilterX,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { DeviceKindBadge, ConfirmDialog, EmptyState, Field, Loading, Modal } from '../components/ui.jsx';
import { DEVICE_KINDS, DEVICE_KIND_MAP, fmtDeviceValue } from '../lib/devices.js';

function DeviceFormModal({ device, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(device);
  const [form, setForm] = useState(() => ({
    name: device?.name || '',
    kind: device?.kind || 'geraet',
    hourly_rate: device?.hourly_rate !== null && device?.hourly_rate !== undefined ? String(device.hourly_rate) : '',
    note: device?.note || '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Bitte eine Gerätebezeichnung angeben.');
    let hourly_rate = null;
    if (form.kind === 'geraet' && form.hourly_rate !== '') {
      hourly_rate = Number(form.hourly_rate);
      if (!Number.isFinite(hourly_rate) || hourly_rate < 0) {
        return setError('Bitte einen gültigen Zeitwert angeben (0 oder größer).');
      }
    }
    setBusy(true);
    try {
      const body = { name: form.name, kind: form.kind, hourly_rate, note: form.note };
      if (isEdit) {
        await api(`/devices/${device.id}`, { method: 'PUT', body });
        toast('Gerät wurde aktualisiert.');
      } else {
        await api('/devices', { method: 'POST', body });
        toast('Gerät wurde erfasst.');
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
      title={isEdit ? 'Gerät bearbeiten' : 'Gerät erfassen'}
      subtitle="Geräteliste des Betriebs – Geräte mit Preis/Zeitwert (€/h), Kleingeräte pauschal"
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <Field label="Bezeichnung" required>
          <input
            value={form.name}
            onChange={set('name')}
            placeholder="z. B. Minibagger 1,8 t oder Motorheckenschere"
            required
            autoFocus
          />
        </Field>
        <div className="form-grid form-grid-2">
          <Field
            label="Art"
            required
            hint={
              form.kind === 'kleingeraet'
                ? 'Kleingerät: wird pauschal erfasst – ohne Preis/Zeitwert.'
                : 'Gerät mit Preis/Zeitwert (Stundensatz) – wird auch für die Kalkulations-Stammdaten (Kostenart Gerät) angeboten.'
            }
          >
            <select value={form.kind} onChange={set('kind')}>
              {DEVICE_KINDS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          {form.kind === 'geraet' ? (
            <Field label="Preis / Zeitwert" hint="in € pro Stunde (optional)">
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.hourly_rate}
                onChange={set('hourly_rate')}
                placeholder="z. B. 45"
              />
            </Field>
          ) : (
            <div className="field">
              <span className="field-label">Preis / Zeitwert</span>
              <div className="form-static">pauschal – ohne Preis/Zeitwert</div>
            </div>
          )}
        </div>
        <Field label="Notiz" hint="optional">
          <input value={form.note} onChange={set('note')} placeholder="z. B. Akku, 60 cm Schwert, Standort Halle 2" />
        </Field>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Gerät speichern'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function Devices() {
  const { canPlan } = useAuth();
  const toast = useToast();

  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('');
  const [modal, setModal] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    let alive = true;
    api('/devices')
      .then((d) => {
        if (!alive) return;
        setDevices(d.devices);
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

  function retry() {
    setLoading(true);
    reload();
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return devices.filter((d) => {
      if (kindFilter && d.kind !== kindFilter) return false;
      if (!q) return true;
      return [d.name, d.note, DEVICE_KIND_MAP[d.kind]?.label, canPlan ? fmtDeviceValue(d) : ''].some((v) =>
        (v || '').toLowerCase().includes(q)
      );
    });
  }, [devices, search, kindFilter, canPlan]);

  const hasFilter = Boolean(search.trim() || kindFilter);

  function resetFilters() {
    setSearch('');
    setKindFilter('');
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/devices/${deleting.id}`, { method: 'DELETE' });
      toast(`Gerät „${deleting.name}“ wurde gelöscht.`);
      setDeleting(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  if (loading) return <Loading />;

  return (
    <div className="page">
      <div className="page-toolbar">
        <div className="search-box">
          <Search size={17} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Gerät, Art oder Notiz suchen …"
            aria-label="Geräte durchsuchen"
          />
        </div>
        <select
          className="toolbar-select"
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value)}
          aria-label="Nach Art filtern"
        >
          <option value="">Alle Arten</option>
          {DEVICE_KINDS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <span className="toolbar-count">
          {filtered.length} {filtered.length === 1 ? 'Gerät' : 'Geräte'}
        </span>
        <div className="spacer" />
        {canPlan && (
          <button type="button" className="btn btn-primary" onClick={() => setModal({ device: null })}>
            <Plus size={17} /> Gerät erfassen
          </button>
        )}
      </div>

      {error && (
        <div className="alert alert-error alert-row">
          <span>Geräte konnten nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      <div className="card">
        <div className="card-head card-head-wrap">
          <div>
            <h3>Geräteliste</h3>
            <p>
              {devices.length} {devices.length === 1 ? 'Gerät' : 'Geräte'} im Betrieb
              {canPlan
                ? ' – Geräte mit Zeitwert, Kleingeräte werden pauschal erfasst.'
                : ' – Geräte und Kleingeräte des Betriebs.'}
            </p>
          </div>
        </div>
        {filtered.length === 0 ? (
          <EmptyState
            icon={Wrench}
            title={devices.length === 0 ? 'Noch keine Geräte erfasst' : 'Keine Geräte gefunden'}
            text={
              devices.length === 0
                ? canPlan
                  ? 'Erfasse die Geräte der Firma – mit Zeitwert (Stundensatz) oder als Kleingerät pauschal. Geräte lassen sich Projekten und der Einsatzplanung zuordnen.'
                  : 'Es sind noch keine Geräte erfasst. Geräte werden von der Bauleitung oder dem Admin gepflegt.'
                : 'Passe Suche oder Filter an, um andere Geräte zu sehen.'
            }
            action={
              devices.length === 0 ? (
                canPlan ? (
                  <button type="button" className="btn btn-primary" onClick={() => setModal({ device: null })}>
                    <Plus size={17} /> Gerät erfassen
                  </button>
                ) : null
              ) : hasFilter ? (
                <button type="button" className="btn btn-ghost" onClick={resetFilters}>
                  <FilterX size={16} /> Filter zurücksetzen
                </button>
              ) : null
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table table-devices">
              <thead>
                <tr>
                  <th>Gerät</th>
                  <th>Art</th>
                  {canPlan && <th className="num">Preis / Zeitwert</th>}
                  <th>Notiz</th>
                  {canPlan && <th className="actions-col">Aktionen</th>}
                </tr>
              </thead>
              <tbody>
                {filtered.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <span className="cell-activity">{d.name}</span>
                    </td>
                    <td>
                      <DeviceKindBadge kind={d.kind} />
                    </td>
                    {canPlan && (
                      <td className="num nowrap">
                        {d.kind === 'kleingeraet' ? (
                          <span className="muted">pauschal</span>
                        ) : d.hourly_rate !== null && d.hourly_rate !== undefined ? (
                          <strong>{fmtDeviceValue(d)}</strong>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                    )}
                    <td>{d.note ? d.note : <span className="muted">–</span>}</td>
                    {canPlan && (
                      <td className="actions-col">
                        <div className="row-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            title="Gerät bearbeiten"
                            onClick={() => setModal({ device: d })}
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-danger"
                            title="Gerät löschen"
                            onClick={() => {
                              setDeleteError('');
                              setDeleting(d);
                            }}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal && <DeviceFormModal device={modal.device} onClose={() => setModal(null)} onSaved={reload} />}

      {deleting && (
        <ConfirmDialog
          title="Gerät löschen?"
          confirmLabel="Gerät löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          <p>
            Soll <strong>„{deleting.name}“</strong> ({DEVICE_KIND_MAP[deleting.kind]?.label || deleting.kind}) aus der
            Geräteliste gelöscht werden?
          </p>
          <p className="muted">
            Zuordnungen in Projekten, Einsätzen und Kolonnen werden dabei entfernt. Das kann nicht rückgängig gemacht werden.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
