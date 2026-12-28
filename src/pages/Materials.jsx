import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  Package,
  RefreshCw,
  FilterX,
  FileText,
  Upload,
  Camera,
  AlertTriangle,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { fmtEuroUnit, fmtNum, fmtTimestampDate } from '../lib/format.js';
import { ConfirmDialog, EmptyState, Field, Loading, Modal } from '../components/ui.jsx';

const UNITS = ['Stück', 'm²', 'm³', 'lfm', 'kg', 't', 'l', 'Sack', 'Palette', 'Pauschale'];

// Art/Herkunft des Materials
const ORIGINS = [
  ['vom_lager', 'Vom Lager', 'blue'],
  ['zum_lager', 'Zum Lager', 'amber'],
  ['lieferant', 'Lieferant', 'green'],
];
const ORIGIN_MAP = Object.fromEntries(ORIGINS.map(([value, label, tone]) => [value, { label, tone }]));

const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
// Lieferschein beim Material (Art „Lieferant“): dieselben Dateitypen wie in der Bauakte
const NOTE_DOCUMENT_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/vnd.dwg',
];
const NOTE_FILE_TYPES = [...PHOTO_TYPES, ...NOTE_DOCUMENT_TYPES];
const NOTE_FILE_ACCEPT =
  'image/jpeg,image/png,image/webp,application/pdf,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.dwg';
const NOTE_FILE_EXT_RE = /\.(pdf|jpe?g|png|webp|docx?|xlsx?|pptx?|dwg)$/i;
const NOTE_FILE_TYPES_LABEL = 'PDF, JPG, PNG, WebP, Word, Excel, PowerPoint oder DWG';
const NOTE_IMAGE_EXT_RE = /\.(jpe?g|png|webp)$/i;

