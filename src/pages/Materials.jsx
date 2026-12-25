import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Search, Pencil, Trash2, Package, RefreshCw, FilterX } from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { fmtNum } from '../lib/format.js';
import { ConfirmDialog, EmptyState, Field, Loading, Modal } from '../components/ui.jsx';

const UNITS = ['Stück', 'm²', 'm³', 'lfm', 'kg', 't', 'l', 'Sack', 'Palette', 'Pauschale'];

function MaterialFormModal({ material, projects, defaultProjectId, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(material);
  const [form, setForm] = useState(() => ({
    project_id: String(
      material?.project_id ?? defaultProjectId ?? projects.find((p) => p.status === 'laufend')?.id ?? projects[0]?.id ?? ''
    ),
    name: material?.name || '',
    quantity: material ? String(material.quantity) : '',
    unit: material?.unit || 'Stück',
    note: material?.note || '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.project_id) return setError('Bitte ein Projekt auswählen.');
    if (!form.name.trim()) return setError('Bitte eine Materialbezeichnung angeben.');
    const qty = Number(form.quantity);
    if (!Number.isFinite(qty) || qty <= 0) return setError('Bitte eine Menge größer als 0 angeben.');
    if (!form.unit.trim()) return setError('Bitte eine Einheit angeben.');
    setBusy(true);
    try {
      const body = {
        project_id: Number(form.project_id),
        name: form.name,
        quantity: qty,
        unit: form.unit.trim(),
        note: form.note,
      };
      if (isEdit) {
        await api(`/materials/${material.id}`, { method: 'PUT', body });
        toast('Material wurde aktualisiert.');
      } else {
        await api('/materials', { method: 'POST', body });
        toast('Material wurde erfasst.');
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
      title={isEdit ? 'Material bearbeiten' : 'Material erfassen'}
      subtitle={isEdit ? `${material.project_name} · ${material.project_number}` : 'Material für ein Projekt erfassen'}
      onClose={busy ? undefined : onClose}
      size="md"
    >
      {projects.length === 0 ? (
        <div className="alert alert-info">Es gibt noch keine Projekte. Lege zuerst ein Projekt an, bevor du Material erfassen kannst.</div>
      ) : (
        <form onSubmit={submit} className="form">
          <Field label="Projekt" required>
            <select value={form.project_id} onChange={set('project_id')} required autoFocus>
              <option value="">Projekt wählen …</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.project_number} · {p.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Material / Bezeichnung" required>
            <input value={form.name} onChange={set('name')} placeholder="z. B. Verbundpflaster Nevada" required />
          </Field>
          <div className="form-grid form-grid-2">
            <Field label="Menge" required>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={form.quantity}
                onChange={set('quantity')}
                placeholder="z. B. 65"
                required
              />
            </Field>
            <Field label="Einheit" required>
              <input list="material-units" value={form.unit} onChange={set('unit')} placeholder="z. B. m²" required />
              <datalist id="material-units">
                {UNITS.map((u) => (
                  <option key={u} value={u} />
                ))}
              </datalist>
            </Field>
          </div>
          <Field label="Notiz">
            <input value={form.note} onChange={set('note')} placeholder="optional, z. B. Farbe, Lieferant" />
          </Field>
          {error && <div className="alert alert-error">{error}</div>}
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Abbrechen
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Material speichern'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export default function Materials() {
  const { canPlan } = useAuth();
  const toast = useToast();
  const [searchParams] = useSearchParams();

  const [materials, setMaterials] = useState([]);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState(() => searchParams.get('project') || '');
  const [modal, setModal] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([api('/materials'), api('/projects')])
      .then(([m, p]) => {
        if (!alive) return;
        setMaterials(m.materials);
        setProjects(p.projects);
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
    return materials.filter((m) => {
      if (projectFilter && m.project_id !== Number(projectFilter)) return false;
      if (!q) return true;
      return [m.name, m.note, m.project_name, m.project_number, m.unit].some((v) => (v || '').toLowerCase().includes(q));
    });
  }, [materials, search, projectFilter]);

  const hasFilter = Boolean(search.trim() || projectFilter);

  function resetFilters() {
    setSearch('');
    setProjectFilter('');
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/materials/${deleting.id}`, { method: 'DELETE' });
      toast(`Material „${deleting.name}“ wurde gelöscht.`);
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
            placeholder="Material, Projekt oder Notiz suchen …"
            aria-label="Material durchsuchen"
          />
        </div>
        <select
          className="toolbar-select"
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          aria-label="Nach Projekt filtern"
        >
          <option value="">Alle Projekte</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.project_number} · {p.name}
            </option>
          ))}
        </select>
        <span className="toolbar-count">
          {filtered.length} {filtered.length === 1 ? 'Materialposition' : 'Materialpositionen'}
        </span>
        <div className="spacer" />
        {canPlan && (
          <button type="button" className="btn btn-primary" onClick={() => setModal({ material: null })}>
            <Plus size={17} /> Material erfassen
          </button>
        )}
      </div>

      {error && (
        <div className="alert alert-error alert-row">
          <span>Material konnte nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      <div className="card">
        {filtered.length === 0 ? (
          <EmptyState
            icon={Package}
            title={materials.length === 0 ? 'Noch kein Material erfasst' : 'Keine Materialien gefunden'}
            text={
              materials.length === 0
                ? 'Erfasse Material mit Menge und Einheit – es erscheint dann auf der Projektseite in der Materialliste.'
                : 'Passe Suche oder Projektfilter an, um andere Materialien zu sehen.'
            }
            action={
              materials.length === 0 ? (
                canPlan ? (
                  <button type="button" className="btn btn-primary" onClick={() => setModal({ material: null })}>
                    <Plus size={17} /> Material erfassen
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
            <table className="table table-materials">
              <thead>
                <tr>
                  <th>Material</th>
                  <th>Projekt</th>
                  <th className="num">Menge</th>
                  <th>Einheit</th>
                  <th>Notiz</th>
                  {canPlan && <th className="actions-col">Aktionen</th>}
                </tr>
              </thead>
              <tbody>
                {filtered.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <span className="cell-activity">{m.name}</span>
                    </td>
                    <td>
                      <span className="cell-project">
                        <i style={{ background: m.project_color }} />
                        <span>{m.project_name}</span>
                      </span>
                      <span className="cell-sub cell-block">{m.project_number}</span>
                    </td>
                    <td className="num nowrap">
                      <strong>{fmtNum(m.quantity, 2)}</strong>
                    </td>
                    <td>{m.unit}</td>
                    <td>{m.note ? m.note : <span className="muted">–</span>}</td>
                    {canPlan && (
                      <td className="actions-col">
                        <div className="row-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            title="Material bearbeiten"
                            onClick={() => setModal({ material: m })}
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-danger"
                            title="Material löschen"
                            onClick={() => {
                              setDeleteError('');
                              setDeleting(m);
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

      {modal && (
        <MaterialFormModal
          material={modal.material}
          projects={projects}
          defaultProjectId={projectFilter ? Number(projectFilter) : undefined}
          onClose={() => setModal(null)}
          onSaved={reload}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Material löschen?"
          confirmLabel="Material löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          <p>
            Soll <strong>„{deleting.name}“</strong> ({fmtNum(deleting.quantity, 2)} {deleting.unit}) aus der Materialliste von{' '}
            <strong>{deleting.project_name}</strong> wirklich gelöscht werden?
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
