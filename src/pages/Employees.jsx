import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  Pencil,
  Trash2,
  Mail,
  Phone,
  MapPin,
  Users,
  UserPlus,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { PROJECT_COLORS, ROLE_LABELS, fmtDate, fmtEuro, fmtNum, todayISO } from '../lib/format.js';
import {
  Avatar,
  ColorPicker,
  ConfirmDialog,
  EmptyState,
  Field,
  Loading,
  Modal,
  RoleBadge,
} from '../components/ui.jsx';

function UserFormModal({ user, canSeePay, addresses = [], onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(user);
  const [form, setForm] = useState(() => ({
    name: user?.name || '',
    email: user?.email || '',
    role: user?.role || 'mitarbeiter',
    weekly_hours: user?.weekly_hours ?? 40,
    entry_date: user?.entry_date || '',
    exit_date: user?.exit_date || '',
    phone: user?.phone || '',
    address_id: user?.address_id ? String(user.address_id) : '',
    color: user?.color || PROJECT_COLORS[2],
    pay_type: user?.pay_type || '',
    pay_amount:
      user?.pay_amount !== null && user?.pay_amount !== undefined ? String(Number(user.pay_amount)) : '',
    active: user?.active ?? true,
    password: '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Bitte einen Namen angeben.');
    if (!form.email.trim()) return setError('Bitte eine E-Mail-Adresse angeben.');
    if (!isEdit && form.password.length < 8) return setError('Das Passwort muss mindestens 8 Zeichen lang sein.');
    if (isEdit && form.password && form.password.length < 8) return setError('Das Passwort muss mindestens 8 Zeichen lang sein.');
    if (form.entry_date && form.exit_date && form.exit_date < form.entry_date) {
      return setError('Das Austrittsdatum darf nicht vor dem Eintrittsdatum liegen.');
    }
    if (canSeePay && form.pay_type) {
      const amount = Number(form.pay_amount);
      if (!String(form.pay_amount).trim() || !Number.isFinite(amount) || amount <= 0) {
        return setError('Bitte einen Betrag größer als 0 für Lohn oder Gehalt angeben.');
      }
      if (amount > 10000000) {
        return setError('Der Betrag für Lohn oder Gehalt darf höchstens 10.000.000 € betragen.');
      }
    }
    setBusy(true);
    try {
      const body = {
        name: form.name,
        email: form.email,
        role: form.role,
        weekly_hours: Number(form.weekly_hours || 0),
        entry_date: form.entry_date || null,
        exit_date: form.exit_date || null,
        phone: form.phone,
        address_id: form.address_id ? Number(form.address_id) : null,
        color: form.color,
        active: form.active,
        password: form.password || undefined,
        ...(canSeePay
          ? {
              pay_type: form.pay_type || null,
              pay_amount:
                form.pay_type && String(form.pay_amount).trim() !== '' ? Number(form.pay_amount) : null,
            }
          : {}),
      };
      if (isEdit) {
        await api(`/users/${user.id}`, { method: 'PUT', body });
        toast('Mitarbeiter wurde aktualisiert.');
      } else {
        await api('/users', { method: 'POST', body });
        toast('Mitarbeiter wurde angelegt.');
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
      title={isEdit ? 'Mitarbeiter bearbeiten' : 'Neuer Mitarbeiter'}
      subtitle={isEdit ? user.email : 'Zugang und Rolle festlegen'}
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Name" required>
            <input value={form.name} onChange={set('name')} placeholder="Vor- und Nachname" autoFocus required />
          </Field>
          <Field label="E-Mail" required>
            <input type="email" value={form.email} onChange={set('email')} placeholder="name@betrieb.de" required />
          </Field>
          <Field label="Rolle">
            <select value={form.role} onChange={set('role')}>
              {Object.entries(ROLE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Wochenstunden">
            <input type="number" min="0" max="80" step="0.5" value={form.weekly_hours} onChange={set('weekly_hours')} />
          </Field>
          <Field label="Eintritt" hint="Für anteiliges Soll und Urlaub">
            <input type="date" value={form.entry_date} onChange={set('entry_date')} />
          </Field>
          <Field label="Austritt" hint="Leer = weiterhin beschäftigt">
            <input type="date" value={form.exit_date} min={form.entry_date || undefined} onChange={set('exit_date')} />
          </Field>
          <Field label="Telefon">
            <input value={form.phone} onChange={set('phone')} placeholder="optional" />
          </Field>
          <div className="field">
            <label className="field-label" htmlFor="user-address-select">
              Adresse (Mitarbeiter)
            </label>
            <select id="user-address-select" value={form.address_id} onChange={set('address_id')}>
              <option value="">Keine Verknüpfung</option>
              {addresses.map((a) => {
                const place = [a.street, [a.zip, a.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
                return (
                  <option key={a.id} value={a.id}>
                    {a.name}
                    {place ? ` · ${place}` : ''}
                  </option>
                );
              })}
            </select>
            <span className="field-hint">
              {addresses.length === 0 ? (
                <>
                  Noch keine Adressen der Art „Mitarbeiter“ vorhanden –{' '}
                  <Link to="/adressen?type=mitarbeiter" className="link-btn">
                    Adresse anlegen
                  </Link>
                </>
              ) : (
                <>
                  Verknüpft eine Adresse der Art „Mitarbeiter“ (Anschrift/Kontakt) –{' '}
                  <Link to="/adressen?type=mitarbeiter" className="link-btn">
                    Adressen verwalten
                  </Link>
                </>
              )}
            </span>
          </div>
          <div className="field">
            <span className="field-label">Farbe</span>
            <ColorPicker value={form.color} onChange={(c) => setForm((f) => ({ ...f, color: c }))} colors={PROJECT_COLORS} />
          </div>
          {canSeePay && (
            <>
              <Field label="Vergütung" hint="Nur für Administratoren sichtbar">
                <select value={form.pay_type} onChange={set('pay_type')}>
                  <option value="">– keine Angabe –</option>
                  <option value="lohn">Lohn (Stundenlohn)</option>
                  <option value="gehalt">Gehalt (Monatsgehalt)</option>
                </select>
              </Field>
              <Field
                label={
                  form.pay_type === 'gehalt'
                    ? 'Gehalt (€/Monat)'
                    : form.pay_type === 'lohn'
                      ? 'Lohn (€/Std.)'
                      : 'Betrag (€)'
                }
                hint={
                  form.pay_type === 'gehalt'
                    ? 'Monatliches Bruttogehalt'
                    : form.pay_type === 'lohn'
                      ? 'Bruttostundenlohn'
                      : 'Bitte zuerst Lohn oder Gehalt auswählen'
                }
              >
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={form.pay_amount}
                  onChange={set('pay_amount')}
                  placeholder={form.pay_type === 'gehalt' ? 'z. B. 3200,00' : 'z. B. 18,50'}
                  disabled={!form.pay_type}
                />
              </Field>
            </>
          )}
          <Field label={isEdit ? 'Neues Passwort' : 'Passwort'} hint={isEdit ? 'Leer lassen, um das Passwort nicht zu ändern. Mindestens 8 Zeichen.' : 'Mindestens 8 Zeichen'} required={!isEdit}>
            <input
              type="text"
              value={form.password}
              onChange={set('password')}
              placeholder={isEdit ? 'unverändert lassen' : 'z. B. Willkommen123'}
              autoComplete="new-password"
            />
          </Field>
          {isEdit && (
            <div className="field">
              <span className="field-label">Status</span>
              <label className="checkline checkline-box">
                <input type="checkbox" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} />
                <span>Konto aktiv (kann sich anmelden)</span>
              </label>
            </div>
          )}
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Mitarbeiter anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function Employees() {
  const { user: me } = useAuth();
  const canSeePay = me?.role === 'admin';
  const toast = useToast();
  const [users, setUsers] = useState([]);
  const [employeeAddresses, setEmployeeAddresses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([api('/users'), api('/addresses?type=mitarbeiter')])
      .then(([d, a]) => {
        if (!alive) return;
        setUsers(d.users);
        setEmployeeAddresses(a.addresses || []);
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
    if (!q) return users;
    return users.filter((u) =>
      [u.name, u.email, ROLE_LABELS[u.role], u.address_name, u.address_city].some((v) =>
        (v || '').toLowerCase().includes(q)
      )
    );
  }, [users, search]);

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/users/${deleting.id}`, { method: 'DELETE' });
      toast(`Mitarbeiter „${deleting.name}“ wurde gelöscht.`);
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
            placeholder="Name, E-Mail, Rolle oder Adresse suchen …"
            aria-label="Mitarbeiter durchsuchen"
          />
        </div>
        <span className="toolbar-count">
          {filtered.length} {filtered.length === 1 ? 'Person' : 'Personen'}
        </span>
        <div className="spacer" />
        <button type="button" className="btn btn-primary" onClick={() => setModal({ user: null })}>
          <UserPlus size={17} /> Neuer Mitarbeiter
        </button>
      </div>

      {error && (
        <div className="alert alert-error alert-row">
          <span>Mitarbeiter konnten nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={Users}
            title="Keine Mitarbeiter gefunden"
            text="Passe die Suche an oder lege einen neuen Mitarbeiter an."
          />
        </div>
      ) : (
        <div className="user-grid">
          {filtered.map((u) => {
            const isSelf = u.id === me.id;
            const weekPct = u.weekly_hours > 0 ? Math.min(100, Math.round((u.week_hours / u.weekly_hours) * 100)) : 0;
            const over = u.weekly_hours > 0 && u.week_hours > u.weekly_hours;
            return (
              <article key={u.id} className={`user-card ${!u.active ? 'is-inactive' : ''}`}>
                <div className="user-card-head">
                  <Avatar name={u.name} color={u.color} size={48} />
                  <div className="user-card-title">
                    <div className="user-name-row">
                      <h3>{u.name}</h3>
                      {isSelf && <span className="self-tag">Du</span>}
                    </div>
                    <div className="user-tags">
                      <RoleBadge role={u.role} />
                      {!u.active && <span className="badge badge-gray"><span className="badge-dot" />Deaktiviert</span>}
                      {u.exit_date && u.exit_date < todayISO() && (
                        <span className="badge badge-gray"><span className="badge-dot" />Ausgetreten</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="user-contact">
                  <span>
                    <Mail size={15} /> {u.email}
                  </span>
                  {u.phone && (
                    <span>
                      <Phone size={15} /> {u.phone}
                    </span>
                  )}
                </div>

                {u.address_id && (
                  <div className="user-address">
                    <MapPin size={15} />
                    <div>
                      <Link
                        to={`/adressen?open=${u.address_id}`}
                        className="user-address-name"
                        title="Verknüpfte Adresse im Bereich Adressen öffnen"
                      >
                        {u.address_name || `Adresse #${u.address_id}`}
                      </Link>
                      {(() => {
                        const place = [
                          u.address_street,
                          [u.address_zip, u.address_city].filter(Boolean).join(' '),
                        ]
                          .filter(Boolean)
                          .join(', ');
                        const contact = [u.address_phone, u.address_mobile, u.address_email].filter(Boolean).join(' · ');
                        const text = [place, contact].filter(Boolean).join(' · ');
                        return text ? <span className="cell-sub cell-block">{text}</span> : null;
                      })()}
                    </div>
                  </div>
                )}

                {canSeePay && u.pay_type && u.pay_amount !== null && u.pay_amount !== undefined && (
                  <div className="user-pay">
                    {u.pay_type === 'gehalt' ? 'Gehalt' : 'Lohn'}:{' '}
                    <strong>{fmtEuro(u.pay_amount)}</strong>
                    <span>{u.pay_type === 'gehalt' ? '/ Monat' : '/ Std.'}</span>
                  </div>
                )}

                {(u.entry_date || u.exit_date) && (
                  <div className="user-dates">
                    {u.entry_date && <span>Eintritt: {fmtDate(u.entry_date)}</span>}
                    {u.exit_date && <span>Austritt: {fmtDate(u.exit_date)}</span>}
                  </div>
                )}

                <div className="user-hours">
                  <div className="progress-top">
                    <span className="progress-label">Diese Woche</span>
                    <span className={`progress-pct ${over ? 'is-over' : ''}`}>
                      {fmtNum(u.week_hours, 1)} / {fmtNum(u.weekly_hours, 0)} Std.
                    </span>
                  </div>
                  <div className="progress-bar">
                    <div className="progress-fill" style={{ width: `${weekPct}%`, background: over ? undefined : u.color }} />
                  </div>
                </div>

                <div className="user-foot">
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setModal({ user: u })}>
                    <Pencil size={15} /> Bearbeiten
                  </button>
                  {!isSelf && (
                    <button
                      type="button"
                      className="icon-btn icon-btn-danger"
                      title="Mitarbeiter löschen"
                      onClick={() => {
                        setDeleteError('');
                        setDeleting(u);
                      }}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {modal && (
        <UserFormModal
          user={modal.user}
          canSeePay={canSeePay}
          addresses={employeeAddresses}
          onClose={() => setModal(null)}
          onSaved={reload}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Mitarbeiter löschen?"
          confirmLabel="Mitarbeiter löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          <p>
            Möchtest du <strong>{deleting.name}</strong> wirklich löschen?
          </p>
          <p className="muted">
            Mitarbeiter mit erfassten Zeiten oder Einsätzen können nicht gelöscht werden – deaktiviere das Konto stattdessen.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
