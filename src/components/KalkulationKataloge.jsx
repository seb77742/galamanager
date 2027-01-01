import { Fragment, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FilterX,
  FolderOpen,
  FolderOutput,
  GripVertical,
  Handshake,
  HardHat,
  Layers,
  Package,
  Pencil,
  Plus,
  Sprout,
  Trash2,
  Wrench,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../hooks/useToast.js';
import { fmtEuroUnit, fmtTimestampDate } from '../lib/format.js';
import { KALK_CATEGORIES, KALK_CATEGORY_MAP, KALK_UNITS } from '../lib/kalkulation.js';
import { ConfirmDialog, EmptyState, Field, Modal } from './ui.jsx';

const CATEGORY_ICONS = {
  lohn: HardHat,
  material: Package,
  geraet: Wrench,
  pflanze: Sprout,
  fremdunternehmer: Handshake,
  sonstiges: Layers,
  entsorgung: Trash2,
};

function KatalogFormModal({ item, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(item);
  const [form, setForm] = useState(() => ({
    name: item?.name || '',
    note: item?.note || '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Bitte eine Bezeichnung für den Katalog angeben.');
    setBusy(true);
    try {
      if (isEdit) {
        await api(`/kalkulation/kataloge/${item.id}`, { method: 'PUT', body: { name: form.name, note: form.note } });
        toast('Katalog wurde aktualisiert.');
      } else {
        await api('/kalkulation/kataloge', { method: 'POST', body: { name: form.name, note: form.note } });
        toast('Katalog wurde angelegt.');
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
      title={isEdit ? 'Katalog bearbeiten' : 'Neuer Katalog'}
      subtitle={isEdit ? item.name : 'z. B. Katalog eines Baustoffhändlers oder Lieferanten'}
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid">
          <Field label="Bezeichnung" required hint="z. B. Baustoffhändler Müller oder Pflanzen Katalog 2027">
            <input
              value={form.name}
              onChange={set('name')}
              placeholder="z. B. Baustoffhändler Müller"
              autoFocus
              required
            />
          </Field>
          <Field label="Notiz" hint="Optional – z. B. Ansprechpartner, Konditionen oder Stand der Preisliste">
            <textarea
              rows={3}
              value={form.note}
              onChange={set('note')}
              placeholder="z. B. Preisliste gültig ab 01.01.2027"
            />
          </Field>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Katalog anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ArtikelFormModal({ katalog, artikel, defaultCategory = 'material', onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(artikel);
  const [form, setForm] = useState(() => ({
    category: artikel?.category || defaultCategory || 'material',
    article_no: artikel?.article_no || '',
    matchcode: artikel?.matchcode || '',
    warengruppe: artikel?.warengruppe || '',
    supplier_address_id:
      artikel?.supplier_address_id !== null && artikel?.supplier_address_id !== undefined
        ? String(artikel.supplier_address_id)
        : '',
    name: artikel?.name || '',
    unit: artikel?.unit || '',
    unit_price: artikel?.unit_price !== null && artikel?.unit_price !== undefined ? String(Number(artikel.unit_price)) : '',
    note: artikel?.note || '',
    staffelpreise: (artikel?.staffelpreise || []).map((s) => ({
      min_quantity: String(Number(s.min_quantity)),
      unit_price: String(Number(s.unit_price)),
    })),
  }));
  const [lieferanten, setLieferanten] = useState([]);
  const [historie, setHistorie] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  useEffect(() => {
    let alive = true;
    api('/addresses?type=lieferant')
      .then((d) => {
        if (alive) setLieferanten(d.addresses || []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!isEdit || !artikel?.id) return undefined;
    let alive = true;
    api(`/kalkulation/kataloge/${katalog.id}/artikel/${artikel.id}/historie`)
      .then((d) => {
        if (alive) setHistorie(d.entries || []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [isEdit, artikel?.id, katalog.id]);

  function setStaffel(index, key, value) {
    setForm((f) => ({
      ...f,
      staffelpreise: f.staffelpreise.map((row, i) => (i === index ? { ...row, [key]: value } : row)),
    }));
  }

  function addStaffel() {
    setForm((f) => ({ ...f, staffelpreise: [...f.staffelpreise, { min_quantity: '', unit_price: '' }] }));
  }

  function removeStaffel(index) {
    setForm((f) => ({ ...f, staffelpreise: f.staffelpreise.filter((_, i) => i !== index) }));
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Bitte eine Bezeichnung angeben.');
    if (!form.unit.trim()) return setError('Bitte eine Einheit angeben.');
    const price = Number(String(form.unit_price).trim().replace(',', '.'));
    if (String(form.unit_price).trim() === '' || !Number.isFinite(price) || price < 0) {
      return setError('Bitte einen gültigen Preis angeben (0 oder größer).');
    }
    const staffel = [];
    const seenQty = new Set();
    for (let i = 0; i < form.staffelpreise.length; i += 1) {
      const row = form.staffelpreise[i];
      const minQty = Number(String(row.min_quantity).trim().replace(',', '.'));
      const sPrice = Number(String(row.unit_price).trim().replace(',', '.'));
      if (!Number.isFinite(minQty) || minQty <= 0) {
        return setError(`Staffelpreis ${i + 1}: Bitte eine Mindestmenge größer 0 angeben.`);
      }
      if (seenQty.has(minQty)) {
        return setError('Staffelpreise dürfen je Mindestmenge nur einmal vorkommen.');
      }
      if (String(row.unit_price).trim() === '' || !Number.isFinite(sPrice) || sPrice < 0) {
        return setError(`Staffelpreis ${i + 1}: Bitte einen gültigen Preis angeben.`);
      }
      seenQty.add(minQty);
      staffel.push({ min_quantity: minQty, unit_price: sPrice });
    }
    const selectedSupplier = form.supplier_address_id
      ? lieferanten.find((l) => String(l.id) === String(form.supplier_address_id))
      : null;
    setBusy(true);
    try {
      const body = {
        category: form.category,
        article_no: form.article_no.trim(),
        matchcode: form.matchcode.trim(),
        warengruppe: form.warengruppe.trim(),
        supplier_address_id: form.supplier_address_id ? Number(form.supplier_address_id) : null,
        supplier_name: selectedSupplier?.name || artikel?.supplier_name || null,
        name: form.name.trim(),
        unit: form.unit.trim(),
        unit_price: price,
        note: form.note.trim(),
        staffelpreise: staffel,
      };
      if (isEdit) {
        await api(`/kalkulation/kataloge/${katalog.id}/artikel/${artikel.id}`, { method: 'PUT', body });
        toast('Stammdaten wurden aktualisiert.');
      } else {
        await api(`/kalkulation/kataloge/${katalog.id}/artikel`, { method: 'POST', body });
        toast('Stammdaten wurden hinzugefügt.');
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const currentSupplierName =
    form.supplier_address_id && !lieferanten.some((l) => String(l.id) === String(form.supplier_address_id))
      ? artikel?.supplier_address_name || artikel?.supplier_name || ''
      : '';

  return (
    <Modal
      title={isEdit ? 'Stammdaten bearbeiten' : 'Stammdaten hinzufügen'}
      subtitle={`Katalog: ${katalog.name}`}
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Kostenart" required hint="Lohn, Gerät, Material, Pflanze usw.">
            <select value={form.category} onChange={set('category')} required>
              {KALK_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Artikelnummer" hint="Optional – z. B. aus der Preisliste des Händlers">
            <input value={form.article_no} onChange={set('article_no')} placeholder="z. B. 4711" autoFocus />
          </Field>
          <Field label="Matchcode" hint="Optional – Kurzkennung/Suchbegriff, z. B. PST-BETON-20">
            <input
              value={form.matchcode}
              onChange={set('matchcode')}
              placeholder="z. B. PST-BETON-20"
              list="katalog-artikel-matchcodes"
            />
            <datalist id="katalog-artikel-matchcodes">
              {(katalog.artikel || [])
                .map((a) => a.matchcode)
                .filter(Boolean)
                .map((m) => (
                  <option key={m} value={m} />
                ))}
            </datalist>
          </Field>
          <Field label="Warengruppe" hint="Optional – z. B. Pflastersteine, Substrate, Dünger">
            <input value={form.warengruppe} onChange={set('warengruppe')} placeholder="z. B. Pflastersteine" />
          </Field>
          <Field label="Bezeichnung" required className="span-2">
            <input
              value={form.name}
              onChange={set('name')}
              placeholder="z. B. Pflastersteine Beton oder Facharbeiter GaLaBau"
              required
            />
          </Field>
          <Field label="Einheit" required>
            <input
              value={form.unit}
              onChange={set('unit')}
              list="katalog-artikel-units"
              placeholder="z. B. m², Stück, h"
              required
            />
            <datalist id="katalog-artikel-units">
              {KALK_UNITS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
          <Field label="Preis (netto je Einheit)" required hint="Listenpreis netto (Grundpreis ab 1 Einheit)">
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.unit_price}
              onChange={set('unit_price')}
              placeholder="z. B. 28,50"
              required
            />
          </Field>
          <Field label="Lieferant" hint="Optional – aus Adressen (Art Lieferant)">
            <select value={form.supplier_address_id} onChange={set('supplier_address_id')}>
              <option value="">Kein Lieferant</option>
              {currentSupplierName && (
                <option value={form.supplier_address_id}>{currentSupplierName} (nicht in Adressen)</option>
              )}
              {lieferanten.map((l) => (
                <option key={l.id} value={String(l.id)}>
                  {l.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Notiz" hint="Optional – z. B. Gebindegröße, Lieferzeit, Rabatt" className="span-2">
            <textarea
              rows={2}
              value={form.note}
              onChange={set('note')}
              placeholder="z. B. Palette 60 m², Lieferzeit 5 Werktage"
            />
          </Field>
        </div>

        <div className="staffel-box">
          <div className="staffel-head">
            <div>
              <strong>Staffelpreise</strong>
              <span className="cell-sub cell-block">
                Optionale Mengenstaffeln – ab der angegebenen Menge gilt der jeweilige Preis (netto je Einheit)
              </span>
            </div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={addStaffel}>
              <Plus size={15} /> Staffel hinzufügen
            </button>
          </div>
          {form.staffelpreise.length === 0 ? (
            <p className="muted staffel-empty">Keine Staffelpreise hinterlegt – es gilt der Grundpreis.</p>
          ) : (
            <div className="staffel-rows">
              {form.staffelpreise.map((row, i) => (
                <div key={i} className="staffel-row">
                  <span className="staffel-label">ab</span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={row.min_quantity}
                    onChange={(e) => setStaffel(i, 'min_quantity', e.target.value)}
                    placeholder="Menge"
                    aria-label={`Mindestmenge Staffel ${i + 1}`}
                  />
                  <span className="staffel-unit">{form.unit || 'Einheit'}</span>
                  <span className="staffel-label">→</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.unit_price}
                    onChange={(e) => setStaffel(i, 'unit_price', e.target.value)}
                    placeholder="Preis €"
                    aria-label={`Preis Staffel ${i + 1}`}
                  />
                  <span className="staffel-label">€ / {form.unit || 'Einheit'}</span>
                  <button
                    type="button"
                    className="icon-btn icon-btn-danger"
                    title="Staffel entfernen"
                    onClick={() => removeStaffel(i)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {isEdit && historie.length > 0 && (
          <div className="preis-historie">
            <strong>Preis-Historie</strong>
            <ul className="preis-historie-list">
              {historie.map((h) => (
                <li key={h.id}>
                  <strong>{fmtEuroUnit(h.unit_price)}</strong>
                  <span className="muted">
                    {' '}
                    · {fmtTimestampDate(h.changed_at)}
                    {h.changed_by_name ? ` · ${h.changed_by_name}` : ''}
                    {h.note ? ` · ${h.note}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Stammdaten hinzufügen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Kostenarten-Stammdaten inkl. Kataloge als Ordner (z. B. je Baustoffhändler)
export default function KalkulationKataloge({
  kataloge = [],
  filteredKataloge = [],
  stammdaten = [],
  filteredStamm = [],
  search = '',
  categoryFilter = '',
  hasFilter = false,
  canReorder = true,
  onNewStamm,
  onEditStamm,
  onDeleteStamm,
  onResetFilters,
  onChanged,
}) {
  const toast = useToast();
  const [expandedId, setExpandedId] = useState(null);
  const [katalogModal, setKatalogModal] = useState(null);
  const [artikelModal, setArtikelModal] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [dragKey, setDragKey] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);
  const [orderBusy, setOrderBusy] = useState(false);
  const [movingId, setMovingId] = useState(null);

  const defaultCategory = KALK_CATEGORY_MAP[categoryFilter] ? categoryFilter : 'material';

  // Gemeinsame Reihenfolge aus Kostenarten-Stammdaten und Katalogen (sort_order)
  const orderedEntries = [
    ...filteredKataloge.map((k) => ({
      type: 'katalog',
      key: `katalog-${k.id}`,
      sort: Number(k.sort_order) || 0,
      item: k,
    })),
    ...filteredStamm.map((s) => ({
      type: 'stamm',
      key: `stamm-${s.id}`,
      sort: Number(s.sort_order) || 0,
      item: s,
    })),
  ].sort((a, b) => {
    if (a.sort !== b.sort) return a.sort - b.sort;
    if (a.type !== b.type) return a.type === 'katalog' ? -1 : 1;
    return Number(a.item.id) - Number(b.item.id);
  });

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      if (deleting.type === 'katalog') {
        await api(`/kalkulation/kataloge/${deleting.katalog.id}`, { method: 'DELETE' });
        toast(`Katalog „${deleting.katalog.name}“ wurde gelöscht.`);
        if (expandedId === deleting.katalog.id) setExpandedId(null);
      } else {
        await api(`/kalkulation/kataloge/${deleting.katalog.id}/artikel/${deleting.artikel.id}`, { method: 'DELETE' });
        toast('Stammdaten wurden gelöscht.');
      }
      setDeleting(null);
      onChanged?.();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  function handleDragStart(e, entry) {
    if (!canReorder || orderBusy || movingId) {
      e.preventDefault();
      return;
    }
    setDragKey(entry.key);
    setDropTarget(null);
    try {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', entry.key);
    } catch {
      // ältere Browser ohne dataTransfer
    }
  }

  // Drop-Zone: bei Stammdaten-Zeile über Katalog-Ordner ist der mittlere Bereich „In Katalog verschieben“,
  // oben/unten bleibt Sortieren (davor/danach); sonst immer davor/danach.
  function computeDropMode(e, entry, dragged) {
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientY - rect.top) / Math.max(1, rect.height);
    if (dragged?.type === 'stamm' && entry.type === 'katalog') {
      if (rel < 0.28) return 'before';
      if (rel > 0.72) return 'after';
      return 'inside';
    }
    return rel < 0.5 ? 'before' : 'after';
  }

  function handleDragOver(e, entry) {
    if (!canReorder || !dragKey || dragKey === entry.key) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const dragged = orderedEntries.find((x) => x.key === dragKey);
    const mode = computeDropMode(e, entry, dragged);
    setDropTarget((t) => (t && t.key === entry.key && t.mode === mode ? t : { key: entry.key, mode }));
  }

  function clearDrag() {
    setDragKey(null);
    setDropTarget(null);
  }

  async function handleDrop(e, entry) {
    if (!canReorder || !dragKey) return;
    e.preventDefault();
    const dragged = orderedEntries.find((x) => x.key === dragKey);
    const target = orderedEntries.find((x) => x.key === entry.key);
    if (!dragged || !target || dragged.key === target.key) {
      clearDrag();
      return;
    }
    const mode = computeDropMode(e, entry, dragged);
    if (mode === 'inside' && dragged.type === 'stamm' && target.type === 'katalog') {
      setOrderBusy(true);
      try {
        await api(`/kalkulation/stammdaten/${dragged.item.id}/in-katalog`, {
          method: 'POST',
          body: { katalog_id: target.item.id },
        });
        toast(`„${dragged.item.name}“ wurde in den Katalog „${target.item.name}“ verschoben.`);
        onChanged?.();
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        setOrderBusy(false);
        clearDrag();
      }
      return;
    }
    const next = orderedEntries.filter((x) => x.key !== dragged.key);
    let insertAt = next.findIndex((x) => x.key === target.key);
    if (insertAt < 0) {
      clearDrag();
      return;
    }
    if (mode === 'after') insertAt += 1;
    next.splice(insertAt, 0, dragged);
    setOrderBusy(true);
    try {
      await api('/kalkulation/stammdaten/order', {
        method: 'PUT',
        body: { items: next.map((x) => ({ type: x.type, id: x.item.id })) },
      });
      toast('Reihenfolge wurde gespeichert.');
      onChanged?.();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setOrderBusy(false);
      clearDrag();
    }
  }

  async function moveArtikelOut(katalog, artikel) {
    setMovingId(artikel.id);
    try {
      await api(`/kalkulation/kataloge/${katalog.id}/artikel/${artikel.id}/in-stammdaten`, { method: 'POST' });
      toast(`„${artikel.name}“ wurde in die Stammdaten verschoben.`);
      onChanged?.();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setMovingId(null);
    }
  }

  function dragCell(entry) {
    const enabled = canReorder && !orderBusy;
    return (
      <td className="drag-col">
        <span
          className={`kalk-stamm-drag-handle ${enabled ? '' : 'is-disabled'}`}
          draggable={enabled}
          title={canReorder ? 'Zum Sortieren ziehen' : 'Zum Sortieren Filter zurücksetzen'}
          onDragStart={(e) => handleDragStart(e, entry)}
          onDragEnd={clearDrag}
        >
          <GripVertical size={15} />
        </span>
      </td>
    );
  }

  function rowDragProps(entry) {
    if (!canReorder) return {};
    return {
      onDragOver: (e) => handleDragOver(e, entry),
      onDrop: (e) => handleDrop(e, entry),
    };
  }

  function dropClass(entry) {
    if (dropTarget?.key !== entry.key) return '';
    return `is-drop-${dropTarget.mode}`;
  }

  const query = search.trim().toLowerCase();
  const noDataAtAll = stammdaten.length === 0 && kataloge.length === 0;
  const hasRows = orderedEntries.length > 0;

  return (
    <>
      <div className="kalk-katalog-bar">
        <span className="kalk-katalog-bar-label">
          <FolderOpen size={16} /> Kataloge als Ordner
          <span className="cell-sub">
            z. B. je Baustoffhändler – Stammdaten aller Kostenarten übersichtlich gebündelt
          </span>
        </span>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setKatalogModal({ item: null })}>
          <Plus size={15} /> Neuer Katalog
        </button>
      </div>

      {!hasRows ? (
        <EmptyState
          icon={Layers}
          title={noDataAtAll ? 'Noch keine Stammdaten' : 'Keine Stammdaten gefunden'}
          text={
            noDataAtAll
              ? 'Lege Stammdaten für die Kostenarten oder einen Katalog (z. B. für einen Baustoffhändler) an – daraus werden die Bestandteile der Vorkalkulation und der Stammdatenpositionen gebildet.'
              : 'Passe Suche oder Kostenart-Filter an, um andere Stammdaten oder Kataloge zu sehen.'
          }
          action={
            noDataAtAll ? (
              <div className="kalk-empty-actions">
                <button type="button" className="btn btn-ghost" onClick={onNewStamm}>
                  <Plus size={16} /> Stammdaten
                </button>
                <button type="button" className="btn btn-primary" onClick={() => setKatalogModal({ item: null })}>
                  <Plus size={16} /> Neuer Katalog
                </button>
              </div>
            ) : hasFilter ? (
              <button type="button" className="btn btn-ghost" onClick={onResetFilters}>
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
                <th className="drag-col" aria-label="Sortieren" />
                <th>Kostenart</th>
                <th>Bezeichnung</th>
                <th>Einheit</th>
                <th className="num">Preis (netto)</th>
                <th>Notiz</th>
                <th className="actions-col">Aktionen</th>
              </tr>
            </thead>
            <tbody>
              {orderedEntries.map((entry) => {
                if (entry.type === 'katalog') {
                  const k = entry.item;
                  const open = expandedId === k.id;
                  const artikel = k.artikel || [];
                  const categoryArtikel = categoryFilter
                    ? artikel.filter((a) => (a.category || 'material') === categoryFilter)
                    : artikel;
                  const catalogMatches =
                    !query || [k.name, k.note].some((v) => (v || '').toLowerCase().includes(query));
                  const visibleArtikel =
                    !query || catalogMatches
                      ? categoryArtikel
                      : categoryArtikel.filter((a) =>
                          [
                            a.article_no,
                            a.matchcode,
                            a.warengruppe,
                            a.supplier_address_name,
                            a.supplier_name,
                            a.name,
                            a.unit,
                            a.note,
                            KALK_CATEGORY_MAP[a.category || 'material']?.label,
                          ].some((v) => (v || '').toLowerCase().includes(query))
                        );
                  const cls = `kalk-folder-row ${open ? 'is-open' : ''} ${dragKey === entry.key ? 'is-dragging' : ''} ${dropClass(entry)}`;
                  return (
                    <Fragment key={entry.key}>
                      <tr className={cls} {...rowDragProps(entry)}>
                        {dragCell(entry)}
                        <td>
                          <span className="badge badge-blue">
                            <span className="badge-dot" /> Katalog
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="kalk-folder-toggle"
                            aria-expanded={open}
                            onClick={() => setExpandedId(open ? null : k.id)}
                          >
                            {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            <FolderOpen size={17} />
                            <strong>{k.name}</strong>
                            <span className="kalk-folder-count">
                              {artikel.length} {artikel.length === 1 ? 'Eintrag' : 'Einträge'}
                            </span>
                          </button>
                          {k.note && <div className="cell-sub kalk-folder-note">{k.note}</div>}
                          {dropTarget?.key === entry.key && dropTarget.mode === 'inside' && (
                            <div className="kalk-drop-inside-hint">In Katalog „{k.name}“ verschieben</div>
                          )}
                        </td>
                        <td className="muted">–</td>
                        <td className="num muted">–</td>
                        <td>
                          <span className="cell-sub">
                            {k.created_by_name ? `Angelegt von ${k.created_by_name}` : 'Katalog'}
                          </span>
                        </td>
                        <td className="actions-col">
                          <div className="row-actions">
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              title="Stammdaten zum Katalog hinzufügen"
                              onClick={() => {
                                setExpandedId(k.id);
                                setArtikelModal({ katalog: k, artikel: null, defaultCategory });
                              }}
                            >
                              <Plus size={15} /> Stammdaten
                            </button>
                            <button
                              type="button"
                              className="icon-btn"
                              title="Katalog bearbeiten"
                              onClick={() => setKatalogModal({ item: k })}
                            >
                              <Pencil size={16} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn icon-btn-danger"
                              title="Katalog löschen"
                              onClick={() => {
                                setDeleteError('');
                                setDeleting({ type: 'katalog', katalog: k });
                              }}
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                      {open &&
                        (visibleArtikel.length === 0 ? (
                          <tr className="kalk-folder-child-row">
                            <td className="drag-col" />
                            <td colSpan={6}>
                              <div className="kalk-folder-empty">
                                <Package size={16} />
                                <span>
                                  {artikel.length === 0
                                    ? 'Noch keine Stammdaten in diesem Katalog.'
                                    : categoryArtikel.length === 0
                                      ? 'Keine Stammdaten dieser Kostenart im Katalog.'
                                      : 'Keine Stammdaten passen zur Suche.'}
                                </span>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-primary"
                                  onClick={() => setArtikelModal({ katalog: k, artikel: null, defaultCategory })}
                                >
                                  <Plus size={15} /> Stammdaten hinzufügen
                                </button>
                              </div>
                            </td>
                          </tr>
                        ) : (
                          visibleArtikel.map((a) => {
                            const cat = KALK_CATEGORY_MAP[a.category || 'material'] || KALK_CATEGORY_MAP.material;
                            const CatIcon = CATEGORY_ICONS[a.category || 'material'] || Package;
                            return (
                              <tr key={`${entry.key}-artikel-${a.id}`} className="kalk-folder-child-row">
                                <td className="drag-col" />
                                <td>
                                  <span className={`badge badge-${cat.tone || 'gray'}`}>
                                    <span className="badge-dot" /> {cat.label}
                                  </span>
                                </td>
                                <td>
                                  <div className="kalk-folder-child-name">
                                    <span className="cell-activity kalk-stamm-name">
                                      <CatIcon size={15} />
                                      {a.article_no && <span className="project-number">{a.article_no}</span>}
                                      {a.matchcode && <span className="project-number">{a.matchcode}</span>}
                                      <strong>{a.name}</strong>
                                    </span>
                                    <span className="cell-sub kalk-folder-source">
                                      Katalog: {k.name}
                                      {a.warengruppe ? ` · Warengruppe: ${a.warengruppe}` : ''}
                                      {(a.supplier_address_name || a.supplier_name)
                                        ? ` · Lieferant: ${a.supplier_address_name || a.supplier_name}`
                                        : ''}
                                      {a.staffelpreise?.length > 0
                                        ? ` · Staffel: ${a.staffelpreise
                                            .map(
                                              (s) =>
                                                `ab ${String(s.min_quantity).replace('.', ',')} ${fmtEuroUnit(s.unit_price)}`
                                            )
                                            .join(', ')}`
                                        : ''}
                                    </span>
                                  </div>
                                </td>
                                <td className="nowrap">{a.unit || '–'}</td>
                                <td className="num nowrap">
                                  <strong>{fmtEuroUnit(a.unit_price)}</strong>
                                </td>
                                <td>{a.note || <span className="muted">–</span>}</td>
                                <td className="actions-col">
                                  <div className="row-actions">
                                    <button
                                      type="button"
                                      className="icon-btn"
                                      title="In die Stammdaten verschieben"
                                      disabled={movingId === a.id || orderBusy}
                                      onClick={() => moveArtikelOut(k, a)}
                                    >
                                      <FolderOutput size={16} />
                                    </button>
                                    <button
                                      type="button"
                                      className="icon-btn"
                                      title="Stammdaten bearbeiten"
                                      onClick={() => setArtikelModal({ katalog: k, artikel: a, defaultCategory })}
                                    >
                                      <Pencil size={16} />
                                    </button>
                                    <button
                                      type="button"
                                      className="icon-btn icon-btn-danger"
                                      title="Stammdaten löschen"
                                      onClick={() => {
                                        setDeleteError('');
                                        setDeleting({ type: 'artikel', katalog: k, artikel: a });
                                      }}
                                    >
                                      <Trash2 size={16} />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        ))}
                    </Fragment>
                  );
                }

                const s = entry.item;
                const Icon = CATEGORY_ICONS[s.category] || Layers;
                const cls = `${dragKey === entry.key ? 'is-dragging' : ''} ${dropClass(entry)}`.trim();
                return (
                  <tr key={entry.key} className={cls} {...rowDragProps(entry)}>
                    {dragCell(entry)}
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
                    <td>{s.note ? s.note : <span className="muted">-</span>}</td>
                    <td className="actions-col">
                      <div className="row-actions">
                        <button
                          type="button"
                          className="icon-btn"
                          title="Stammdaten bearbeiten"
                          onClick={() => onEditStamm?.(s)}
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn-danger"
                          title="Stammdaten löschen"
                          onClick={() => onDeleteStamm?.(s)}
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

      {katalogModal && (
        <KatalogFormModal
          item={katalogModal.item}
          onClose={() => setKatalogModal(null)}
          onSaved={() => {
            onChanged?.();
          }}
        />
      )}
      {artikelModal && (
        <ArtikelFormModal
          katalog={artikelModal.katalog}
          artikel={artikelModal.artikel}
          defaultCategory={artikelModal.defaultCategory}
          onClose={() => setArtikelModal(null)}
          onSaved={() => {
            onChanged?.();
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={deleting.type === 'katalog' ? 'Katalog löschen?' : 'Stammdaten löschen?'}
          confirmLabel={deleting.type === 'katalog' ? 'Katalog löschen' : 'Stammdaten löschen'}
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          {deleting.type === 'katalog' ? (
            <p>
              Soll der Katalog <strong>„{deleting.katalog.name}“</strong> mit allen{' '}
              {(deleting.katalog.artikel || []).length} Einträgen wirklich gelöscht werden? Bereits in Kalkulationen
              übernommene Bestandteile bleiben erhalten.
            </p>
          ) : (
            <p>
              Soll der Eintrag <strong>„{deleting.artikel.name}“</strong> aus dem Katalog{' '}
              <strong>„{deleting.katalog.name}“</strong> gelöscht werden?
            </p>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
