import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Building2,
  MapPin,
  Calendar,
  Clock,
  Package,
  ListChecks,
  Pencil,
  Plus,
  Trash2,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api, qs } from '../lib/api.js';
import { fmtDate, fmtDateShort, fmtNum, projectProgress } from '../lib/format.js';
import {
  Avatar,
  ConfirmDialog,
  EmptyState,
  Field,
  Loading,
  Modal,
  StatusBadge,
} from '../components/ui.jsx';

const LV_UNITS = ['Stück', 'm²', 'm³', 'lfm', 'kg', 't', 'l', 'Sack', 'Palette', 'Pauschale'];

function LvTitleModal({ projectId, title, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(title);
  const [form, setForm] = useState(() => ({ title_no: title?.title_no || '', name: title?.name || '' }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Bitte eine Titelbezeichnung angeben.');
    setBusy(true);
    try {
      const body = { project_id: projectId, title_no: form.title_no, name: form.name };
      if (isEdit) {
        await api(`/lv/titles/${title.id}`, { method: 'PUT', body });
        toast('Titel wurde aktualisiert.');
      } else {
        await api('/lv/titles', { method: 'POST', body });
        toast('Titel wurde angelegt.');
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
      title={isEdit ? 'Titel bearbeiten' : 'Neuer Titel'}
      subtitle="Titel im Leistungsverzeichnis"
      onClose={busy ? undefined : onClose}
      size="sm"
    >
      <form onSubmit={submit} className="form">
        <Field label="Nummer" hint="optional, z. B. 01">
          <input value={form.title_no} onChange={set('title_no')} placeholder="01" autoFocus />
        </Field>
        <Field label="Bezeichnung" required>
          <input value={form.name} onChange={set('name')} placeholder="z. B. Erdarbeiten" required />
        </Field>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Titel anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function LvItemModal({ title, item, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(item);
  const [form, setForm] = useState(() => ({
    position_no: item?.position_no || '',
    description: item?.description || '',
    quantity: item ? String(item.quantity) : '',
    unit: item?.unit || '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.description.trim()) return setError('Bitte eine Leistungsbeschreibung angeben.');
    const qty = form.quantity === '' ? 0 : Number(form.quantity);
    if (!Number.isFinite(qty) || qty < 0) return setError('Bitte eine gültige Menge angeben (0 oder größer).');
    setBusy(true);
    try {
      const body = {
        title_id: title.id,
        position_no: form.position_no,
        description: form.description,
        quantity: qty,
        unit: form.unit,
      };
      if (isEdit) {
        await api(`/lv/items/${item.id}`, { method: 'PUT', body });
        toast('Position wurde aktualisiert.');
      } else {
        await api('/lv/items', { method: 'POST', body });
        toast('Position wurde angelegt.');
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
      title={isEdit ? 'Position bearbeiten' : 'Neue Position'}
      subtitle={`Titel ${title.title_no ? `${title.title_no} · ` : ''}${title.name}`}
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-3">
          <Field label="Pos." hint="z. B. 01.01">
            <input value={form.position_no} onChange={set('position_no')} placeholder="01.01" autoFocus />
          </Field>
          <Field label="Menge">
            <input type="number" min="0" step="0.01" value={form.quantity} onChange={set('quantity')} placeholder="z. B. 250" />
          </Field>
          <Field label="Einheit">
            <input list="lv-units" value={form.unit} onChange={set('unit')} placeholder="z. B. m³" />
            <datalist id="lv-units">
              {LV_UNITS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
        </div>
        <Field label="Beschreibung" required>
          <textarea
            rows={3}
            value={form.description}
            onChange={set('description')}
            placeholder="Leistungsbeschreibung der Position"
            required
          />
        </Field>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Position anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function ProjectDetail() {
  const { id } = useParams();
  const { canPlan } = useAuth();
  const toast = useToast();

  const [project, setProject] = useState(null);
  const [entries, setEntries] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [lvTitles, setLvTitles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [titleModal, setTitleModal] = useState(null);
  const [itemModal, setItemModal] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([
      api(`/projects/${id}`),
      api(`/time-entries${qs({ project_id: id })}`),
      api(`/materials${qs({ project_id: id })}`),
      api(`/lv${qs({ project_id: id })}`),
    ])
      .then(([p, t, m, l]) => {
        if (!alive) return;
        setProject(p.project);
        setEntries(t.entries);
        setMaterials(m.materials);
        setLvTitles(l.titles);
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
  }, [id, reloadKey]);

  function reload() {
    setReloadKey((k) => k + 1);
  }

  function retry() {
    setLoading(true);
    reload();
  }

  const entrySummary = useMemo(() => {
    const s = { count: entries.length, total: 0, open: 0 };
    for (const e of entries) {
      if (e.status === 'abgelehnt') continue;
      s.total = Math.round((s.total + e.hours) * 100) / 100;
      if (e.status !== 'genehmigt') s.open = Math.round((s.open + e.hours) * 100) / 100;
    }
    return s;
  }, [entries]);

  const lvPositionCount = useMemo(() => lvTitles.reduce((n, t) => n + t.items.length, 0), [lvTitles]);

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      if (deleteTarget.kind === 'title') {
        await api(`/lv/titles/${deleteTarget.title.id}`, { method: 'DELETE' });
        toast('Titel wurde gelöscht.');
      } else {
        await api(`/lv/items/${deleteTarget.item.id}`, { method: 'DELETE' });
        toast('Position wurde gelöscht.');
      }
      setDeleteTarget(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  if (loading) return <Loading label="Projekt wird geladen …" />;

  if (error || !project) {
    return (
      <div className="page">
        <div className="alert alert-error alert-row">
          <span>Projekt konnte nicht geladen werden: {error || 'Nicht gefunden.'}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
        <div className="detail-top">
          <Link to="/projekte" className="btn btn-ghost">
            <ArrowLeft size={16} /> Zurück zu Projekten
          </Link>
        </div>
      </div>
    );
  }

  const pct = projectProgress(project);
  const over = pct !== null && pct > 100;

  return (
    <div className="page project-detail">
      <div className="detail-top">
        <Link to="/projekte" className="btn btn-ghost btn-sm">
          <ArrowLeft size={16} /> Alle Projekte
        </Link>
      </div>

      <div className="card project-hero" style={{ '--c': project.color }}>
        <div className="project-hero-main">
          <div className="project-top">
            <span className="project-number">{project.project_number}</span>
            <StatusBadge status={project.status} />
          </div>
          <h2>{project.name}</h2>
          <div className="project-facts">
            {project.client && (
              <span>
                <Building2 size={15} /> {project.client}
              </span>
            )}
            {project.address && (
              <span>
                <MapPin size={15} /> {project.address}
              </span>
            )}
            <span>
              <Calendar size={15} />
              {project.start_date || project.end_date
                ? `${project.start_date ? fmtDate(project.start_date) : 'offen'} – ${project.end_date ? fmtDate(project.end_date) : 'offen'}`
                : 'Kein Zeitraum'}
            </span>
          </div>
          {project.description && <p className="project-desc-full">{project.description}</p>}
        </div>
        <div className="project-hero-side">
          <div className="detail-stats">
            <div className="detail-stat">
              <span>Geplant</span>
              <strong>{fmtNum(project.planned_hours, 1)} Std.</strong>
            </div>
            <div className="detail-stat">
              <span>Erfasst</span>
              <strong>{fmtNum(project.logged_hours, 1)} Std.</strong>
            </div>
            <div className="detail-stat">
              <span>Fortschritt</span>
              <strong className={over ? 'over-note' : ''}>{pct === null ? '–' : `${pct} %`}</strong>
            </div>
          </div>
          <div className="progress-bar">
            <div
              className={`progress-fill ${over ? 'is-over' : ''}`}
              style={{ width: `${Math.min(100, pct ?? 0)}%`, background: over ? undefined : project.color }}
            />
          </div>
          <div className="progress-sub">
            <span>
              {fmtNum(project.logged_hours, 1)} von {fmtNum(project.planned_hours, 0)} Std. erfasst
            </span>
            {over && <span className="over-note">über Plan</span>}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head card-head-wrap">
          <div>
            <h3 className="with-icon">
              <Clock size={18} /> Zeitenliste
            </h3>
            <p>
              {entrySummary.count} {entrySummary.count === 1 ? 'Eintrag' : 'Einträge'} aus der Zeiterfassung ·{' '}
              {fmtNum(entrySummary.total, 2)} Std. erfasst
              {entrySummary.open > 0 ? ` · davon ${fmtNum(entrySummary.open, 2)} Std. offen` : ''}
            </p>
          </div>
        </div>
        {entries.length === 0 ? (
          <EmptyState
            icon={Clock}
            title="Noch keine Zeiten erfasst"
            text="Sobald Mitarbeiter Zeiten auf dieses Projekt buchen, erscheinen sie hier."
          />
        ) : (
          <div className="table-wrap">
            <table className="table table-times">
              <thead>
                <tr>
                  <th>Datum</th>
                  {canPlan && <th>Mitarbeiter</th>}
                  <th>Zeit</th>
                  <th className="num">Stunden</th>
                  <th>Tätigkeit</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id} className={e.status === 'abgelehnt' ? 'row-rejected' : ''}>
                    <td className="nowrap">
                      <span className="cell-date">{fmtDateShort(e.date)}</span>
                    </td>
                    {canPlan && (
                      <td>
                        <span className="cell-user">
                          <Avatar name={e.user_name} color={e.user_color} size={28} />
                          {e.user_name}
                        </span>
                      </td>
                    )}
                    <td className="nowrap">
                      {e.start_time && e.end_time ? (
                        <>
                          <span className="cell-time">
                            {e.start_time}–{e.end_time}
                          </span>
                          {e.break_minutes > 0 && <span className="cell-sub"> · {e.break_minutes} Min. Pause</span>}
                        </>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td className="num nowrap">
                      <strong>{fmtNum(e.hours, 2)} h</strong>
                    </td>
                    <td>
                      <span className="cell-activity">{e.activity || '–'}</span>
                      {e.note && <span className="cell-sub cell-block">{e.note}</span>}
                    </td>
                    <td>
                      <StatusBadge status={e.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-head card-head-wrap">
          <div>
            <h3 className="with-icon">
              <Package size={18} /> Materialliste
            </h3>
            <p>
              {materials.length} {materials.length === 1 ? 'Materialposition' : 'Materialpositionen'} für dieses Projekt
            </p>
          </div>
          {canPlan && (
            <Link to={`/material?project=${project.id}`} className="btn btn-sm btn-ghost">
              <Package size={15} /> Material verwalten
            </Link>
          )}
        </div>
        {materials.length === 0 ? (
          <EmptyState
            icon={Package}
            title="Noch kein Material erfasst"
            text="Material für dieses Projekt wird auf der Seite „Material“ erfasst."
            action={
              canPlan ? (
                <Link to={`/material?project=${project.id}`} className="btn btn-primary">
                  <Plus size={16} /> Material erfassen
                </Link>
              ) : null
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Material</th>
                  <th className="num">Menge</th>
                  <th>Einheit</th>
                  <th>Notiz</th>
                </tr>
              </thead>
              <tbody>
                {materials.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <span className="cell-activity">{m.name}</span>
                    </td>
                    <td className="num nowrap">
                      <strong>{fmtNum(m.quantity, 2)}</strong>
                    </td>
                    <td>{m.unit}</td>
                    <td>{m.note ? m.note : <span className="muted">–</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-head card-head-wrap">
          <div>
            <h3 className="with-icon">
              <ListChecks size={18} /> Leistungsverzeichnis
            </h3>
            <p>
              {lvTitles.length} {lvTitles.length === 1 ? 'Titel' : 'Titel'} · {lvPositionCount}{' '}
              {lvPositionCount === 1 ? 'Position' : 'Positionen'}
            </p>
          </div>
          {canPlan && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setTitleModal({ title: null })}>
              <Plus size={15} /> Titel hinzufügen
            </button>
          )}
        </div>
        {lvTitles.length === 0 ? (
          <EmptyState
            icon={ListChecks}
            title="Noch kein Leistungsverzeichnis"
            text={
              canPlan
                ? 'Lege Titel und Positionen mit Mengen und Einheiten an.'
                : 'Für dieses Projekt wurde noch kein Leistungsverzeichnis angelegt.'
            }
            action={
              canPlan ? (
                <button type="button" className="btn btn-primary" onClick={() => setTitleModal({ title: null })}>
                  <Plus size={16} /> Titel hinzufügen
                </button>
              ) : null
            }
          />
        ) : (
          <div className="lv-list">
            {lvTitles.map((t) => (
              <section key={t.id} className="lv-title">
                <div className="lv-title-head">
                  <div className="lv-title-name">
                    {t.title_no && <span className="lv-no">{t.title_no}</span>}
                    <h4>{t.name}</h4>
                    <span className="cell-sub">
                      {t.items.length} {t.items.length === 1 ? 'Position' : 'Positionen'}
                    </span>
                  </div>
                  {canPlan && (
                    <div className="row-actions">
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => setItemModal({ title: t, item: null })}
                      >
                        <Plus size={14} /> Position
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        title="Titel bearbeiten"
                        onClick={() => setTitleModal({ title: t })}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn-danger"
                        title="Titel löschen"
                        onClick={() => {
                          setDeleteError('');
                          setDeleteTarget({ kind: 'title', title: t });
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  )}
                </div>
                {t.items.length === 0 ? (
                  <p className="muted lv-empty">Noch keine Positionen in diesem Titel.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="table lv-table">
                      <thead>
                        <tr>
                          <th>Pos.</th>
                          <th>Leistung</th>
                          <th className="num">Menge</th>
                          <th>Einheit</th>
                          {canPlan && <th className="actions-col" />}
                        </tr>
                      </thead>
                      <tbody>
                        {t.items.map((it) => (
                          <tr key={it.id}>
                            <td className="nowrap lv-pos">{it.position_no || '–'}</td>
                            <td>{it.description}</td>
                            <td className="num nowrap">
                              <strong>{fmtNum(it.quantity, 2)}</strong>
                            </td>
                            <td className="nowrap">{it.unit || '–'}</td>
                            {canPlan && (
                              <td className="actions-col">
                                <div className="row-actions">
                                  <button
                                    type="button"
                                    className="icon-btn"
                                    title="Position bearbeiten"
                                    onClick={() => setItemModal({ title: t, item: it })}
                                  >
                                    <Pencil size={15} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn icon-btn-danger"
                                    title="Position löschen"
                                    onClick={() => {
                                      setDeleteError('');
                                      setDeleteTarget({ kind: 'item', title: t, item: it });
                                    }}
                                  >
                                    <Trash2 size={15} />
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
              </section>
            ))}
          </div>
        )}
      </div>

      {titleModal && (
        <LvTitleModal projectId={project.id} title={titleModal.title} onClose={() => setTitleModal(null)} onSaved={reload} />
      )}

      {itemModal && (
        <LvItemModal title={itemModal.title} item={itemModal.item} onClose={() => setItemModal(null)} onSaved={reload} />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={deleteTarget.kind === 'title' ? 'Titel löschen?' : 'Position löschen?'}
          confirmLabel={deleteTarget.kind === 'title' ? 'Titel löschen' : 'Position löschen'}
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDelete}
        >
          {deleteTarget.kind === 'title' ? (
            <>
              <p>
                Soll der Titel <strong>„{deleteTarget.title.name}“</strong> mit seinen {deleteTarget.title.items.length}{' '}
                {deleteTarget.title.items.length === 1 ? 'Position' : 'Positionen'} wirklich gelöscht werden?
              </p>
              <p className="muted">Das kann nicht rückgängig gemacht werden.</p>
            </>
          ) : (
            <p>
              Soll die Position <strong>„{deleteTarget.item.description}“</strong> wirklich gelöscht werden?
            </p>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
