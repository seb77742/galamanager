import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  RefreshCw,
  FilterX,
  Calculator,
  Layers,
  FileText,
  ArrowRight,
  Building2,
  MapPin,
  FolderOpen,
  HardHat,
  Package,
  Wrench,
  Sprout,
  Handshake,
} from 'lucide-react';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { fmtEuro, fmtEuroUnit, fmtTimestampDate } from '../lib/format.js';
import { KALK_CATEGORIES, KALK_CATEGORY_MAP, KALK_UNITS, customerAddress } from '../lib/kalkulation.js';
import { ConfirmDialog, EmptyState, Field, Loading, Modal } from '../components/ui.jsx';

const CATEGORY_ICONS = {
  lohn: HardHat,
  material: Package,
  geraet: Wrench,
  pflanze: Sprout,
  fremdunternehmer: Handshake,
  sonstiges: Layers,
};

// --- Neue Vorkalkulation anlegen ---

function KalkulationFormModal({ onClose }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [customers, setCustomers] = useState([]);
  const [customerId, setCustomerId] = useState('');
  const [form, setForm] = useState({
    title: '',
    client_name: '',
    client_address: '',
    site_address: '',
    description: '',
    note: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api('/addresses?type=kunde')
      .then((d) => {
        if (alive) setCustomers(d.addresses || []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  function onPickCustomer(e) {
    const value = e.target.value;
    setCustomerId(value);
    const c = customers.find((x) => String(x.id) === value);
    if (!c) return;
    setForm((f) => ({ ...f, client_name: c.name, client_address: customerAddress(c) }));
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.title.trim()) return setError('Bitte eine Bezeichnung angeben.');
    setBusy(true);
    try {
      const res = await api('/kalkulation', { method: 'POST', body: form });
      toast('Vorkalkulation wurde angelegt.');
      navigate(`/kalkulation/${res.kalkulation.id}`);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Neue Vorkalkulation"
      subtitle="Grunddaten erfassen – Zuschläge und Positionen folgen in der Kalkulation"
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Bezeichnung" required className="span-2">
            <input
              value={form.title}
              onChange={set('title')}
              placeholder="z. B. Neugestaltung Vorgarten Familie Müller"
              autoFocus
              required
            />
          </Field>
          <Field
            label="Kunde wählen"
            hint={
              customers.length === 0
                ? 'Noch keine Kunden in den Adressen – Kundendaten können unten frei eingegeben werden.'
                : 'Aus dem Bereich Adressen (Kunden) – Name und Anschrift werden übernommen.'
            }
            className="span-2"
          >
            <select value={customerId} onChange={onPickCustomer} disabled={customers.length === 0}>
              <option value="">
                {customers.length === 0 ? 'Keine Kunden in den Adressen' : 'Kunde wählen (optional) …'}
              </option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.city ? ` · ${c.city}` : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Kunde / Auftraggeber">
            <input value={form.client_name} onChange={set('client_name')} placeholder="z. B. Familie Müller" />
          </Field>
          <Field label="Baustellenadresse">
            <input value={form.site_address} onChange={set('site_address')} placeholder="Straße, PLZ Ort" />
          </Field>
          <Field label="Anschrift Kunde" hint="für PDF-Dokumente (Zeilenumbrüche bleiben erhalten)" className="span-2">
            <textarea rows={2} value={form.client_address} onChange={set('client_address')} placeholder="Straße&#10;PLZ Ort" />
          </Field>
          <Field label="Beschreibung" hint="optional" className="span-2">
            <textarea
              rows={2}
              value={form.description}
              onChange={set('description')}
              placeholder="Kurze Beschreibung des Vorhabens …"
            />
          </Field>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Wird angelegt …' : 'Vorkalkulation anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// --- Stammdaten-Position erfassen / bearbeiten ---

function StammdatenFormModal({ item, defaultCategory, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(item);
  const [form, setForm] = useState(() => ({
    category: item?.category || defaultCategory || 'lohn',
    name: item?.name || '',
    unit: item?.unit || '',
    unit_price: item?.unit_price !== undefined && item?.unit_price !== null ? String(item.unit_price) : '',
    note: item?.note || '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Bitte eine Bezeichnung angeben.');
    if (!form.unit.trim()) return setError('Bitte eine Einheit angeben.');
    if (form.unit_price === '' || !Number.isFinite(Number(form.unit_price)) || Number(form.unit_price) < 0) {
      return setError('Bitte einen gültigen Preis angeben (0 oder größer).');
    }
    setBusy(true);
    try {
      if (isEdit) {
        await api(`/kalkulation/stammdaten/${item.id}`, { method: 'PUT', body: form });
        toast('Stammdaten-Position wurde aktualisiert.');
      } else {
        await api('/kalkulation/stammdaten', { method: 'POST', body: form });
        toast('Stammdaten-Position wurde angelegt.');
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
      title={isEdit ? 'Stammdaten-Position bearbeiten' : 'Neue Stammdaten-Position'}
      subtitle="Grundlage für Positionen in der Vorkalkulation"
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Kostenart" required>
            <select value={form.category} onChange={set('category')}>
              {KALK_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Bezeichnung" required>
            <input
              value={form.name}
              onChange={set('name')}
              placeholder="z. B. Facharbeiter GaLaBau"
              autoFocus
              required
            />
          </Field>
          <Field label="Einheit" required hint="z. B. h, m², Stück, pauschal">
            <input value={form.unit} onChange={set('unit')} list="kalk-stammdaten-units" placeholder="h" required />
            <datalist id="kalk-stammdaten-units">
              {KALK_UNITS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
          <Field label="Preis (netto je Einheit)" required>
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.unit_price}
              onChange={set('unit_price')}
              placeholder="z. B. 32,00"
              required
            />
          </Field>
          <Field label="Notiz" hint="optional" className="span-2">
            <input value={form.note} onChange={set('note')} placeholder="z. B. inkl. Betriebsstoffe" />
          </Field>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Stammdaten-Position anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function Kalkulation() {
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(() => (searchParams.get('tab') === 'stammdaten' ? 'stammdaten' : 'kalkulationen'));
  const [kalkulationen, setKalkulationen] = useState([]);
  const [stammdaten, setStammdaten] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [search, setSearch] = useState('');
  const [stammSearch, setStammSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const [kalkModalOpen, setKalkModalOpen] = useState(false);
  const [stammModal, setStammModal] = useState(null);
  const [deletingKalk, setDeletingKalk] = useState(null);
  const [deletingStamm, setDeletingStamm] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([api('/kalkulation'), api('/kalkulation/stammdaten')])
      .then(([k, s]) => {
        if (!alive) return;
        setKalkulationen(k.kalkulationen || []);
        setStammdaten(s.items || []);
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

  const filteredKalk = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return kalkulationen;
    return kalkulationen.filter((k) =>
      [k.kalkulation_number, k.title, k.client_name, k.site_address, k.project_number, k.project_name].some((v) =>
        (v || '').toLowerCase().includes(q)
      )
    );
  }, [kalkulationen, search]);

  const filteredStamm = useMemo(() => {
    const q = stammSearch.trim().toLowerCase();
    return stammdaten.filter((s) => {
      if (categoryFilter && s.category !== categoryFilter) return false;
      if (!q) return true;
      return [s.name, s.note, s.unit, KALK_CATEGORY_MAP[s.category]?.label].some((v) =>
        (v || '').toLowerCase().includes(q)
      );
    });
  }, [stammdaten, stammSearch, categoryFilter]);

  const hasStammFilter = Boolean(stammSearch.trim() || categoryFilter);

  function resetStammFilters() {
    setStammSearch('');
    setCategoryFilter('');
  }

  async function confirmDeleteKalk() {
    if (!deletingKalk) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/kalkulation/${deletingKalk.id}`, { method: 'DELETE' });
      toast(`Vorkalkulation „${deletingKalk.title}“ wurde gelöscht.`);
      setDeletingKalk(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  async function confirmDeleteStamm() {
    if (!deletingStamm) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/kalkulation/stammdaten/${deletingStamm.id}`, { method: 'DELETE' });
      toast(`Stammdaten-Position „${deletingStamm.name}“ wurde gelöscht.`);
      setDeletingStamm(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  if (loading) return <Loading />;

  return (
    <div className="page kalk-page">
      <div className="view-switch" role="group" aria-label="Bereich wählen">
        <button
          type="button"
          className={`view-switch-btn ${tab === 'kalkulationen' ? 'is-active' : ''}`}
          aria-pressed={tab === 'kalkulationen'}
          onClick={() => setTab('kalkulationen')}
        >
          Kalkulationen
        </button>
        <button
          type="button"
          className={`view-switch-btn ${tab === 'stammdaten' ? 'is-active' : ''}`}
          aria-pressed={tab === 'stammdaten'}
          onClick={() => setTab('stammdaten')}
        >
          Stammdaten
        </button>
      </div>

      {error && (
        <div className="alert alert-error alert-row">
          <span>Kalkulation konnte nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      {tab === 'kalkulationen' ? (
        <>
          <div className="page-toolbar">
            <div className="search-box">
              <Search size={17} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Bezeichnung, Nummer oder Kunde suchen …"
                aria-label="Vorkalkulationen durchsuchen"
              />
            </div>
            <span className="toolbar-count">
              {filteredKalk.length} {filteredKalk.length === 1 ? 'Vorkalkulation' : 'Vorkalkulationen'}
            </span>
            <div className="spacer" />
            <button type="button" className="btn btn-primary" onClick={() => setKalkModalOpen(true)}>
              <Plus size={17} /> Neue Kalkulation
            </button>
          </div>

          {filteredKalk.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={Calculator}
                title={kalkulationen.length === 0 ? 'Noch keine Vorkalkulationen' : 'Keine Vorkalkulationen gefunden'}
                text={
                  kalkulationen.length === 0
                    ? 'Erstelle eine Vorkalkulation mit differenzierter Zuschlagskalkulation auf Basis deiner Stammdaten (Lohn, Material, Gerät, Pflanze, Fremdunternehmer, Sonstiges).'
                    : 'Passe die Suche an, um andere Vorkalkulationen zu sehen.'
                }
                action={
                  kalkulationen.length === 0 ? (
                    <button type="button" className="btn btn-primary" onClick={() => setKalkModalOpen(true)}>
                      <Plus size={17} /> Neue Kalkulation
                    </button>
                  ) : null
                }
              />
            </div>
          ) : (
            <div className="kalk-grid">
              {filteredKalk.map((k) => (
                <article key={k.id} className="card kalk-card">
                  <div className="kalk-card-head">
                    <span className="project-number">{k.kalkulation_number}</span>
                    {k.project_id ? (
                      <span className="badge badge-green">
                        <span className="badge-dot" /> Auftrag
                      </span>
                    ) : (
                      <span className="badge badge-gray">
                        <span className="badge-dot" /> Vorkalkulation
                      </span>
                    )}
                  </div>
                  <h3>
                    <Link to={`/kalkulation/${k.id}`} className="project-title-link">
                      {k.title}
                    </Link>
                  </h3>
                  <div className="project-facts">
                    {k.client_name && (
                      <span>
                        <Building2 size={15} /> {k.client_name}
                      </span>
                    )}
                    {k.site_address && (
                      <span>
                        <MapPin size={15} /> {k.site_address}
                      </span>
                    )}
                    <span>
                      <FileText size={15} /> {k.item_count} {k.item_count === 1 ? 'Position' : 'Positionen'}
                    </span>
                  </div>
                  <div className="kalk-card-totals">
                    <div>
                      <span>Einzelkosten</span>
                      <strong>{fmtEuro(k.base_total)}</strong>
                    </div>
                    <div>
                      <span>Zuschläge</span>
                      <strong>{fmtEuro(k.surcharge_total)}</strong>
                    </div>
                    <div>
                      <span>Netto</span>
                      <strong>{fmtEuro(k.net_total)}</strong>
                    </div>
                    <div className="is-strong">
                      <span>Brutto</span>
                      <strong>{fmtEuro(k.gross_total)}</strong>
                    </div>
                  </div>
                  {k.project_id && (
                    <Link to={`/projekte/${k.project_id}`} className="kalk-project-link">
                      <FolderOpen size={14} /> Projekt {k.project_number}
                      {k.project_name ? ` · ${k.project_name}` : ''}
                    </Link>
                  )}
                  <div className="kalk-card-foot">
                    <span className="cell-sub">Stand {fmtTimestampDate(k.updated_at || k.created_at)}</span>
                    <div className="row-actions">
                      <Link to={`/kalkulation/${k.id}`} className="btn btn-sm btn-ghost">
                        Öffnen <ArrowRight size={15} />
                      </Link>
                      <button
                        type="button"
                        className="icon-btn icon-btn-danger"
                        title="Vorkalkulation löschen"
                        onClick={() => {
                          setDeleteError('');
                          setDeletingKalk(k);
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="page-toolbar">
            <div className="search-box">
              <Search size={17} />
              <input
                value={stammSearch}
                onChange={(e) => setStammSearch(e.target.value)}
                placeholder="Bezeichnung oder Notiz suchen …"
                aria-label="Stammdaten durchsuchen"
              />
            </div>
            <select
              className="toolbar-select"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Nach Kostenart filtern"
            >
              <option value="">Alle Kostenarten</option>
              {KALK_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
            <span className="toolbar-count">
              {filteredStamm.length} {filteredStamm.length === 1 ? 'Position' : 'Positionen'}
            </span>
            <div className="spacer" />
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setStammModal({ item: null, category: categoryFilter || 'lohn' })}
            >
              <Plus size={17} /> Stammdaten-Position
            </button>
          </div>

          <div className="card">
            <div className="card-head card-head-wrap">
              <div>
                <h3>Kalkulations-Stammdaten</h3>
                <p>
                  Grundlage für die Vorkalkulation: Lohn, Material, Gerät, Pflanze, Fremdunternehmer und Sonstiges – mit
                  Einheit und Preis (netto je Einheit).
                </p>
              </div>
            </div>
            {filteredStamm.length === 0 ? (
              <EmptyState
                icon={Layers}
                title={stammdaten.length === 0 ? 'Noch keine Stammdaten' : 'Keine Stammdaten gefunden'}
                text={
                  stammdaten.length === 0
                    ? 'Lege Stammdaten für die sechs Kostenarten an – daraus werden die Positionen der Vorkalkulation gebildet.'
                    : 'Passe Suche oder Kostenart-Filter an, um andere Stammdaten-Positionen zu sehen.'
                }
                action={
                  stammdaten.length === 0 ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setStammModal({ item: null, category: 'lohn' })}
                    >
                      <Plus size={17} /> Stammdaten-Position
                    </button>
                  ) : hasStammFilter ? (
                    <button type="button" className="btn btn-ghost" onClick={resetStammFilters}>
                      <FilterX size={16} /> Filter zurücksetzen
                    </button>
                  ) : null
                }
              />
            ) : (
              <div className="table-wrap">
                <table className="table table-stammdaten">
                  <thead>
                    <tr>
                      <th>Kostenart</th>
                      <th>Bezeichnung</th>
                      <th>Einheit</th>
                      <th className="num">Preis (netto)</th>
                      <th>Notiz</th>
                      <th className="actions-col">Aktionen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredStamm.map((s) => {
                      const Icon = CATEGORY_ICONS[s.category] || Layers;
                      return (
                        <tr key={s.id}>
                          <td>
                            <span className={`badge badge-${KALK_CATEGORY_MAP[s.category]?.tone || 'gray'}`}>
                              <span className="badge-dot" />
                              {KALK_CATEGORY_MAP[s.category]?.label || s.category}
                            </span>
                          </td>
                          <td>
                            <span className="cell-activity kalk-stamm-name">
                              <Icon size={15} /> {s.name}
                            </span>
                          </td>
                          <td>{s.unit}</td>
                          <td className="num nowrap">
                            <strong>{fmtEuroUnit(s.unit_price)}</strong>
                          </td>
                          <td>{s.note ? s.note : <span className="muted">–</span>}</td>
                          <td className="actions-col">
                            <div className="row-actions">
                              <button
                                type="button"
                                className="icon-btn"
                                title="Stammdaten bearbeiten"
                                onClick={() => setStammModal({ item: s, category: s.category })}
                              >
                                <Pencil size={16} />
                              </button>
                              <button
                                type="button"
                                className="icon-btn icon-btn-danger"
                                title="Stammdaten löschen"
                                onClick={() => {
                                  setDeleteError('');
                                  setDeletingStamm(s);
                                }}
                              >
                                <Trash2 size={16} />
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
        </>
      )}

      {kalkModalOpen && <KalkulationFormModal onClose={() => setKalkModalOpen(false)} />}

      {stammModal && (
        <StammdatenFormModal
          item={stammModal.item}
          defaultCategory={stammModal.category}
          onClose={() => setStammModal(null)}
          onSaved={reload}
        />
      )}

      {deletingKalk && (
        <ConfirmDialog
          title="Vorkalkulation löschen?"
          confirmLabel="Vorkalkulation löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeletingKalk(null)}
          onConfirm={confirmDeleteKalk}
        >
          <p>
            Soll die Vorkalkulation <strong>„{deletingKalk.title}“</strong> ({deletingKalk.kalkulation_number}) wirklich
            gelöscht werden?
          </p>
          <p className="muted">
            {deletingKalk.project_id
              ? 'Das bereits angelegte Projekt und sein Leistungsverzeichnis bleiben bestehen.'
              : 'Alle Positionen und ausgegebenen Dokumente dieser Vorkalkulation werden entfernt.'}
          </p>
        </ConfirmDialog>
      )}

      {deletingStamm && (
        <ConfirmDialog
          title="Stammdaten-Position löschen?"
          confirmLabel="Stammdaten-Position löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeletingStamm(null)}
          onConfirm={confirmDeleteStamm}
        >
          <p>
            Soll die Stammdaten-Position <strong>„{deletingStamm.name}“</strong> (
            {KALK_CATEGORY_MAP[deletingStamm.category]?.label || deletingStamm.category}) gelöscht werden?
          </p>
          <p className="muted">Bereits angelegte Vorkalkulationen behalten ihre Werte.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
