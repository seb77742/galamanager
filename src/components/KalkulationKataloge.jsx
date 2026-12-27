import { useState } from 'react';
import { ChevronDown, ChevronRight, FolderOpen, Package, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../hooks/useToast.js';
import { fmtEuroUnit, fmtTimestampDate } from '../lib/format.js';
import { KALK_UNITS } from '../lib/kalkulation.js';
import { ConfirmDialog, EmptyState, Field, Modal } from './ui.jsx';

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
            <input
              value={form.article_no}
              onChange={set('article_no')}
              placeholder="z. B. 4711"
              autoFocus
            />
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

// Kataloge in den Stammdaten (z. B. je Baustoffhändler / Lieferant) mit allen Materialien
export default function KalkulationKataloge({ kataloge = [], onChanged }) {
  const toast = useToast();
  const [expandedId, setExpandedId] = useState(() => kataloge[0]?.id ?? null);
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

  return (
    <div className="card kalk-kataloge-card">
      <div className="card-head card-head-wrap">
        <div>
          <h3>Kataloge (z. B. Baustoffhändler)</h3>
          <p>
            Lege je Händler oder Lieferanten einen Katalog mit allen seinen Materialien an (Bezeichnung, Artikelnummer,
            Einheit, Preis netto). Die Katalogmaterialien stehen in der Kalkulation in „Bestandteil hinzufügen“ unter
            „Aus Stammdaten“ (Gruppe „Katalog: …“) direkt zur Verfügung.
          </p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setKatalogModal({ item: null })}>
          <Plus size={17} /> Neuer Katalog
        </button>
      </div>

      {kataloge.length === 0 ? (
        <EmptyState
          icon={FolderOpen}
          title="Noch keine Kataloge"
          text="Erstelle z. B. einen Katalog für einen Baustoffhändler und trage seine Materialien mit Preis und Einheit ein. Diese können anschließend in der Vorkalkulation als Bestandteil übernommen werden."
          action={
            <button type="button" className="btn btn-primary" onClick={() => setKatalogModal({ item: null })}>
              <Plus size={16} /> Neuer Katalog
            </button>
          }
        />
      ) : (
        <div className="kalk-katalog-list">
          {kataloge.map((k) => {
            const open = expandedId === k.id;
            const artikel = k.artikel || [];
            return (
              <section key={k.id} className={`kalk-katalog ${open ? 'is-open' : ''}`}>
                <div className="kalk-katalog-head">
                  <button
                    type="button"
                    className="kalk-katalog-toggle"
                    aria-expanded={open}
                    onClick={() => setExpandedId(open ? null : k.id)}
                  >
                    {open ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                    <FolderOpen size={17} />
                    <strong>{k.name}</strong>
                    <span className="badge badge-gray">
                      <span className="badge-dot" />
                      {artikel.length} {artikel.length === 1 ? 'Material' : 'Materialien'}
                    </span>
                  </button>
                  <div className="kalk-katalog-actions">
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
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
                </div>
                {(k.note || k.created_by_name || k.updated_at) && (
                  <div className="kalk-katalog-meta">
                    {k.note && <span className="kalk-katalog-note">{k.note}</span>}
                    <span className="cell-sub">
                      {k.created_by_name ? `Angelegt von ${k.created_by_name} · ` : ''}
                      Stand {fmtTimestampDate(k.updated_at || k.created_at)}
                    </span>
                  </div>
                )}
                {open &&
                  (artikel.length === 0 ? (
                    <div className="kalk-katalog-empty">
                      <Package size={18} />
                      <span>Noch keine Materialien in diesem Katalog.</span>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        onClick={() => setArtikelModal({ katalog: k, artikel: null })}
                      >
                        <Plus size={15} /> Material hinzufügen
                      </button>
                    </div>
                  ) : (
                    <div className="table-wrap">
                      <table className="table kalk-katalog-table">
                        <thead>
                          <tr>
                            <th>Artikel-Nr.</th>
                            <th>Bezeichnung</th>
                            <th>Einheit</th>
                            <th className="num">Preis netto</th>
                            <th>Notiz</th>
                            <th className="actions-col">Aktionen</th>
                          </tr>
                        </thead>
                        <tbody>
                          {artikel.map((a) => (
                            <tr key={a.id}>
                              <td className="nowrap">{a.article_no || <span className="muted">–</span>}</td>
                              <td>
                                <strong>{a.name}</strong>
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
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
              </section>
            );
          })}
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
    </div>
  );
}
