import { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { api } from '../lib/api.js';
import { Loading, Modal } from './ui.jsx';

function fmtDateTime(value) {
  if (!value) return '–';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '–';
  return new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

// Änderungshistorie für LV bzw. Vorkalkulation (Einträge kommen von /lv/historie bzw. /kalkulation/:id/historie)
export default function VerlaufModal({ title, subtitle, path, onClose }) {
  const [entries, setEntries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api(path)
      .then((d) => {
        if (!alive) return;
        setEntries(d.entries || []);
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
  }, [path]);

  return (
    <Modal title={title} subtitle={subtitle} onClose={onClose} size="lg">
      {loading ? (
        <Loading label="Verlauf wird geladen …" />
      ) : error ? (
        <div className="alert alert-error">{error}</div>
      ) : entries.length === 0 ? (
        <div className="mini-empty">
          <History size={16} /> Noch keine Änderungen protokolliert.
        </div>
      ) : (
        <ul className="verlauf-list">
          {entries.map((e) => {
            const changes = Array.isArray(e.details?.changes) ? e.details.changes : [];
            return (
              <li key={e.id} className="verlauf-item">
                <div className="verlauf-head">
                  <strong>{e.summary}</strong>
                  <span className="verlauf-meta">
                    {fmtDateTime(e.created_at)}
                    {e.created_by_name ? ` · ${e.created_by_name}` : ''}
                  </span>
                </div>
                {changes.length > 0 && (
                  <ul className="verlauf-changes">
                    {changes.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}
