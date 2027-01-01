import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  Wrench,
  RefreshCw,
  FilterX,
  CalendarClock,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { DeviceKindBadge, ConfirmDialog, EmptyState, Field, Loading, Modal } from '../components/ui.jsx';
import {
  DEVICE_KINDS,
  DEVICE_KIND_MAP,
  MAINT_KINDS,
  MAINT_KIND_MAP,
  DUE_STATUS_META,
  deviceDueEntries,
  dueStatusText,
  fmtDeviceValue,
} from '../lib/devices.js';
import { fmtDate, fmtEuro, todayISO } from '../lib/format.js';

function DeviceFormModal({ device, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(device);
  const [form, setForm] = useState(() => ({
    name: device?.name || '',
    kind: device?.kind || 'geraet',
    hourly_rate: device?.hourly_rate !== null && device?.hourly_rate !== undefined ? String(device.hourly_rate) : '',
    serial_number: device?.serial_number || '',
    inspection_due: device?.inspection_due || '',
    inspection_interval_months:
      device?.inspection_interval_months !== null && device?.inspection_interval_months !== undefined
        ? String(device.inspection_interval_months)
        : '',
    maintenance_due: device?.maintenance_due || '',
    maintenance_interval_months:
      device?.maintenance_interval_months !== null && device?.maintenance_interval_months !== undefined
        ? String(device.maintenance_interval_months)
        : '',
    reminder_days:
      device?.reminder_days !== null && device?.reminder_days !== undefined ? String(device.reminder_days) : '30',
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
    const intOrNull = (v) => (v === '' ? null : Number(v));
    for (const [v, label] of [
      [form.inspection_interval_months, 'Prüfintervall'],
      [form.maintenance_interval_months, 'Wartungsintervall'],
    ]) {
      if (v !== '' && (!Number.isInteger(Number(v)) || Number(v) < 1 || Number(v) > 120)) {
        return setError(`${label} muss eine ganze Zahl zwischen 1 und 120 Monaten sein.`);
      }
    }
    if (!Number.isInteger(Number(form.reminder_days)) || Number(form.reminder_days) < 0 || Number(form.reminder_days) > 365) {
      return setError('Der Erinnerungsvorlauf muss eine ganze Zahl zwischen 0 und 365 Tagen sein.');
    }
    setBusy(true);
    try {
      const body = {
        name: form.name,
        kind: form.kind,
        hourly_rate,
        serial_number: form.serial_number,
        note: form.note,
        inspection_due: form.inspection_due || null,
        inspection_interval_months: intOrNull(form.inspection_interval_months),
        maintenance_due: form.maintenance_due || null,
        maintenance_interval_months: intOrNull(form.maintenance_interval_months),
        reminder_days: Number(form.reminder_days),
      };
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
      subtitle="Geräteliste des Betriebs – mit Preis/Zeitwert (€/h) sowie Prüf- und Wartungsfristen"
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Bezeichnung" required>
            <input
              value={form.name}
              onChange={set('name')}
              placeholder="z. B. Minibagger 1,8 t oder Motorheckenschere"
              required
              autoFocus
            />
          </Field>
          <Field label="Seriennummer" hint="optional">
            <input value={form.serial_number} onChange={set('serial_number')} placeholder="z. B. SN-12345" />
          </Field>
        </div>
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
        <div className="form-grid form-grid-2">
          <Field label="Nächste Prüfung (TÜV/UVV)" hint="optional">
            <input type="date" value={form.inspection_due} onChange={set('inspection_due')} />
          </Field>
          <Field label="Prüfintervall" hint="Monate, optional (z. B. 12)">
            <input
              type="number"
              min="1"
              max="120"
              step="1"
              value={form.inspection_interval_months}
              onChange={set('inspection_interval_months')}
              placeholder="z. B. 12"
            />
          </Field>
          <Field label="Nächste Wartung" hint="optional">
            <input type="date" value={form.maintenance_due} onChange={set('maintenance_due')} />
          </Field>
          <Field label="Wartungsintervall" hint="Monate, optional (z. B. 6)">
            <input
              type="number"
              min="1"
              max="120"
              step="1"
              value={form.maintenance_interval_months}
              onChange={set('maintenance_interval_months')}
              placeholder="z. B. 6"
            />
          </Field>
        </div>
        <Field label="Erinnerung vor Fälligkeit" hint="Tage vorher (0–365, Standard 30) – erscheint auf dem Dashboard">
          <input
            type="number"
            min="0"
            max="365"
            step="1"
            value={form.reminder_days}
            onChange={set('reminder_days')}
          />
        </Field>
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

function MaintenanceModal({ device, onClose, onSaved }) {
  const toast = useToast();
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [deleting, setDeleting] = useState(null);
  const [form, setForm] = useState({
    kind: 'wartung',
    performed_on: todayISO(),
    next_due: '',
    cost: '',
    note: '',
  });

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api(`/devices/${device.id}/maintenance`)
      .then((d) => {
        if (!alive) return;
        setEntries(d.entries || []);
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
  }, [device.id, reloadKey]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api(`/devices/${device.id}/maintenance`, {
        method: 'POST',
        body: {
          kind: form.kind,
          performed_on: form.performed_on || null,
          next_due: form.next_due || null,
          cost: form.cost,
          note: form.note,
        },
      });
      toast('Wartung/Prüfung wurde erfasst.');
      setForm({
        kind: 'wartung',
        performed_on: todayISO(),
        next_due: '',
        cost: '',
        note: '',
      });
      setReloadKey((k) => k + 1);
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeEntry() {
    if (!deleting) return;
    setBusy(true);
    setError('');
    try {
      await api(`/devices/${device.id}/maintenance/${deleting.id}`, { method: 'DELETE' });
      toast('Eintrag wurde gelöscht.');
      setDeleting(null);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const nextHint =
    form.kind === 'pruefung' && device.inspection_interval_months
      ? `Ohne Eingabe wird die nächste Prüfung aus dem Prüfintervall (${device.inspection_interval_months} Monate) berechnet und gesetzt.`
      : form.kind === 'wartung' && device.maintenance_interval_months
        ? `Ohne Eingabe wird die nächste Wartung aus dem Wartungsintervall (${device.maintenance_interval_months} Monate) berechnet und gesetzt.`
        : 'Optional – bei „Prüfung“ bzw. „Wartung“ wird die nächste Fälligkeit am Gerät gesetzt.';

  return (
    <Modal
      title={`Wartung & Prüfung – ${device.name}`}
      subtitle="Erfasste Wartungen, Prüfungen (TÜV/UVV) und Reparaturen sowie nächste Fälligkeit"
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <div className="form">
        <form onSubmit={submit} className="form">
          <div className="form-grid form-grid-2">
            <Field label="Art" required>
              <select value={form.kind} onChange={set('kind')}>
                {MAINT_KINDS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Durchgeführt am" required>
              <input type="date" value={form.performed_on} onChange={set('performed_on')} required />
            </Field>
            <Field label="Nächste Fälligkeit" hint={nextHint}>
              <input type="date" value={form.next_due} onChange={set('next_due')} />
            </Field>
            <Field label="Kosten" hint="in €, optional">
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.cost}
                onChange={set('cost')}
                placeholder="z. B. 120"
              />
            </Field>
          </div>
          <Field label="Notiz" hint="optional">
            <input value={form.note} onChange={set('note')} placeholder="z. B. Ölwechsel, Prüfbericht Nr. 123" />
          </Field>
          {error && <div className="alert alert-error">{error}</div>}
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Schließen
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Speichern …' : 'Eintrag speichern'}
            </button>
          </div>
        </form>

        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Datum</th>
                <th>Art</th>
                <th>Nächste Fälligkeit</th>
                <th className="num">Kosten</th>
                <th>Notiz</th>
                <th className="actions-col" />
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td className="nowrap">{fmtDate(entry.performed_on)}</td>
                  <td>{MAINT_KIND_MAP[entry.kind] || entry.kind}</td>
                  <td className="nowrap">{entry.next_due ? fmtDate(entry.next_due) : <span className="muted">–</span>}</td>
                  <td className="num nowrap">
                    {entry.cost !== null && entry.cost !== undefined ? fmtEuro(entry.cost) : <span className="muted">–</span>}
                  </td>
                  <td>
                    {entry.note || <span className="muted">–</span>}
                    {entry.created_by_name && <span className="cell-sub cell-block">{entry.created_by_name}</span>}
                  </td>
                  <td className="actions-col">
                    <button
                      type="button"
                      className="icon-btn icon-btn-danger"
                      title="Eintrag löschen"
                      onClick={() => setDeleting(entry)}
                      disabled={busy}
                    >
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              ))}
              {!loading && entries.length === 0 && (
                <tr>
                  <td colSpan={6}>
                    <span className="muted">Noch keine Wartungen oder Prüfungen erfasst.</span>
                  </td>
                </tr>
              )}
              {loading && (
                <tr>
                  <td colSpan={6}>
                    <span className="muted">Einträge werden geladen …</span>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {deleting && (
          <div className="alert alert-warn alert-row">
            <span>
              Eintrag vom <strong>{fmtDate(deleting.performed_on)}</strong> ({MAINT_KIND_MAP[deleting.kind]}) löschen?
            </span>
            <span className="row-actions">
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDeleting(null)} disabled={busy}>
                Abbrechen
              </button>
              <button type="button" className="btn btn-sm btn-danger" onClick={removeEntry} disabled={busy}>
                {busy ? 'Löschen …' : 'Löschen'}
              </button>
            </span>
          </div>
        )}
      </div>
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
  const [maintDevice, setMaintDevice] = useState(null);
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
      const due = deviceDueEntries(d)
        .map((e) => `${e.label} ${DUE_STATUS_META[e.status]?.label || ''}`)
        .join(' ');
      return [d.name, d.note, d.serial_number, due, DEVICE_KIND_MAP[d.kind]?.label, canPlan ? fmtDeviceValue(d) : ''].some(
        (v) => (v || '').toLowerCase().includes(q)
      );
    });
  }, [devices, search, kindFilter, canPlan]);

  const dueCount = useMemo(
    () =>
      devices.filter((d) => deviceDueEntries(d).some((e) => e.status === 'overdue' || e.status === 'soon')).length,
    [devices]
  );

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
            placeholder="Gerät, Seriennummer, Art oder Notiz suchen …"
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
          {dueCount > 0 ? ` · ${dueCount} mit Frist` : ''}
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
              {!canPlan ? ' – Geräte und Kleingeräte des Betriebs.' : ''}
              {canPlan ? ' · Fristen für Prüfung (TÜV/UVV) und Wartung mit Erinnerung.' : ''}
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
                  <th>Fristen (Prüfung / Wartung)</th>
                  {canPlan && <th className="num">Preis / Zeitwert</th>}
                  <th>Notiz</th>
                  {canPlan && <th className="actions-col">Aktionen</th>}
                </tr>
              </thead>
              <tbody>
                {filtered.map((d) => {
                  const dueEntries = deviceDueEntries(d);
                  return (
                    <tr key={d.id}>
                      <td>
                        <span className="cell-activity">{d.name}</span>
                        {d.serial_number && <span className="cell-sub cell-block">SN {d.serial_number}</span>}
                      </td>
                      <td>
                        <DeviceKindBadge kind={d.kind} />
                      </td>
                      <td>
                        {dueEntries.length === 0 ? (
                          <span className="muted">–</span>
                        ) : (
                          <div className="device-due-list">
                            {dueEntries.map((e) => {
                              const meta = DUE_STATUS_META[e.status];
                              return (
                                <div key={e.key} className="device-due-item">
                                  <span className={`badge badge-${meta.tone}`}>
                                    <span className="badge-dot" />
                                    {e.label}
                                  </span>
                                  <span className="cell-sub">
                                    {fmtDate(e.due)} · {dueStatusText(e)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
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
                              title="Wartung / Prüfung erfassen"
                              onClick={() => setMaintDevice(d)}
                            >
                              <CalendarClock size={16} />
                            </button>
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
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal && <DeviceFormModal device={modal.device} onClose={() => setModal(null)} onSaved={reload} />}
      {maintDevice && (
        <MaintenanceModal device={maintDevice} onClose={() => setMaintDevice(null)} onSaved={reload} />
      )}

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
            Zuordnungen in Projekten, Einsätzen und Kolonnen sowie das Wartungsprotokoll werden dabei entfernt. Das kann
            nicht rückgängig gemacht werden.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
