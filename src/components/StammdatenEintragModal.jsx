import { useState } from 'react';
import { api } from '../lib/api.js';
import { useToast } from '../hooks/useToast.js';
import { KALK_CATEGORIES, KALK_UNITS } from '../lib/kalkulation.js';
import { Field, Modal } from './ui.jsx';

// Einheitliche Eingabemaske für Kostenarten-Stammdaten und Katalog-Stammdaten (Katalogartikel).
// target: 'stammdaten' (Kostenarten-Stammdaten) | 'katalog' (Eintrag im angegebenen Katalog)
export default function StammdatenEintragModal({
  item,
  defaultCategory = 'material',
  target = 'stammdaten',
  katalog = null,
  onClose,
  onSaved,
}) {
  const toast = useToast();
  const isEdit = Boolean(item);
  const isKatalog = target === 'katalog' && katalog;
  const [form, setForm] = useState(() => ({
    category: item?.category || defaultCategory || 'material',
    article_no: item?.article_no || '',
    name: item?.name || '',
    unit: item?.unit || '',
    unit_price: item?.unit_price !== undefined && item?.unit_price !== null ? String(Number(item.unit_price)) : '',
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
    const price = Number(String(form.unit_price).trim().replace(',', '.'));
    if (String(form.unit_price).trim() === '' || !Number.isFinite(price) || price < 0) {
      return setError('Bitte einen gültigen Preis angeben (0 oder größer).');
    }
    setBusy(true);
    try {
      const body = {
        category: form.category,
        article_no: form.article_no.trim(),
        name: form.name.trim(),
        unit: form.unit.trim(),
        unit_price: price,
        note: form.note.trim(),
      };
      if (isKatalog) {
        if (isEdit) {
          await api(`/kalkulation/kataloge/${katalog.id}/artikel/${item.id}`, { method: 'PUT', body });
          toast('Stammdaten wurden aktualisiert.');
        } else {
          await api(`/kalkulation/kataloge/${katalog.id}/artikel`, { method: 'POST', body });
          toast('Stammdaten wurden hinzugefügt.');
        }
      } else if (isEdit) {
        await api(`/kalkulation/stammdaten/${item.id}`, { method: 'PUT', body });
        toast('Stammdaten wurden aktualisiert.');
      } else {
        await api('/kalkulation/stammdaten', { method: 'POST', body });
        toast('Stammdaten wurden angelegt.');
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
      title={isEdit ? 'Stammdaten bearbeiten' : 'Stammdaten hinzufügen'}
      subtitle={
        isKatalog
          ? `Katalog: ${katalog.name}`
          : 'Kostenarten-Stammdaten – Grundlage für Bestandteile in Vorkalkulation und Stammdatenpositionen'
      }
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
            <input value={form.article_no} onChange={set('article_no')} placeholder="z. B. 4711" />
          </Field>
          <Field label="Bezeichnung" required className="span-2">
            <input
              value={form.name}
              onChange={set('name')}
              placeholder="z. B. Pflastersteine Beton oder Facharbeiter GaLaBau"
              required
              autoFocus
            />
          </Field>
          <Field label="Einheit" required>
            <input
              value={form.unit}
              onChange={set('unit')}
              list="stammdaten-eintrag-units"
              placeholder="z. B. m², Stück, h"
              required
            />
            <datalist id="stammdaten-eintrag-units">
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
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Stammdaten hinzufügen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