function noteFileInfo(file) {
  const name = String(file?.name || '');
  const type = String(file?.type || '');
  const isPdf = type === 'application/pdf' || /\.pdf$/i.test(name);
  const isImage = !isPdf && (PHOTO_TYPES.includes(type) || NOTE_IMAGE_EXT_RE.test(name));
  const ext = (name.toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';
  return {
    isPdf,
    isImage,
    ext,
    supported: NOTE_FILE_TYPES.includes(type) || NOTE_FILE_EXT_RE.test(name),
  };
}

function deliveryNoteHref(item) {
  const base = `/api/delivery-notes/${item.delivery_note_id}`;
  if (item.delivery_note_kind === 'stock') return `${base}/pdf`;
  if (item.delivery_note_kind === 'image') return `${base}/image`;
  return `${base}/file`;
}

function deliveryNoteLinkLabel(kind) {
  if (kind === 'stock' || kind === 'pdf') return 'PDF';
  if (kind === 'image') return 'Ansehen';
  return 'Datei';
}

function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

function OriginBadge({ origin }) {
  const o = ORIGIN_MAP[origin] || { label: origin || '–', tone: 'gray' };
  return (
    <span className={`badge badge-${o.tone}`}>
      <span className="badge-dot" />
      {o.label}
    </span>
  );
}

export function MaterialFormModal({ material, projects, defaultProjectId, canPrice = true, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(material);
  const fileRef = useRef(null);
  const cameraRef = useRef(null);
  const [form, setForm] = useState(() => ({
    project_id: String(
      material?.project_id ?? defaultProjectId ?? projects.find((p) => p.status === 'laufend')?.id ?? projects[0]?.id ?? ''
    ),
    name: material?.name || '',
    quantity: material ? String(material.quantity) : '',
    unit: material?.unit || 'Stück',
    origin: material?.origin || 'vom_lager',
    price: material?.price !== null && material?.price !== undefined ? String(material.price) : '',
    note: material?.note || '',
  }));
  const [noteFile, setNoteFile] = useState(null);
  // Zusätzlich Lieferschein (PDF) aus dem Lager für Material „Vom Lager“ / „Zum Lager“ erstellen
  const [createDeliveryNote, setCreateDeliveryNote] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  function onNoteFile(e) {
    setError('');
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const info = noteFileInfo(f);
    if (!info.supported) {
      setError(`Bitte eine Datei im Format ${NOTE_FILE_TYPES_LABEL} wählen.`);
      return;
    }
    if (f.size > MAX_PHOTO_BYTES) {
      setError('Die Datei ist zu groß (max. 15 MB). Bitte eine kleinere Datei wählen.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () =>
      setNoteFile({
        name: f.name || `lieferschein.${info.ext || (info.isPdf ? 'pdf' : 'jpg')}`,
        size: f.size,
        type: f.type || '',
        isPdf: info.isPdf,
        isImage: info.isImage,
        ext: info.ext,
        dataUrl: String(reader.result),
      });
    reader.onerror = () => setError('Die Datei konnte nicht gelesen werden.');
    reader.readAsDataURL(f);
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.project_id) return setError('Bitte ein Projekt auswählen.');
    if (!form.name.trim()) return setError('Bitte eine Materialbezeichnung angeben.');
    const qty = Number(form.quantity);
    if (!Number.isFinite(qty) || qty <= 0) return setError('Bitte eine Menge größer als 0 angeben.');
    if (!form.unit.trim()) return setError('Bitte eine Einheit angeben.');
    let price = null;
    if (canPrice && String(form.price).trim() !== '') {
      price = Number(String(form.price).trim().replace(',', '.'));
      if (!Number.isFinite(price) || price < 0) {
        return setError('Bitte einen gültigen Preis angeben (0 oder größer).');
      }
    }
    setBusy(true);
    try {
      const withDeliveryNote =
        !isEdit && createDeliveryNote && (form.origin === 'vom_lager' || form.origin === 'zum_lager');
      const body = {
        project_id: Number(form.project_id),
        name: form.name,
        quantity: qty,
        unit: form.unit.trim(),
        origin: form.origin,
        ...(canPrice ? { price } : {}),
        note: form.note,
        ...(withDeliveryNote ? { create_delivery_note: true } : {}),
      };
      if (noteFile) {
        body.delivery_note = { filename: noteFile.name, data_base64: noteFile.dataUrl.split(',')[1] || '' };
      }
      if (isEdit) {
        await api(`/materials/${material.id}`, { method: 'PUT', body });
        toast('Material wurde aktualisiert.');
      } else {
        const res = await api('/materials', { method: 'POST', body });
        toast(
          res?.material?.delivery_note_kind === 'stock'
            ? 'Material wurde erfasst und Lieferschein erstellt.'
            : 'Material wurde erfasst.'
        );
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
          {canPrice && (
            <Field
              label="Preis (netto je Einheit)"
              hint="optional – nur für Admin/Bauleiter sichtbar; Material mit Preis wird in den Kalkulations-Stammdaten angeboten"
            >
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.price}
                onChange={set('price')}
                placeholder="z. B. 12,50 € / m²"
              />
            </Field>
          )}
          <Field
            label="Art"
            required
            hint={
              form.origin === 'vom_lager'
                ? 'Material kommt aus dem eigenen Lager.'
                : form.origin === 'zum_lager'
                  ? 'Material geht ins Lager, z. B. zur Entsorgung – wird beim Speichern dem Lagermaterial hinzugefügt.'
                  : 'Material wurde von einem Lieferanten angeliefert - Lieferschein unten hinterlegen.'
            }
          >
            <select value={form.origin} onChange={set('origin')}>
              {ORIGINS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>

          {!isEdit && (form.origin === 'vom_lager' || form.origin === 'zum_lager') && (
            <div className="field">
              <span className="field-label">Lieferschein</span>
              <label className="dn-check">
                <input
                  type="checkbox"
                  checked={createDeliveryNote}
                  onChange={(e) => setCreateDeliveryNote(e.target.checked)}
                  disabled={busy}
                />
                <span className="dn-check-text">
                  <strong>Lieferschein erstellen (PDF)</strong>
                  <span className="cell-sub">
                    {form.origin === 'vom_lager'
                      ? 'Beim Speichern wird zusätzlich ein Lieferschein mit diesem Material erstellt und die Menge vom passenden Lagerartikel abgebucht (Name und Einheit müssen im Lagermaterial vorhanden sein).'
                      : 'Beim Speichern wird zusätzlich ein Lieferschein mit diesem Material erstellt. Die Menge wird wie gewohnt dem Lager gutgeschrieben – der Lieferschein ändert den Bestand nicht.'}
                  </span>
                </span>
              </label>
            </div>
          )}

          {form.origin === 'lieferant' && (
            <div className="field">
              <span className="field-label">Lieferschein</span>
              <div className="dn-pick">
                <button type="button" className="btn btn-ghost" onClick={() => fileRef.current?.click()} disabled={busy}>
                  <Upload size={16} /> Datei hinzufügen
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => cameraRef.current?.click()} disabled={busy}>
                  <Camera size={16} /> Foto aufnehmen
                </button>
                <input ref={fileRef} hidden type="file" accept={NOTE_FILE_ACCEPT} onChange={onNoteFile} />
                <input ref={cameraRef} hidden type="file" accept="image/*" capture="environment" onChange={onNoteFile} />
              </div>
              {material?.delivery_note_id && material.delivery_note_kind !== 'stock' && !noteFile && (
                <div className="dn-existing">
                  <FileText size={15} />
                  <span>Hinterlegt: {material.delivery_note_filename}</span>
                  <a
                    href={deliveryNoteHref(material)}
                    target="_blank"
                    rel="noreferrer"
                    className="link-btn"
                  >
                    {material.delivery_note_kind === 'file' ? 'Herunterladen' : 'Ansehen'}
                  </a>
                </div>
              )}
              {noteFile && (
                <div className="dn-picked">
                  {noteFile.isImage ? (
                    <img src={noteFile.dataUrl} alt="Vorschau Lieferschein" />
                  ) : (
                    <span className="dn-picked-doc" aria-hidden="true">
                      <FileText size={36} />
                    </span>
                  )}
                  <div className="dn-picked-info">
                    <strong>{noteFile.name}</strong>
                    <span className="cell-sub">
                      {noteFile.isPdf
                        ? 'PDF'
                        : noteFile.isImage
                          ? 'Bild'
                          : noteFile.ext
                            ? `${noteFile.ext.toUpperCase()}-Datei`
                            : 'Dokument'}{' '}
                      · {fmtSize(noteFile.size)}
                    </span>
                    <button type="button" className="link-btn" onClick={() => setNoteFile(null)} disabled={busy}>
                      Entfernen
                    </button>
                  </div>
                </div>
              )}
              <span className="field-hint">
                {NOTE_FILE_TYPES_LABEL}, max. 15 MB. Optional – kann später ergänzt werden.{' '}
                {material?.delivery_note_id && material.delivery_note_kind !== 'stock'
                  ? 'Eine neue Datei ersetzt den hinterlegten Lieferschein (der bisherige bleibt in der Projekt-Lieferscheinliste).'
                  : 'Der Lieferschein erscheint auch in der Lieferscheinliste des Projekts.'}
              </span>
            </div>
          )}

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

function StockItemFormModal({ item, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(item);
  const [form, setForm] = useState(() => ({
    name: item?.name || '',
    stock: item ? String(item.stock) : '',
    unit: item?.unit || 'Stück',
    price: item?.price !== null && item?.price !== undefined ? String(item.price) : '',
    min_stock: item?.min_stock !== null && item?.min_stock !== undefined ? String(item.min_stock) : '',
    max_stock: item?.max_stock !== null && item?.max_stock !== undefined ? String(item.max_stock) : '',
    note: item?.note || '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Bitte eine Materialbezeichnung angeben.');
    const stock = form.stock === '' ? 0 : Number(form.stock);
    if (!Number.isFinite(stock) || stock < 0) return setError('Bitte einen Bestand von 0 oder größer angeben.');
    if (!form.unit.trim()) return setError('Bitte eine Einheit angeben.');
    let price = null;
    if (String(form.price).trim() !== '') {
      price = Number(String(form.price).trim().replace(',', '.'));
      if (!Number.isFinite(price) || price < 0) {
        return setError('Bitte einen gültigen Preis angeben (0 oder größer).');
      }
    }
    const parseLimit = (value, label) => {
      if (String(value).trim() === '') return { ok: true, value: null };
      const n = Number(String(value).trim().replace(',', '.'));
      if (!Number.isFinite(n) || n < 0) return { ok: false, error: `Bitte einen ${label} von 0 oder größer angeben.` };
      return { ok: true, value: n };
    };
    const minParsed = parseLimit(form.min_stock, 'Mindestbestand');
    if (!minParsed.ok) return setError(minParsed.error);
    const maxParsed = parseLimit(form.max_stock, 'Höchstbestand');
    if (!maxParsed.ok) return setError(maxParsed.error);
    if (minParsed.value !== null && maxParsed.value !== null && minParsed.value > maxParsed.value) {
      return setError('Der Mindestbestand darf nicht größer als der Höchstbestand sein.');
    }
    setBusy(true);
    try {
      const body = {
        name: form.name,
        stock,
        unit: form.unit.trim(),
        price,
        min_stock: minParsed.value,
        max_stock: maxParsed.value,
        note: form.note,
      };
      if (isEdit) {
        await api(`/stock-items/${item.id}`, { method: 'PUT', body });
        toast('Lagermaterial wurde aktualisiert.');
      } else {
        await api('/stock-items', { method: 'POST', body });
        toast('Lagermaterial wurde erfasst.');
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
      title={isEdit ? 'Lagermaterial bearbeiten' : 'Lagermaterial erfassen'}
      subtitle="Material auf Lager (Bestand der Firma) – daraus können Lieferscheine erstellt werden"
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <Field label="Material / Bezeichnung" required>
          <input value={form.name} onChange={set('name')} placeholder="z. B. Verbundpflaster Nevada" required autoFocus />
        </Field>
        <div className="form-grid form-grid-2">
          <Field label="Bestand" hint="Aktuell auf Lager">
            <input type="number" min="0" step="0.01" value={form.stock} onChange={set('stock')} placeholder="z. B. 120" />
          </Field>
          <Field label="Einheit" required>
            <input list="stock-units" value={form.unit} onChange={set('unit')} placeholder="z. B. m²" required />
            <datalist id="stock-units">
              {UNITS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
        </div>
        <div className="form-grid form-grid-2">
          <Field label="Mindestbestand" hint="optional – Warnung bei Unterschreitung">
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.min_stock}
              onChange={set('min_stock')}
              placeholder="z. B. 20"
            />
          </Field>
          <Field label="Höchstbestand" hint="optional – Warnung bei Überschreitung">
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.max_stock}
              onChange={set('max_stock')}
              placeholder="z. B. 200"
            />
          </Field>
        </div>
        <Field
          label="Preis (netto je Einheit)"
          hint="optional - nur für Admin/Bauleiter sichtbar; Lagermaterial mit Preis wird in den Kalkulations-Stammdaten angeboten"
        >
          <input
            type="number"
            min="0"
            step="0.01"
            value={form.price}
            onChange={set('price')}
            placeholder="z. B. 12,50 € / m²"
          />
        </Field>
        <Field label="Notiz">
          <input value={form.note} onChange={set('note')} placeholder="optional, z. B. Farbe, Lagerort" />
        </Field>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Lagermaterial speichern'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function Materials() {
  const { canPlan } = useAuth();
  const toast = useToast();
  const [searchParams] = useSearchParams();

  const [materials, setMaterials] = useState([]);
  const [stockItems, setStockItems] = useState([]);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [tab, setTab] = useState('material');
  const [search, setSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState(() => searchParams.get('project') || '');
  const [originFilter, setOriginFilter] = useState('');
  const [stockSearch, setStockSearch] = useState('');
  const [modal, setModal] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [stockModal, setStockModal] = useState(null);
  const [deletingStock, setDeletingStock] = useState(null);
  const [stockDeleteBusy, setStockDeleteBusy] = useState(false);
  const [stockDeleteError, setStockDeleteError] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([api('/materials'), api('/projects'), api('/stock-items')])
      .then(([m, p, s]) => {
        if (!alive) return;
        setMaterials(m.materials);
        setProjects(p.projects);
        setStockItems(s.items);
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
      if (originFilter && m.origin !== originFilter) return false;
      if (!q) return true;
      return [m.name, m.note, m.project_name, m.project_number, m.unit, ORIGIN_MAP[m.origin]?.label].some((v) =>
        (v || '').toLowerCase().includes(q)
      );
    });
  }, [materials, search, projectFilter, originFilter]);

  const filteredStock = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    if (!q) return stockItems;
    return stockItems.filter((s) => [s.name, s.note, s.unit].some((v) => (v || '').toLowerCase().includes(q)));
  }, [stockItems, stockSearch]);

  // Artikel unter Mindestbestand bzw. über Höchstbestand (Warnung im Lagermaterial)
  const stockWarnings = useMemo(
    () =>
      stockItems
        .map((s) => {
          const stock = Number(s.stock) || 0;
          const belowMin = s.min_stock !== null && s.min_stock !== undefined && stock < Number(s.min_stock);
          const aboveMax = s.max_stock !== null && s.max_stock !== undefined && stock > Number(s.max_stock);
          return { ...s, belowMin, aboveMax };
        })
        .filter((s) => s.belowMin || s.aboveMax),
    [stockItems]
  );

  const hasFilter = Boolean(search.trim() || projectFilter || originFilter);

  function resetFilters() {
    setSearch('');
    setProjectFilter('');
    setOriginFilter('');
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

  async function confirmDeleteStock() {
    if (!deletingStock) return;
    setStockDeleteBusy(true);
    setStockDeleteError('');
    try {
      await api(`/stock-items/${deletingStock.id}`, { method: 'DELETE' });
      toast(`Lagermaterial „${deletingStock.name}“ wurde gelöscht.`);
      setDeletingStock(null);
      reload();
    } catch (err) {
      setStockDeleteError(err.message);
    } finally {
      setStockDeleteBusy(false);
    }
  }

  if (loading) return <Loading />;

  return (
    <div className="page">
      <div className="view-switch" role="group" aria-label="Bereich wählen">
        <button
          type="button"
          className={`view-switch-btn ${tab === 'material' ? 'is-active' : ''}`}
          aria-pressed={tab === 'material'}
          onClick={() => setTab('material')}
        >
          Material
        </button>
        <button
          type="button"
          className={`view-switch-btn ${tab === 'lager' ? 'is-active' : ''}`}
          aria-pressed={tab === 'lager'}
          onClick={() => setTab('lager')}
        >
          Lagermaterial
        </button>
      </div>

      {error && (
        <div className="alert alert-error alert-row">
          <span>Material konnte nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      {tab === 'material' ? (
        <>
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
        <select
          className="toolbar-select"
          value={originFilter}
          onChange={(e) => setOriginFilter(e.target.value)}
          aria-label="Nach Art filtern"
        >
          <option value="">Alle Arten</option>
          {ORIGINS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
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

      <div className="card">
        {filtered.length === 0 ? (
          <EmptyState
            icon={Package}
            title={materials.length === 0 ? 'Noch kein Material erfasst' : 'Keine Materialien gefunden'}
            text={
              materials.length === 0
                ? 'Erfasse Material mit Menge, Einheit und Art (vom Lager, zum Lager oder Lieferant) – es erscheint dann auf der Projektseite in der Materialliste.'
                : 'Passe Suche oder Filter an, um andere Materialien zu sehen.'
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
                  <th>Art</th>
                  <th className="num">Menge</th>
                  {canPlan && <th className="num">Preis / Einheit</th>}
                  <th>Verbucht am</th>
                  <th>Notiz</th>
                  <th>Lieferschein</th>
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
                    <td>
                      <OriginBadge origin={m.origin} />
                    </td>
                    <td className="num nowrap">
                      <strong>{fmtNum(m.quantity, 2)}</strong> {m.unit}
                    </td>
                    {canPlan && (
                      <td className="num nowrap">
                        {m.price !== null && m.price !== undefined ? (
                          <strong>{fmtEuroUnit(m.price)}</strong>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                    )}
                    <td className="nowrap">{fmtTimestampDate(m.created_at)}</td>
                    <td>{m.note ? m.note : <span className="muted">–</span>}</td>
                    <td className="nowrap">
                      {m.delivery_note_id ? (
                        <a
                          className="btn btn-sm btn-ghost"
                          href={deliveryNoteHref(m)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <FileText size={14} /> {deliveryNoteLinkLabel(m.delivery_note_kind)}
                        </a>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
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
        </>
      ) : (
        <>
      <div className="page-toolbar">
        <div className="search-box">
          <Search size={17} />
          <input
            value={stockSearch}
            onChange={(e) => setStockSearch(e.target.value)}
            placeholder="Lagermaterial suchen …"
            aria-label="Lagermaterial durchsuchen"
          />
        </div>
        <span className="toolbar-count">{filteredStock.length} Artikel</span>
        <div className="spacer" />
        {canPlan && (
          <button type="button" className="btn btn-primary" onClick={() => setStockModal({ item: null })}>
            <Plus size={17} /> Lagermaterial erfassen
          </button>
        )}
      </div>

      <div className="card">
        {stockWarnings.length > 0 && (
          <div className="alert alert-warn stock-warn-banner">
            <AlertTriangle size={17} />
            <span>
              <strong>
                {stockWarnings.length} {stockWarnings.length === 1 ? 'Artikel' : 'Artikel'} außerhalb des Bestellrahmens:
              </strong>{' '}
              {stockWarnings
                .map((s) =>
                  `${s.name} (${
                    s.belowMin
                      ? `unter Mindestbestand ${fmtNum(s.min_stock, 2)}`
                      : `über Höchstbestand ${fmtNum(s.max_stock, 2)}`
                  })`
                )
                .join(' · ')}
            </span>
          </div>
        )}
        {filteredStock.length === 0 ? (
          <EmptyState
            icon={Package}
            title={stockItems.length === 0 ? 'Noch kein Lagermaterial erfasst' : 'Keine Lagermaterialien gefunden'}
            text={
              stockItems.length === 0
                ? 'Erfasse das Material auf Lager (Bezeichnung, Bestand, Einheit).'
                : 'Passe die Suche an, um andere Artikel zu sehen.'
            }
            action={
              stockItems.length === 0 ? (
                canPlan ? (
                  <button type="button" className="btn btn-primary" onClick={() => setStockModal({ item: null })}>
                    <Plus size={17} /> Lagermaterial erfassen
                  </button>
                ) : null
              ) : (
                <button type="button" className="btn btn-ghost" onClick={() => setStockSearch('')}>
                  <FilterX size={16} /> Suche zurücksetzen
                </button>
              )
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table table-materials">
              <thead>
                <tr>
                  <th>Material</th>
                  <th className="num">Bestand</th>
                  <th>Einheit</th>
                  {canPlan && <th className="num">Preis / Einheit</th>}
                  <th>Notiz</th>
                  {canPlan && <th className="actions-col">Aktionen</th>}
                </tr>
              </thead>
              <tbody>
                {filteredStock.map((s) => {
                  const stock = Number(s.stock) || 0;
                  const belowMin = s.min_stock !== null && s.min_stock !== undefined && stock < Number(s.min_stock);
                  const aboveMax = s.max_stock !== null && s.max_stock !== undefined && stock > Number(s.max_stock);
                  return (
                  <tr key={s.id}>
                    <td>
                      <span className="cell-activity">{s.name}</span>
                      {(s.min_stock !== null && s.min_stock !== undefined) ||
                      (s.max_stock !== null && s.max_stock !== undefined) ? (
                        <span className="cell-sub cell-block">
                          Rahmen: {s.min_stock !== null && s.min_stock !== undefined ? `Min. ${fmtNum(s.min_stock, 2)}` : '–'} ·{' '}
                          {s.max_stock !== null && s.max_stock !== undefined ? `Max. ${fmtNum(s.max_stock, 2)}` : '–'}
                        </span>
                      ) : null}
                    </td>
                    <td className="num nowrap">
                      <strong>{fmtNum(s.stock, 2)}</strong>
                      {belowMin && (
                        <span className="stock-warn-note is-min" title={`Bestand unter Mindestbestand (${fmtNum(s.min_stock, 2)})`}>
                          <AlertTriangle size={11} /> unter Min. ({fmtNum(s.min_stock, 2)})
                        </span>
                      )}
                      {aboveMax && (
                        <span className="stock-warn-note is-max" title={`Bestand über Höchstbestand (${fmtNum(s.max_stock, 2)})`}>
                          <AlertTriangle size={11} /> über Max. ({fmtNum(s.max_stock, 2)})
                        </span>
                      )}
                    </td>
                    <td>{s.unit}</td>
                    {canPlan && (
                      <td className="num nowrap">
                        {s.price !== null && s.price !== undefined ? (
                          <strong>{fmtEuroUnit(s.price)}</strong>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                    )}
                    <td>{s.note ? s.note : <span className="muted">–</span>}</td>
                    {canPlan && (
                      <td className="actions-col">
                        <div className="row-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            title="Lagermaterial bearbeiten"
                            onClick={() => setStockModal({ item: s })}
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-danger"
                            title="Lagermaterial löschen"
                            onClick={() => {
                              setStockDeleteError('');
                              setDeletingStock(s);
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
        </>
      )}

      {modal && (
        <MaterialFormModal
          material={modal.material}
          projects={projects}
          defaultProjectId={projectFilter ? Number(projectFilter) : undefined}
          onClose={() => setModal(null)}
          onSaved={reload}
        />
      )}

      {stockModal && (
        <StockItemFormModal item={stockModal.item} onClose={() => setStockModal(null)} onSaved={reload} />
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
          {deleting.origin === 'zum_lager' && (
            <p className="muted">Die dem Lagermaterial zugerechnete Menge wird wieder abgezogen.</p>
          )}
          {deleting.delivery_note_id && (
            <p className="muted">Der hinterlegte Lieferschein bleibt in der Lieferscheinliste des Projekts erhalten.</p>
          )}
        </ConfirmDialog>
      )}

      {deletingStock && (
        <ConfirmDialog
          title="Lagermaterial löschen?"
          confirmLabel="Lagermaterial löschen"
          busy={stockDeleteBusy}
          error={stockDeleteError}
          onCancel={() => setDeletingStock(null)}
          onConfirm={confirmDeleteStock}
        >
          <p>
            Soll <strong>„{deletingStock.name}“</strong> (Bestand {fmtNum(deletingStock.stock, 2)} {deletingStock.unit}) aus dem
            Lagermaterial gelöscht werden?
          </p>
          <p className="muted">Bereits erstellte Lieferscheine behalten diese Position.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
