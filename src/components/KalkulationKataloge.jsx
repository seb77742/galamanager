import { Fragment, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FilterX,
  FolderOpen,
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
import { fmtEuroUnit } from '../lib/format.js';
import { KALK_CATEGORY_MAP, KALK_UNITS } from '../lib/kalkulation.js';
import { ConfirmDialog, EmptyState, Field, Modal } from './ui.jsx';

const CATEGORY_ICONS = {
  lohn: HardHat,
  material: Package,
  geraet: Wrench,
  pflanze: Sprout,
  fremdunternehmer: Handshake,
  sonstiges: Layers,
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

function ArtikelFormModal({ katalog, artikel, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(artikel);
  const [form, setForm] = useState(() => ({
    article_no: artikel?.article_no || '',
    name: artikel?.name || '',
    unit: artikel?.unit || '',
    unit_price: artikel?.unit_price !== null && artikel?.unit_price !== undefined ? String(Number(artikel.unit_price)) : '',
    note: artikel?.note || '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Bitte eine Materialbezeichnung angeben.');
    if (!form.unit.trim()) return setError('Bitte eine Einheit angeben.');
    const price = Number(String(form.unit_price).trim().replace(',', '.'));
    if (String(form.unit_price).trim() === '' || !Number.isFinite(price) || price < 0) {
      return setError('Bitte einen gültigen Preis angeben (0 oder größer).');
    }
    setBusy(true);
    try {
      const body = {
        article_no: form.article_no.trim(),
        name: form.name.trim(),
        unit: form.unit.trim(),
        unit_price: price,
        note: form.note.trim(),
      };
      if (isEdit) {
        await api(`/kalkulation/kataloge/${katalog.id}/artikel/${artikel.id}`, { method: 'PUT', body });
        toast('Katalogmaterial wurde aktualisiert.');
      } else {
        await api(`/kalkulation/kataloge/${katalog.id}/artikel`, { method: 'POST', body });
        toast('Katalogmaterial wurde hinzugefügt.');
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
      title={isEdit ? 'Katalogmaterial bearbeiten' : 'Katalogmaterial hinzufügen'}
      subtitle={`Katalog: ${katalog.name}`}
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Artikelnummer" hint="Optional – z. B. aus der Preisliste des Händlers">
            <input value={form.article_no} onChange={set('article_no')} placeholder="z. B. 4711" autoFocus />
          </Field>
          <Field label="Bezeichnung" required>
            <input
              value={form.name}
              onChange={set('name')}
              placeholder="z. B. Pflastersteine Beton 20×10×8"
              required
            />
          </Field>
          <Field label="Einheit" required>
            <input
              value={form.unit}
              onChange={set('unit')}
              list="katalog-artikel-units"
              placeholder="z. B. m², Stück, Palette"
              required
            />
            <datalist id="katalog-artikel-units">
              {KALK_UNITS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
          <Field label="Preis (netto je Einheit)" required hint="Einkaufs-/Listenpreis netto">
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
          <Field label="Notiz" hint="Optional – z. B. Gebindegröße, Lieferzeit, Rabatt" className="span-2">
            <textarea
              rows={2}
              value={form.note}
              onChange={set('note')}
              placeholder="z. B. Palette 60 m², Lieferzeit 5 Werktage"
            />
          </Field>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Material hinzufügen'}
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
  hasFilter = false,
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
        toast(`Material „${deleting.artikel.name}“ wurde gelöscht.`);
      }
      setDeleting(null);
      onChanged?.();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  const query = search.trim().toLowerCase();
  const noDataAtAll = stammdaten.length === 0 && kataloge.length === 0;
  const hasRows = filteredKataloge.length > 0 || filteredStamm.length > 0;

  return (
    <>
      <div className="kalk-katalog-bar">
        <span className="kalk-katalog-bar-label">
          <FolderOpen size={16} /> Kataloge als Ordner
          <span className="cell-sub">z. B. je Baustoffhändler – alle Materialien des Händlers übersichtlich gebündelt</span>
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
              ? 'Lege Teilleistungen für die Kostenarten oder einen Katalog (z. B. für einen Baustoffhändler) an – daraus werden die Bestandteile der Vorkalkulation und der Stammdatenpositionen gebildet.'
              : 'Passe Suche oder Kostenart-Filter an, um andere Stammdaten-Positionen oder Kataloge zu sehen.'
          }
          action={
            noDataAtAll ? (
              <div className="kalk-empty-actions">
                <button type="button" className="btn btn-ghost" onClick={onNewStamm}>
                  <Plus size={16} /> Teilleistung (Kostenart)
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
                <th>Kostenart</th>
                <th>Bezeichnung</th>
                <th>Einheit</th>
                <th className="num">Preis (netto)</th>
                <th>Notiz</th>
                <th className="actions-col">Aktionen</th>
              </tr>
            </thead>
            <tbody>
              {filteredKataloge.map((k) => {
                const open = expandedId === k.id;
                const artikel = k.artikel || [];
                const catalogMatches =
                  !query || [k.name, k.note].some((v) => (v || '').toLowerCase().includes(query));
                const visibleArtikel =
                  !query || catalogMatches
                    ? artikel
                    : artikel.filter((a) =>
                        [a.article_no, a.name, a.unit, a.note].some((v) =>
                          (v || '').toLowerCase().includes(query)
                        )
                      );
                return (
                  <Fragment key={`katalog-${k.id}`}>
                    <tr className={`kalk-folder-row ${open ? 'is-open' : ''}`}>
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
                            {artikel.length} {artikel.length === 1 ? 'Material' : 'Materialien'}
                          </span>
                        </button>
                        {k.note && <div className="cell-sub kalk-folder-note">{k.note}</div>}
                      </td>
                      <td className="muted">–</td>
                      <td className="num muted">–</td>
                      <td>
                        <span className="cell-sub">
                          {k.created_by_name ? `Angelegt von ${k.created_by_name}` : 'Katalogmaterialien'}
                        </span>
                      </td>
                      <td className="actions-col">
                        <div className="row-actions">
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            title="Material zum Katalog hinzufügen"
                            onClick={() => {
                              setExpandedId(k.id);
                              setArtikelModal({ katalog: k, artikel: null });
                            }}
                          >
                            <Plus size={15} /> Material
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
                          <td />
                          <td colSpan={5}>
                            <div className="kalk-folder-empty">
                              <Package size={16} />
                              <span>
                                {artikel.length === 0
                                  ? 'Noch keine Materialien in diesem Katalog.'
                                  : 'Keine Materialien passen zur Suche.'}
                              </span>
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                onClick={() => setArtikelModal({ katalog: k, artikel: null })}
                              >
                                <Plus size={15} /> Material hinzufügen
                              </button>
                            </div>
                          </td>
                        </tr>
                      ) : (
                        visibleArtikel.map((a) => (
                          <tr key={`katalog-${k.id}-artikel-${a.id}`} className="kalk-folder-child-row">
                            <td>
                              <span className={`badge badge-${KALK_CATEGORY_MAP.material?.tone || 'gray'}`}>
                                <span className="badge-dot" /> Material
                              </span>
                            </td>
                            <td>
                              <div className="kalk-folder-child-name">
                                {a.article_no && <span className="project-number">{a.article_no}</span>}
                                <strong>{a.name}</strong>
                                <span className="cell-sub kalk-folder-source">Katalog: {k.name}</span>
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
                                  title="Katalogmaterial bearbeiten"
                                  onClick={() => setArtikelModal({ katalog: k, artikel: a })}
                                >
                                  <Pencil size={16} />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn icon-btn-danger"
                                  title="Katalogmaterial löschen"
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
                        ))
                      ))}
                  </Fragment>
                );
              })}

              {filteredStamm.map((s) => {
                const Icon = CATEGORY_ICONS[s.category] || Layers;
                return (
                  <tr key={`stamm-${s.id}`}>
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
                          title="Teilleistung bearbeiten"
                          onClick={() => onEditStamm?.(s)}
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn-danger"
                          title="Teilleistung löschen"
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
          onClose={() => setArtikelModal(null)}
          onSaved={() => {
            onChanged?.();
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={deleting.type === 'katalog' ? 'Katalog löschen?' : 'Katalogmaterial löschen?'}
          confirmLabel={deleting.type === 'katalog' ? 'Katalog löschen' : 'Material löschen'}
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        >
          {deleting.type === 'katalog' ? (
            <p>
              Soll der Katalog <strong>„{deleting.katalog.name}“</strong> mit allen{' '}
              {(deleting.katalog.artikel || []).length} Materialien wirklich gelöscht werden? Bereits in Kalkulationen
              übernommene Bestandteile bleiben erhalten.
            </p>
          ) : (
            <p>
              Soll das Material <strong>„{deleting.artikel.name}“</strong> aus dem Katalog{' '}
              <strong>„{deleting.katalog.name}“</strong> gelöscht werden?
            </p>
          )}
        </ConfirmDialog>
      )}
    </>
  );
}
