import { useState } from 'react';
import { api } from '../lib/api.js';
import { useToast } from '../hooks/useToast.js';
import { KALK_STATUS_OPTIONS, kalkStatusMeta } from '../lib/kalkulation.js';

// Status-Auswahl für eine Vorkalkulation (Angebot in Bearbeitung / abgegeben / Auftrag erhalten / nicht erhalten)
export default function KalkulationStatusSelect({ kalkulationId, value, onChange, large = false }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const current = kalkStatusMeta(value);

  async function change(e) {
    const next = e.target.value;
    if (next === current.value) return;
    setBusy(true);
    try {
      const res = await api(`/kalkulation/${kalkulationId}/status`, {
        method: 'PUT',
        body: { status: next },
      });
      const saved = kalkStatusMeta(res.status || next).value;
      onChange?.(saved);
      toast(`Status geändert: ${kalkStatusMeta(saved).label}`);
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
      aria-label="Status der Kalkulation"
      title="Status der Kalkulation einstellen"
    >
      {KALK_STATUS_OPTIONS.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
