import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Clock,
  BookOpen,
  Camera,
  Play,
  Square,
  Trash2,
  Save,
  MapPin,
  RefreshCw,
  ImagePlus,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { ACTIVITY_SUGGESTIONS, fmtDate, fmtHours, todayISO } from '../lib/format.js';
import { ConfirmDialog, Field, Loading } from '../components/ui.jsx';

const TIME_STATUS = {
  eingereicht: ['Offen', 'amber'],
  genehmigt: ['Genehmigt', 'green'],
  abgelehnt: ['Abgelehnt', 'red'],
};

const PHOTO_MAX_BYTES = 15 * 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function currentTime() {
  const d = new Date();
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function fmtTimeStamp(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' }).format(d);
}

function readFileDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Die Datei konnte nicht gelesen werden.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Das Bild konnte nicht gelesen werden.'));
    img.src = dataUrl;
  });
}

async function preparePhoto(file) {
  if (!file) throw new Error('Bitte ein Foto auswählen.');
  const name = String(file.name || '');
  const type = String(file.type || '');
  const supported = PHOTO_TYPES.includes(type) || /\.(jpe?g|png|webp)$/i.test(name);
  if (!supported) throw new Error('Bitte ein Foto im Format JPG, PNG oder WebP wählen.');
  if (file.size > PHOTO_MAX_BYTES) throw new Error('Das Foto ist zu groß (max. 15 MB).');
  const originalUrl = await readFileDataUrl(file);
  const img = await loadImage(originalUrl);
  // Große Fotos für mobile Uploads verkleinern; kleine Originale (inkl. EXIF-GPS) unverändert senden
  if (file.size <= 6 * 1024 * 1024 && img.naturalWidth <= 2600 && img.naturalHeight <= 2600) {
    return { name: file.name || 'foto.jpg', dataUrl: originalUrl, size: file.size, compressed: false };
  }
  const maxDim = 2000;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, w, h);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
  const baseName = (file.name || 'foto').replace(/\.[^.]+$/, '');
  return { name: `${baseName}.jpg`, dataUrl, size: Math.round((dataUrl.length * 3) / 4), compressed: true };
}

function ProjectSelect({ projects, value, onChange, id = 'mobile-project' }) {
  return (
    <Field label="Projekt" required>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} disabled={projects.length === 0}>
        {projects.length === 0 ? (
          <option value="">Keine Projekte vorhanden</option>
        ) : (
          <>
            <option value="">Projekt wählen …</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.project_number} · {p.name}
              </option>
            ))}
          </>
        )}
      </select>
    </Field>
  );
}

function defaultProjectId(projects) {
  const preferred = projects.find((p) => p.status === 'laufend') || projects[0];
  return preferred ? String(preferred.id) : '';
}

