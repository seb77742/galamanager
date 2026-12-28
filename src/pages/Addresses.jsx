import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  MapPin,
  RefreshCw,
  FilterX,
  Phone,
  Smartphone,
  Printer,
  Mail,
  Globe,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { ConfirmDialog, EmptyState, Field, Loading, Modal } from '../components/ui.jsx';

const TYPES = [
  ['kunde', 'Kunde', 'blue'],
  ['lieferant', 'Lieferant', 'green'],
  ['mitarbeiter', 'Mitarbeiter', 'amber'],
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
    phone2: address?.phone2 || '',
    mobile: address?.mobile || '',
    fax: address?.fax || '',
    email: address?.email || '',
    email2: address?.email2 || '',
    website: address?.website || '',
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
    if (form.email2.trim() && !EMAIL_RE.test(form.email2.trim())) {
      return setError('Bitte eine gültige zweite E-Mail-Adresse angeben.');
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

  const typeHint =
    form.type === 'lieferant'
      ? 'Lieferant (z. B. Baustoffhandel, Gärtnerei)'
      : form.type === 'mitarbeiter'
        ? 'Mitarbeiter (z. B. für die Verknüpfung im Bereich Mitarbeiter)'
        : 'Kunde / Auftraggeber';
  const nameLabel =
    form.type === 'lieferant' ? 'Firma / Name' : form.type === 'mitarbeiter' ? 'Name des Mitarbeiters' : 'Name / Firma';
  const namePlaceholder =
    form.type === 'lieferant'
      ? 'z. B. Baustoffhandel Weser GmbH'
      : form.type === 'mitarbeiter'
        ? 'z. B. Max Mustermann'
        : 'z. B. Familie Müller';

  return (
    <Modal
      title={isEdit ? 'Adresse bearbeiten' : 'Adresse erfassen'}
      subtitle={
        isEdit
          ? TYPE_MAP[address.type]?.label || 'Adresse'
          : 'Kunden, Lieferanten und Mitarbeiter verwalten'
      }
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Art" required hint={typeHint}>
            <select value={form.type} onChange={set('type')}>
              {TYPES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label={nameLabel} required>
            <input
              value={form.name}
              onChange={set('name')}
              placeholder={namePlaceholder}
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
        </div>
        <div className="form-section-title">Telefon &amp; Internet</div>
        <div className="form-grid form-grid-2">
          <Field label="Telefon (geschäftlich)" hint="optional">
            <input value={form.phone} onChange={set('phone')} placeholder="z. B. 05151 7788-0" />
          </Field>
          <Field label="Telefon 2 (geschäftlich)" hint="optional">
            <input value={form.phone2} onChange={set('phone2')} placeholder="z. B. 05151 7788-12" />
          </Field>
          <Field label="Mobiltelefon" hint="optional">
            <input value={form.mobile} onChange={set('mobile')} placeholder="z. B. 0171 2345678" inputMode="tel" />
          </Field>
          <Field label="Fax (geschäftlich)" hint="optional">
            <input value={form.fax} onChange={set('fax')} placeholder="z. B. 05151 7788-99" />
          </Field>
          <Field label="E-Mail 1" hint="optional">
            <input type="email" value={form.email} onChange={set('email')} placeholder="z. B. info@betrieb.de" />
          </Field>
          <Field label="E-Mail 2" hint="optional">
            <input type="email" value={form.email2} onChange={set('email2')} placeholder="z. B. buchhaltung@betrieb.de" />
          </Field>
          <Field label="Webseite / Homepage" hint="optional" className="span-2">
            <input value={form.website} onChange={set('website')} placeholder="z. B. www.betrieb.de" />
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
  const [searchParams, setSearchParams] = useSearchParams();

  const [addresses, setAddresses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState(() => searchParams.get('type') || '');
  const [modal, setModal] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  // Verknüpfung aus dem Bereich Mitarbeiter: /adressen?open=<id> öffnet die Adresse direkt
  const openAddressId = searchParams.get('open');

  useEffect(() => {
    let alive = true;
    api('/addresses')
      .then((d) => {
        if (!alive) return;
        setAddresses(d.addresses);
        if (openAddressId) {
          const found = d.addresses.find((a) => String(a.id) === String(openAddressId));
          if (found) setModal({ address: found });
          setSearchParams({}, { replace: true });
        }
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
  }, [reloadKey, openAddressId, setSearchParams]);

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
        a.phone2,
        a.mobile,
        a.fax,
        a.email,
        a.email2,
        a.website,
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
                ? 'Erfasse Kunden, Lieferanten und Mitarbeiter mit Anschrift und Kontaktdaten – so hast du alle Adressen an einem Ort.'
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
                      {a.phone || a.phone2 || a.mobile || a.fax || a.email || a.email2 || a.website ? (
                        <>
                          {a.phone && (
                            <span className="cell-contact-line">
                              <Phone size={13} /> {a.phone}
                            </span>
                          )}
                          {a.phone2 && (
                            <span className="cell-contact-line cell-sub">
                              <Phone size={13} /> {a.phone2}
                            </span>
                          )}
                          {a.mobile && (
                            <span className="cell-contact-line">
                              <Smartphone size={13} /> {a.mobile}
                            </span>
                          )}
                          {a.fax && (
                            <span className="cell-contact-line cell-sub">
                              <Printer size={13} /> {a.fax}
                            </span>
                          )}
                          {a.email && (
                            <span className="cell-contact-line">
                              <Mail size={13} /> {a.email}
                            </span>
                          )}
                          {a.email2 && (
                            <span className="cell-contact-line cell-sub">
                              <Mail size={13} /> {a.email2}
                            </span>
                          )}
                          {a.website && (
                            <span className="cell-contact-line cell-sub">
                              <Globe size={13} /> {a.website}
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
            Soll die Adresse <strong>„{deleting.name}“</strong> ({TYPE_MAP[deleting.type]?.label || deleting.type}) wirklich
            gelöscht werden?
          </p>
          <p className="muted">
            Das kann nicht rückgängig gemacht werden.
            {deleting.type === 'mitarbeiter'
              ? ' Eine Verknüpfung im Bereich Mitarbeiter wird dabei entfernt.'
              : ''}
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
