import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  Building2,
  MapPin,
  Calendar,
  FolderKanban,
  RefreshCw,
  ArrowRight,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import {
  PROJECT_COLORS,
  STATUS_LABELS,
  fmtDate,
  fmtNum,
  projectProgress,
} from '../lib/format.js';
import {
  ColorPicker,
  ConfirmDialog,
  EmptyState,
  Field,
  Loading,
  Modal,
  StatusBadge,
} from '../components/ui.jsx';

function suggestNumber(projects) {
  const year = new Date().getFullYear();
  let max = 0;
  for (const p of projects) {
    const m = /(\d+)\s*$/.exec(p.project_number || '');
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return `GA-${year}-${String(max + 1).padStart(3, '0')}`;
}

function emptyForm(projects) {
  return {
    project_number: suggestNumber(projects),
    name: '',
    client: '',
    address: '',
    description: '',
    status: 'geplant',
    start_date: '',
    end_date: '',
    planned_hours: '',
    color: PROJECT_COLORS[projects.length % PROJECT_COLORS.length],
  };
}

// Anschrift eines Kunden aus den Adressen als Projektadresse („Straße, PLZ Ort“)
function customerAddress(a) {
  const line2 = [a.zip, a.city].filter(Boolean).join(' ');
  return [a.street, line2].filter(Boolean).join(', ');
}

function ProjectFormModal({ project, projects, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(project);
  const [form, setForm] = useState(() =>
    isEdit
      ? {
          project_number: project.project_number,
          name: project.name,
          client: project.client || '',
          address: project.address || '',
          description: project.description || '',
          status: project.status,
          start_date: project.start_date || '',
          end_date: project.end_date || '',
          planned_hours: project.planned_hours ?? '',
          color: project.color || PROJECT_COLORS[0],
        }
      : emptyForm(projects)
  );
  const [customers, setCustomers] = useState([]);
  // '__keep__' = bisheriger Kundenname eines bestehenden Projekts, der (noch) nicht in den Adressen steht
  const [customerId, setCustomerId] = useState(() => (isEdit && project.client ? '__keep__' : ''));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Kunden aus dem Adressverzeichnis laden (nur Art „Kunde“) – Datenquelle für „Kunde / Auftraggeber“
  useEffect(() => {
    let alive = true;
    api('/addresses?type=kunde')
      .then((d) => {
        if (!alive) return;
        setCustomers(d.addresses);
        if (isEdit && project.client) {
          const match = d.addresses.find(
            (a) => a.name.toLowerCase() === String(project.client).trim().toLowerCase()
          );
          setCustomerId(match ? String(match.id) : '__keep__');
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isEdit, project]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const legacyClient = customerId === '__keep__' ? form.client : '';

  function onPickCustomer(e) {
    const value = e.target.value;
    setCustomerId(value);
    if (value === '__keep__') return;
    if (!value) {
      setForm((f) => ({ ...f, client: '' }));
      return;
    }
    const c = customers.find((x) => String(x.id) === value);
    if (!c) return;
    setForm((f) => ({ ...f, client: c.name, address: customerAddress(c) }));
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.project_number.trim()) return setError('Bitte eine Projektnummer angeben.');
    if (!form.name.trim()) return setError('Bitte einen Projektnamen angeben.');
    setBusy(true);
    try {
      const body = { ...form, planned_hours: form.planned_hours === '' ? 0 : Number(form.planned_hours) };
      if (isEdit) {
        await api(`/projects/${project.id}`, { method: 'PUT', body });
        toast('Projekt wurde aktualisiert.');
      } else {
        await api('/projects', { method: 'POST', body });
        toast('Projekt wurde angelegt.');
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
      title={isEdit ? 'Projekt bearbeiten' : 'Neues Projekt'}
      subtitle={isEdit ? project.project_number : 'Baustelle oder Auftrag anlegen'}
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Projektnummer" required>
            <input value={form.project_number} onChange={set('project_number')} placeholder="GA-2026-022" required />
          </Field>
          <Field label="Status">
            <select value={form.status} onChange={set('status')}>
              {Object.entries(STATUS_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Projektname" required className="span-2">
            <input value={form.name} onChange={set('name')} placeholder="z. B. Neugestaltung Stadtgarten" required />
          </Field>
          <Field
            label="Kunde / Auftraggeber"
            hint={
              customers.length === 0 && !legacyClient ? (
                <>
                  Noch keine Kunden in den Adressen –{' '}
                  <Link to="/adressen" className="inline-link">
                    Adressen
                  </Link>{' '}
                  pflegen.
                </>
              ) : (
                'Aus dem Bereich Adressen (Kunden) – die Anschrift wird in „Adresse / Baustelle“ übernommen.'
              )
            }
          >
            <select
              value={customerId}
              onChange={onPickCustomer}
              aria-label="Kunde / Auftraggeber"
              disabled={customers.length === 0 && !legacyClient}
            >
              {customers.length === 0 && !legacyClient ? (
                <option value="">Noch keine Kunden in den Adressen</option>
              ) : (
                <option value="">Kunde wählen …</option>
              )}
              {legacyClient && <option value="__keep__">{legacyClient} (bisheriger Eintrag)</option>}
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.city ? ` · ${c.city}` : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Adresse / Baustelle">
            <input value={form.address} onChange={set('address')} placeholder="Straße, PLZ Ort" />
          </Field>
          <Field label="Startdatum">
            <input type="date" value={form.start_date} onChange={set('start_date')} />
          </Field>
          <Field label="Enddatum">
            <input type="date" value={form.end_date} onChange={set('end_date')} />
          </Field>
          <Field label="Geplante Stunden" hint="Grundlage für den Fortschritt">
            <input type="number" min="0" step="0.5" value={form.planned_hours} onChange={set('planned_hours')} placeholder="z. B. 320" />
          </Field>
          <div className="field">
            <span className="field-label">Farbe</span>
            <ColorPicker value={form.color} onChange={(c) => setForm((f) => ({ ...f, color: c }))} colors={PROJECT_COLORS} />
          </div>
          <Field label="Beschreibung" className="span-2">
            <textarea rows={3} value={form.description} onChange={set('description')} placeholder="Kurze Beschreibung der Arbeiten …" />
          </Field>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Projekt anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function Projects() {
  const { canPlan } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modal, setModal] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    let alive = true;
    api('/projects')
      .then((d) => {
        if (!alive) return;
        setProjects(d.projects);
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
    return projects.filter((p) => {
      if (statusFilter && p.status !== statusFilter) return false;
      if (!q) return true;
      return [p.name, p.project_number, p.client, p.address].some((v) => (v || '').toLowerCase().includes(q));
    });
  }, [projects, search, statusFilter]);

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/projects/${deleting.id}`, { method: 'DELETE' });
      toast(`Projekt „${deleting.name}“ wurde gelöscht.`);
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
            placeholder="Projekt, Kunde oder Nummer suchen …"
            aria-label="Projekte durchsuchen"
          />
        </div>
        <select className="toolbar-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Status filtern">
          <option value="">Alle Status</option>
          {Object.entries(STATUS_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <span className="toolbar-count">
          {filtered.length} {filtered.length === 1 ? 'Projekt' : 'Projekte'}
        </span>
        <div className="spacer" />
        {canPlan && (
          <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: 'create', project: null })}>
            <Plus size={17} /> Neues Projekt
          </button>
        )}
      </div>

      {error && (
        <div className="alert alert-error alert-row">
          <span>Projekte konnten nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={FolderKanban}
            title={projects.length === 0 ? 'Noch keine Projekte' : 'Keine Projekte gefunden'}
            text={
              projects.length === 0
                ? 'Lege dein erstes Projekt an, um Zeiten und Einsätze darauf zu buchen.'
                : 'Passe Suche oder Statusfilter an, um andere Projekte zu sehen.'
            }
            action={
              canPlan && projects.length === 0 ? (
                <button type="button" className="btn btn-primary" onClick={() => setModal({ mode: 'create', project: null })}>
                  <Plus size={17} /> Erstes Projekt anlegen
                </button>
              ) : null
            }
          />
        </div>
      ) : (
        <div className="project-grid">
          {filtered.map((p) => {
            const pct = projectProgress(p);
            const over = pct !== null && pct > 100;
            return (
              <article
                key={p.id}
                className="project-card project-card-link"
                style={{ '--c': p.color }}
                onClick={(e) => {
                  if (e.target.closest('button, a')) return;
                  navigate(`/projekte/${p.id}`);
                }}
              >
                <div className="project-top">
                  <span className="project-number">{p.project_number}</span>
                  <StatusBadge status={p.status} />
                </div>
                <h3>
                  <Link to={`/projekte/${p.id}`} className="project-title-link">
                    {p.name}
                  </Link>
                </h3>
                <div className="project-facts">
                  {p.client && (
                    <span>
                      <Building2 size={15} /> {p.client}
                    </span>
                  )}
                  {p.address && (
                    <span>
                      <MapPin size={15} /> {p.address}
                    </span>
                  )}
                </div>
                {p.description && <p className="project-desc">{p.description}</p>}

                <div className="project-progress">
                  <div className="progress-top">
                    <span className="progress-label">Fortschritt</span>
                    <span className={`progress-pct ${over ? 'is-over' : ''}`}>{pct === null ? '–' : `${pct} %`}</span>
                  </div>
                  <div className="progress-bar">
                    <div
                      className={`progress-fill ${over ? 'is-over' : ''}`}
                      style={{ width: `${Math.min(100, pct ?? 0)}%`, background: over ? undefined : p.color }}
                    />
                  </div>
                  <div className="progress-sub">
                    <span>
                      {fmtNum(p.logged_hours, 1)} Std. erfasst
                      {p.planned_hours > 0 ? ` von ${fmtNum(p.planned_hours, 0)} Std.` : ''}
                    </span>
                    {over && <span className="over-note">über Plan</span>}
                  </div>
                </div>

                <div className="project-foot">
                  <span className="project-dates">
                    <Calendar size={15} />
                    {p.start_date || p.end_date
                      ? `${p.start_date ? fmtDate(p.start_date) : 'offen'} – ${p.end_date ? fmtDate(p.end_date) : 'offen'}`
                      : 'Kein Zeitraum'}
                  </span>
                  <span className="project-foot-right">
                    <Link to={`/projekte/${p.id}`} className="project-detail-link">
                      Details <ArrowRight size={15} />
                    </Link>
                    {canPlan && (
                      <div className="project-actions">
                        <button
                          type="button"
                          className="icon-btn"
                          title="Projekt bearbeiten"
                          onClick={() => setModal({ mode: 'edit', project: p })}
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn-danger"
                          title="Projekt löschen"
                          onClick={() => {
                            setDeleteError('');
                            setDeleting(p);
                          }}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    )}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {modal && (
        <ProjectFormModal
          project={modal.project}
          projects={projects}
          onClose={() => setModal(null)}
          onSaved={reload}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Projekt löschen?"
          confirmLabel="Projekt löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          <p>
            Möchtest du das Projekt <strong>„{deleting.name}“</strong> wirklich löschen?
          </p>
          <p className="muted">
            Alle zugehörigen Zeiteinträge und Einsätze werden ebenfalls gelöscht. Das kann nicht rückgängig gemacht werden.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