function TimeMobile({ projects, user }) {
  const toast = useToast();
  const [form, setForm] = useState(() => ({
    project_id: defaultProjectId(projects),
    date: todayISO(),
    start_time: currentTime(),
    end_time: '',
    break_minutes: '0',
    activity: '',
    note: '',
  }));
  const [entries, setEntries] = useState([]);
  const [loadingEntries, setLoadingEntries] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    const day = todayISO();
    api(`/time-entries?from=${day}&to=${day}`)
      .then((d) => {
        if (!alive) return;
        const own = (d.entries || []).filter((e) => e.user_id === user.id);
        setEntries(own);
      })
      .catch((err) => {
        if (alive) setError(err.message);
      })
      .finally(() => {
        if (alive) setLoadingEntries(false);
      });
    return () => {
      alive = false;
    };
  }, [reloadKey, user.id]);

  function set(key) {
    return (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  }

  function startNow() {
    setForm((f) => ({ ...f, start_time: currentTime(), end_time: '' }));
  }

  function stopNow() {
    setForm((f) => ({ ...f, end_time: currentTime() }));
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.project_id) return setError('Bitte ein Projekt auswählen.');
    if (!form.start_time || !form.end_time) return setError('Bitte Von- und Bis-Zeit angeben.');
    setBusy(true);
    try {
      await api('/time-entries', {
        method: 'POST',
        body: {
          project_id: Number(form.project_id),
          date: form.date,
          start_time: form.start_time,
          end_time: form.end_time,
          break_minutes: Number(form.break_minutes || 0),
          activity: form.activity,
          note: form.note,
        },
      });
      toast('Zeit wurde erfasst.');
      setForm((f) => ({
        ...f,
        start_time: currentTime(),
        end_time: '',
        break_minutes: '0',
        activity: '',
        note: '',
      }));
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setError('');
    try {
      await api(`/time-entries/${deleting.id}`, { method: 'DELETE' });
      toast('Zeiteintrag wurde gelöscht.');
      setDeleting(null);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err.message);
      setDeleting(null);
    } finally {
      setDeleteBusy(false);
    }
  }

  return (
    <div className="mobile-tab-body">
      <form onSubmit={submit} className="card mobile-card form">
        <div className="mobile-card-head">
          <div className="mobile-card-icon">
            <Clock size={20} />
          </div>
          <div>
            <h3>Zeiterfassung</h3>
            <p className="cell-sub">Arbeitszeit schnell erfassen – Start/Stopp oder Zeiten eintragen.</p>
          </div>
        </div>
        <ProjectSelect projects={projects} value={form.project_id} onChange={(v) => setForm((f) => ({ ...f, project_id: v }))} />
        <div className="form-grid form-grid-2">
          <Field label="Datum" required>
            <input type="date" value={form.date} onChange={set('date')} required />
          </Field>
          <Field label="Pause (Min.)">
            <input type="number" min="0" max="600" step="5" value={form.break_minutes} onChange={set('break_minutes')} inputMode="numeric" />
          </Field>
        </div>
        <div className="mobile-time-row">
          <Field label="Von" required>
            <input type="time" value={form.start_time} onChange={set('start_time')} required />
          </Field>
          <Field label="Bis" required>
            <input type="time" value={form.end_time} onChange={set('end_time')} required />
          </Field>
          <div className="mobile-time-buttons">
            <button type="button" className="btn btn-ghost mobile-timer-btn" onClick={startNow}>
              <Play size={16} /> Start
            </button>
            <button type="button" className="btn btn-ghost mobile-timer-btn" onClick={stopNow} disabled={!form.start_time}>
              <Square size={16} /> Stopp
            </button>
          </div>
        </div>
        <Field label="Tätigkeit">
          <input
            list="mobile-activities"
            value={form.activity}
            onChange={set('activity')}
            placeholder="z. B. Pflasterarbeiten"
          />
          <datalist id="mobile-activities">
            {ACTIVITY_SUGGESTIONS.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
        </Field>
        <Field label="Notiz" hint="optional">
          <input value={form.note} onChange={set('note')} placeholder="z. B. Bereich Einfahrt" />
        </Field>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="submit" className="btn btn-primary mobile-submit" disabled={busy || projects.length === 0}>
            <Save size={16} /> {busy ? 'Speichern …' : 'Zeit speichern'}
          </button>
        </div>
      </form>

      <div className="card mobile-card">
        <div className="mobile-card-head">
          <div className="mobile-card-icon">
            <CheckCircle2 size={20} />
          </div>
          <div>
            <h3>Heute erfasst</h3>
            <p className="cell-sub">{fmtDate(todayISO())} · deine Zeiteinträge</p>
          </div>
          <div className="spacer" />
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setReloadKey((k) => k + 1)}
            title="Aktualisieren"
          >
            <RefreshCw size={15} />
          </button>
        </div>
        {loadingEntries ? (
          <Loading label="Einträge werden geladen …" />
        ) : entries.length === 0 ? (
          <p className="muted mobile-empty">Für heute sind noch keine eigenen Zeiten erfasst.</p>
        ) : (
          <ul className="mobile-entry-list">
            {entries.map((entry) => {
              const st = TIME_STATUS[entry.status] || [entry.status, 'gray'];
              const canDelete = user.role !== 'mitarbeiter' || entry.status !== 'genehmigt';
              return (
                <li key={entry.id} className="mobile-entry">
                  <div className="mobile-entry-main">
                    <strong>{entry.project_name}</strong>
                    <span className="cell-sub">
                      {entry.start_time || '–'} – {entry.end_time || '–'} · {fmtHours(entry.hours)}
                      {entry.activity ? ` · ${entry.activity}` : ''}
                    </span>
                    {entry.note && <span className="cell-sub">{entry.note}</span>}
                  </div>
                  <div className="mobile-entry-side">
                    <span className={`badge badge-${st[1]}`}>
                      <span className="badge-dot" />
                      {st[0]}
                    </span>
                    {canDelete && (
                      <button
                        type="button"
                        className="icon-btn icon-btn-danger"
                        title="Zeiteintrag löschen"
                        onClick={() => setDeleting(entry)}
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {deleting && (
        <ConfirmDialog
          title="Zeiteintrag löschen?"
          confirmLabel="Eintrag löschen"
          busy={deleteBusy}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          <p>
            Soll der Eintrag <strong>{deleting.project_name}</strong> ({deleting.start_time || '–'} – {deleting.end_time || '–'}) gelöscht
            werden?
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function DiaryMobile({ projects }) {
  const toast = useToast();
  const [projectId, setProjectId] = useState(() => defaultProjectId(projects));
  const [date, setDate] = useState(todayISO());
  const [notes, setNotes] = useState({ behinderungen: '', anordnungen: '', bemerkungen: '' });
  const [meta, setMeta] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    if (!projectId || !date) return undefined;
    api(`/bautagebuch/notes?project_id=${projectId}&date=${date}`)
      .then((res) => {
        if (!alive) return;
        const n = res.notes || {};
        setNotes({
          behinderungen: n.behinderungen || '',
          anordnungen: n.anordnungen || '',
          bemerkungen: n.bemerkungen || '',
        });
        setMeta(n.updated_at ? { updated_at: n.updated_at, updated_by_name: n.updated_by_name } : null);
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
  }, [projectId, date]);

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!projectId) return setError('Bitte ein Projekt auswählen.');
    setBusy(true);
    try {
      const res = await api('/bautagebuch/notes', {
        method: 'PUT',
        body: { project_id: Number(projectId), date, ...notes },
      });
      const n = res.notes || {};
      setMeta({ updated_at: n.updated_at, updated_by_name: n.updated_by_name });
      toast('Bautagebuch-Eintragungen wurden gespeichert.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card mobile-card form">
      <div className="mobile-card-head">
        <div className="mobile-card-icon">
          <BookOpen size={20} />
        </div>
        <div>
          <h3>Bautagebuch</h3>
          <p className="cell-sub">Behinderungen, Anordnungen und Bemerkungen des Tages erfassen.</p>
        </div>
      </div>
      <div className="form-grid form-grid-2">
        <ProjectSelect projects={projects} value={projectId} onChange={setProjectId} id="diary-project" />
        <Field label="Datum" required>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
      </div>
      {loading ? (
        <Loading label="Eintragungen werden geladen …" />
      ) : (
        <>
          <Field label="Behinderungen / Bedenken">
            <textarea
              rows={3}
              value={notes.behinderungen}
              onChange={(e) => setNotes((n) => ({ ...n, behinderungen: e.target.value }))}
              placeholder="z. B. Regen, Lieferverzug, Zufahrt blockiert"
            />
          </Field>
          <Field label="Anordnungen durch den Auftraggeber">
            <textarea
              rows={3}
              value={notes.anordnungen}
              onChange={(e) => setNotes((n) => ({ ...n, anordnungen: e.target.value }))}
              placeholder="z. B. zusätzliche Pflanzfläche"
            />
          </Field>
          <Field label="Bemerkungen">
            <textarea
              rows={3}
              value={notes.bemerkungen}
              onChange={(e) => setNotes((n) => ({ ...n, bemerkungen: e.target.value }))}
              placeholder="z. B. Besprechung mit Bauherr"
            />
          </Field>
        </>
      )}
      {meta?.updated_at && (
        <p className="cell-sub mobile-meta">
          Zuletzt gespeichert: {fmtTimeStamp(meta.updated_at)}
          {meta.updated_by_name ? ` · ${meta.updated_by_name}` : ''}
        </p>
      )}
      {error && <div className="alert alert-error">{error}</div>}
      <div className="form-actions">
        <button type="submit" className="btn btn-primary mobile-submit" disabled={busy || loading || !projectId}>
          <Save size={16} /> {busy ? 'Speichern …' : 'Eintragungen speichern'}
        </button>
      </div>
    </form>
  );
}

function PhotosMobile({ projects }) {
  const toast = useToast();
  const [projectId, setProjectId] = useState(() => defaultProjectId(projects));
  const [picked, setPicked] = useState(null);
  const [note, setNote] = useState('');
  const [coords, setCoords] = useState(null);
  const [geoBusy, setGeoBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [recent, setRecent] = useState([]);
  const [recentLoading, setRecentLoading] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const fileRef = useRef(null);
  const cameraRef = useRef(null);

  useEffect(() => {
    let alive = true;
    if (!projectId) return undefined;
    api(`/project-files?project_id=${projectId}&category=bild`)
      .then((res) => {
        if (alive) setRecent((res.files || []).slice(0, 12));
      })
      .catch(() => {
        if (alive) setRecent([]);
      })
      .finally(() => {
        if (alive) setRecentLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [projectId, reloadKey]);

  async function onPick(e) {
    setError('');
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const prepared = await preparePhoto(f);
      setPicked(prepared);
    } catch (err) {
      setPicked(null);
      setError(err.message);
    }
  }

  function requestLocation() {
    setError('');
    if (!navigator.geolocation) {
      setError('Standortbestimmung wird von diesem Gerät/Browser nicht unterstützt.');
      return;
    }
    setGeoBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          latitude: Number(pos.coords.latitude.toFixed(6)),
          longitude: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy || 0),
        });
        setGeoBusy(false);
        toast('Standort wurde übernommen.');
      },
      (err) => {
        setGeoBusy(false);
        setError(`Standort konnte nicht ermittelt werden (${err.message || 'Berechtigung prüfen'}).`);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!projectId) return setError('Bitte ein Projekt auswählen.');
    if (!picked) return setError('Bitte zuerst ein Foto aufnehmen oder auswählen.');
    setBusy(true);
    try {
      await api('/project-files', {
        method: 'POST',
        body: {
          project_id: Number(projectId),
          category: 'bild',
          filename: picked.name,
          data_base64: picked.dataUrl.split(',')[1] || '',
          note,
          ...(coords ? { latitude: coords.latitude, longitude: coords.longitude } : {}),
        },
      });
      toast('Foto wurde in der Bauakte gespeichert.');
      setPicked(null);
      setNote('');
      setCoords(null);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mobile-tab-body">
      <form onSubmit={submit} className="card mobile-card form">
        <div className="mobile-card-head">
          <div className="mobile-card-icon">
            <Camera size={20} />
          </div>
          <div>
            <h3>Baustellenfotos</h3>
            <p className="cell-sub">Foto aufnehmen und direkt in der Bauakte des Projekts (Kategorie „Bilder“) ablegen.</p>
          </div>
        </div>
        <ProjectSelect projects={projects} value={projectId} onChange={setProjectId} id="photo-project" />
        <div className="mobile-photo-actions">
          <button type="button" className="btn btn-primary mobile-photo-btn" onClick={() => cameraRef.current?.click()} disabled={busy}>
            <Camera size={18} /> Foto aufnehmen
          </button>
          <button type="button" className="btn btn-ghost mobile-photo-btn" onClick={() => fileRef.current?.click()} disabled={busy}>
            <ImagePlus size={18} /> Bild wählen
          </button>
          <input
            ref={cameraRef}
            hidden
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            onChange={onPick}
          />
          <input ref={fileRef} hidden type="file" accept="image/jpeg,image/png,image/webp" onChange={onPick} />
        </div>
        {picked && (
          <div className="mobile-photo-preview">
            <img src={picked.dataUrl} alt="Vorschau Baustellenfoto" />
            <div className="mobile-photo-preview-meta">
              <strong>{picked.name}</strong>
              <span className="cell-sub">
                {picked.compressed ? 'Für den Upload verkleinert' : 'Original'} ·{' '}
                {picked.size >= 1024 * 1024
                  ? `${(picked.size / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`
                  : `${Math.max(1, Math.round(picked.size / 1024))} KB`}
              </span>
              <button type="button" className="link-btn" onClick={() => setPicked(null)} disabled={busy}>
                Entfernen
              </button>
            </div>
          </div>
        )}
        <div className="mobile-geo-row">
          <button type="button" className="btn btn-sm btn-ghost" onClick={requestLocation} disabled={geoBusy || busy}>
            <MapPin size={15} /> {geoBusy ? 'Standort ermitteln …' : 'Standort übernehmen'}
          </button>
          {coords ? (
            <span className="cell-sub">
              {coords.latitude.toFixed(5)}, {coords.longitude.toFixed(5)}
              {coords.accuracy ? ` (±${coords.accuracy} m)` : ''}
            </span>
          ) : (
            <span className="cell-sub">Optional – EXIF-Standort des Fotos wird automatisch gelesen.</span>
          )}
        </div>
        <Field label="Notiz" hint="optional">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="z. B. Bereich Einfahrt, Schaden aufgenommen" />
        </Field>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="submit" className="btn btn-primary mobile-submit" disabled={busy || !projectId || !picked}>
            <Save size={16} /> {busy ? 'Wird hochgeladen …' : 'Foto in Bauakte speichern'}
          </button>
        </div>
      </form>

      <div className="card mobile-card">
        <div className="mobile-card-head">
          <div className="mobile-card-icon">
            <ImagePlus size={20} />
          </div>
          <div>
            <h3>Letzte Fotos</h3>
            <p className="cell-sub">Zuletzt in der Bauakte abgelegte Bilder des Projekts</p>
          </div>
          <div className="spacer" />
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setReloadKey((k) => k + 1)}
            title="Aktualisieren"
          >
            <RefreshCw size={15} />
          </button>
        </div>
        {recentLoading ? (
          <Loading label="Fotos werden geladen …" />
        ) : recent.length === 0 ? (
          <p className="muted mobile-empty">Noch keine Fotos für dieses Projekt in der Bauakte.</p>
        ) : (
          <div className="mobile-photo-grid">
            {recent.map((f) => (
              <a
                key={f.id}
                className="mobile-photo-thumb"
                href={`/api/project-files/${f.id}/file`}
                target="_blank"
                rel="noreferrer"
                title={f.title || f.filename}
              >
                <img src={`/api/project-files/${f.id}/file`} alt={f.title || f.filename} loading="lazy" />
                <span>{fmtTimeStamp(f.created_at)}</span>
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const TABS = [
  ['zeit', 'Zeiterfassung', Clock],
  ['tagebuch', 'Bautagebuch', BookOpen],
  ['fotos', 'Fotos', Camera],
];

export default function Mobile() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const raw = searchParams.get('tab');
  const tab = TABS.some(([key]) => key === raw) ? raw : 'zeit';
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  useEffect(() => {
    let alive = true;
    api('/projects')
      .then((res) => {
        if (!alive) return;
        setProjects(res.projects || []);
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

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  function selectTab(key) {
    setSearchParams(key === 'zeit' ? {} : { tab: key }, { replace: true });
  }

  if (loading) return <Loading label="Mobile Ansicht wird geladen …" />;

  return (
    <div className="page mobile-page">
      {!online && (
        <div className="alert alert-warn alert-row">
          <span>
            <AlertTriangle size={15} /> Du bist offline – Einträge können erst nach Wiederherstellung der Verbindung gespeichert werden.
          </span>
        </div>
      )}
      {error && (
        <div className="alert alert-error alert-row">
          <span>Mobile Ansicht konnte nicht geladen werden: {error}</span>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => {
              setLoading(true);
              setReloadKey((k) => k + 1);
            }}
          >
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      <div className="mobile-tabs" role="tablist" aria-label="Mobilbereich wählen">
        {TABS.map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`mobile-tab ${tab === key ? 'is-active' : ''}`}
            onClick={() => selectTab(key)}
          >
            <Icon size={19} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {projects.length === 0 && (
        <div className="alert alert-info">Es sind noch keine Projekte vorhanden. Bitte zuerst in der Verwaltung ein Projekt anlegen.</div>
      )}
      {tab === 'zeit' && <TimeMobile projects={projects} user={user} />}
      {tab === 'tagebuch' && <DiaryMobile projects={projects} />}
      {tab === 'fotos' && <PhotosMobile projects={projects} />}
    </div>
  );
}
