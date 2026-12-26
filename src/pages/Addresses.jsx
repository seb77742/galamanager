import { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  MapPin,
  RefreshCw,
  FilterX,
  Phone,
  Mail,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { ConfirmDialog, EmptyState, Field, Loading, Modal } from '../components/ui.jsx';

const TYPES = [
  ['kunde', 'Kunde', 'blue'],
  ['lieferant', 'Lieferant', 'green'],
];
const TYPE_MAP = Object.fromEntries(TYPES.map(([value, label, tone]) => [value, { label, tone }]));

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function AddressTypeBadge({ type }) {
  const t = TYPE_MAP[type] || { label: type || '–', tone: 'gray' };
  return (
    <span className={`badge badge-${t.tone}`}>
      <span className="badge-dot" />
      {t.label}
    </span>
  );
}

function AddressFormModal({ address, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(address);
  const [form, setForm] = useState(() => ({
    type: address?.type || 'kunde',
    name: address?.name || '',
    contact_name: address?.contact_name || '',
    street: address?.street || '',
    zip: address?.zip || '',
    city: address?.city || '',
    phone: address?.phone || '',
    email: address?.email || '',
    note: address?.note || '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Bitte einen Namen bzw. eine Firma angeben.');
    if (form.email.trim() && !EMAIL_RE.test(form.email.trim())) {
      return setError('Bitte eine gültige E-Mail-Adresse angeben.');
    }
    setBusy(true);
    try {
      const body = { ...form };
      if (isEdit) {
        await api(`/addresses/${address.id}`, { method: 'PUT', body });
        toast('Adresse wurde aktualisiert.');
      } else {
        await api('/addresses', { method: 'POST', body });
        toast('Adresse wurde erfasst.');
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
      title={isEdit ? 'Adresse bearbeiten' : 'Adresse erfassen'}
      subtitle={isEdit ? (address.type === 'lieferant' ? 'Lieferant' : 'Kunde') : 'Kunden und Lieferanten verwalten'}
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Art" required hint={form.type === 'lieferant' ? 'Lieferant (z. B. Baustoffhandel, Gärtnerei)' : 'Kunde / Auftraggeber'}>
            <select value={form.type} onChange={set('type')}>
              {TYPES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label={form.type === 'lieferant' ? 'Firma / Name' : 'Name / Firma'} required>
            <input
              value={form.name}
              onChange={set('name')}
              placeholder={form.type === 'lieferant' ? 'z. B. Baustoffhandel Weser GmbH' : 'z. B. Familie Müller'}
              required
              autoFocus
            />
          </Field>
        </div>
        <Field label="Ansprechpartner" hint="optional">
          <input value={form.contact_name} onChange={set('contact_name')} placeholder="z. B. Herr Markus Engel" />
        </Field>
        <Field label="Straße & Hausnummer" hint="optional">
          <input value={form.street} onChange={set('street')} placeholder="z. B. Hafenstraße 14" />
        </Field>
        <div className="form-grid form-grid-2">
          <Field label="PLZ" hint="optional">
            <input value={form.zip} onChange={set('zip')} placeholder="z. B. 31785" inputMode="numeric" />
          </Field>
          <Field label="Ort" hint="optional">
            <input value={form.city} onChange={set('city')} placeholder="z. B. Hameln" />
          </Field>
          <Field label="Telefon" hint="optional">
            <input value={form.phone} onChange={set('phone')} placeholder="z. B. 05151 7788-0" />
          </Field>
          <Field label="E-Mail" hint="optional">
            <input type="email" value={form.email} onChange={set('email')} placeholder="z. B. info@betrieb.de" />
          </Field>
        </div>
        <Field label="Notiz" hint="optional">
          <input value={form.note} onChange={set('note')} placeholder="z. B. Lieferzeiten, Konditionen" />
        </Field>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Adresse speichern'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function Addresses() {
  const { canPlan } = useAuth();
  const toast = useToast();

  const [addresses, setAddresses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [modal, setModal] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    let alive = true;
    api('/addresses')
      .then((d) => {
        if (!alive) return;
        setAddresses(d.addresses);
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
    return addresses.filter((a) => {
      if (typeFilter && a.type !== typeFilter) return false;
      if (!q) return true;
      return [
        a.name,
        a.contact_name,
        a.street,
        a.zip,
        a.city,
        a.phone,
        a.email,
        a.note,
        TYPE_MAP[a.type]?.label,
      ].some((v) => (v || '').toLowerCase().includes(q));
    });
  }, [addresses, search, typeFilter]);

  const hasFilter = Boolean(search.trim() || typeFilter);

  function resetFilters() {
    setSearch('');
    setTypeFilter('');
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/addresses/${deleting.id}`, { method: 'DELETE' });
      toast(`Adresse „${deleting.name}“ wurde gelöscht.`);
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
            placeholder="Name, Ort, Kontakt oder Notiz suchen …"
            aria-label="Adressen durchsuchen"
          />
        </div>
        <select
          className="toolbar-select"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Nach Art filtern"
        >
          <option value="">Alle Adressen</option>
          {TYPES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <span className="toolbar-count">
          {filtered.length} {filtered.length === 1 ? 'Adresse' : 'Adressen'}
        </span>
        <div className="spacer" />
        {canPlan && (
          <button type="button" className="btn btn-primary" onClick={() => setModal({ address: null })}>
            <Plus size={17} /> Adresse erfassen
          </button>
        )}
      </div>

      {error && (
        <div className="alert alert-error alert-row">
          <span>Adressen konnten nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      <div className="card">
        {filtered.length === 0 ? (
          <EmptyState
            icon={MapPin}
            title={addresses.length === 0 ? 'Noch keine Adressen erfasst' : 'Keine Adressen gefunden'}
            text={
              addresses.length === 0
                ? 'Erfasse Kunden und Lieferanten mit Anschrift und Kontaktdaten – so hast du alle Adressen an einem Ort.'
                : 'Passe Suche oder Filter an, um andere Adressen zu sehen.'
            }
            action={
              addresses.length === 0 ? (
                canPlan ? (
                  <button type="button" className="btn btn-primary" onClick={() => setModal({ address: null })}>
                    <Plus size={17} /> Adresse erfassen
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
            <table className="table table-addresses">
              <thead>
                <tr>
                  <th>Name / Firma</th>
                  <th>Art</th>
                  <th>Adresse</th>
                  <th>Kontakt</th>
                  <th>Notiz</th>
                  {canPlan && <th className="actions-col">Aktionen</th>}
                </tr>
              </thead>
              <tbody>
                {filtered.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <span className="cell-activity">{a.name}</span>
                      {a.contact_name && <span className="cell-sub cell-block">{a.contact_name}</span>}
                    </td>
                    <td>
                      <AddressTypeBadge type={a.type} />
                    </td>
                    <td>
                      {a.street || a.zip || a.city ? (
                        <>
                          {a.street && <span className="cell-block-line">{a.street}</span>}
                          {(a.zip || a.city) && (
                            <span className="cell-sub cell-block">{[a.zip, a.city].filter(Boolean).join(' ')}</span>
                          )}
                        </>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td>
                      {a.phone || a.email ? (
                        <>
                          {a.phone && (
                            <span className="cell-contact-line">
                              <Phone size={13} /> {a.phone}
                            </span>
                          )}
                          {a.email && (
                            <span className="cell-contact-line cell-sub">
                              <Mail size={13} /> {a.email}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td>{a.note ? a.note : <span className="muted">–</span>}</td>
                    {canPlan && (
                      <td className="actions-col">
                        <div className="row-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            title="Adresse bearbeiten"
                            onClick={() => setModal({ address: a })}
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-danger"
                            title="Adresse löschen"
                            onClick={() => {
                              setDeleteError('');
                              setDeleting(a);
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

      {modal && <AddressFormModal address={modal.address} onClose={() => setModal(null)} onSaved={reload} />}

      {deleting && (
        <ConfirmDialog
          title="Adresse löschen?"
          confirmLabel="Adresse löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          <p>
            Soll die Adresse <strong>„{deleting.name}“</strong> ({deleting.type === 'lieferant' ? 'Lieferant' : 'Kunde'}) wirklich
            gelöscht werden?
          </p>
          <p className="muted">Das kann nicht rückgängig gemacht werden.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
