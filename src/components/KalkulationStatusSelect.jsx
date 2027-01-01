import { useState } from 'react';
import { api } from '../lib/api.js';
import { useToast } from '../hooks/useToast.js';
import { kalkStatusMeta, kalkStatusOptions } from '../lib/kalkulation.js';

// Status-Auswahl für eine Vorkalkulation (Angebot in Bearbeitung / abgegeben / Auftrag erhalten / nicht erhalten)
// bzw. für einen Nachtrag (Entwurf / Eingereicht / Beauftragt / Abgelehnt)
export default function KalkulationStatusSelect({ kalkulationId, value, onChange, large = false, kind = 'kalkulation' }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const current = kalkStatusMeta(value, kind);
  const options = kalkStatusOptions(kind);

  async function change(e) {
    const next = e.target.value;
    if (next === current.value) return;
    setBusy(true);
    try {
      const res = await api(`/kalkulation/${kalkulationId}/status`, {
        method: 'PUT',
        body: { status: next },
      });
      const saved = kalkStatusMeta(res.status || next, kind).value;
      onChange?.(saved, res);
      toast(
        `${kind === 'nachtrag' ? 'Nachtragsstatus' : 'Status'} geändert: ${kalkStatusMeta(saved, kind).label}`
      );
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <select
      className={`kalk-status-select tone-${current.tone} ${large ? 'is-lg' : ''}`}
      value={current.value}
      onChange={change}
      disabled={busy}
      aria-label={kind === 'nachtrag' ? 'Status des Nachtrags' : 'Status der Kalkulation'}
      title={kind === 'nachtrag' ? 'Status des Nachtrags einstellen' : 'Status der Kalkulation einstellen'}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
