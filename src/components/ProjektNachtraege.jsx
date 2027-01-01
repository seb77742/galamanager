import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, FilePlus2, ExternalLink } from 'lucide-react';
import { api } from '../lib/api.js';
import { fmtDate, fmtEuro, fmtEuroUnit, fmtNum } from '../lib/format.js';
import { EmptyState, Loading } from './ui.jsx';
import LvTitleNode from './LvTitleNode.jsx';

// Beauftragte Nachträge des Projekts: Nachträge werden im Bereich Kalkulation angelegt und kalkuliert
// (Aufbau wie eine Vorkalkulation) und erscheinen hier, sobald sie den Status „Beauftragt“ haben.
// Das Leistungsverzeichnis jedes Nachtrags wird wie das normale Projekt-Leistungsverzeichnis dargestellt.
export default function ProjektNachtraege({
  projectId,
  lvTitles = [],
  actualHoursByItem,
  canPlan = true,
  onAddItem,
  onAddChild,
  onEditTitle,
  onDeleteTitle,
  onEditItem,
  onDeleteItem,
}) {
  const [nachtraege, setNachtraege] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    api(`/projects/${projectId}/nachtraege`)
      .then((d) => {
        if (!alive) return;
        setNachtraege(d.nachtraege || []);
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
  }, [projectId, reloadKey, lvTitles]);

  const reload = () => setReloadKey((k) => k + 1);
  const totalNet = nachtraege.reduce((s, n) => s + (Number(n.net_total) || 0), 0);

  if (loading) return <Loading label="Nachträge werden geladen …" />;

  return (
    <div className="nachtraege">
      {error && (
        <div className="alert alert-error alert-row">
          <span>Nachträge konnten nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={reload}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      <div className="section-toolbar">
        <span className="cell-sub">
          {nachtraege.length} {nachtraege.length === 1 ? 'beauftragter Nachtrag' : 'beauftragte Nachträge'}
          {nachtraege.length > 0 ? ` · Summe netto ${fmtEuro(totalNet)}` : ''}
          {' · '}Nachträge werden in der Kalkulation angelegt und kalkuliert
        </span>
        <div className="spacer" />
        <Link to="/kalkulation?tab=kalkulationen&nachtrag=1" className="btn btn-sm btn-primary">
          <FilePlus2 size={15} /> Neuen Nachtrag kalkulieren
        </Link>
      </div>

      {nachtraege.length === 0 ? (
        <EmptyState
          icon={FilePlus2}
          title="Noch keine beauftragten Nachträge"
          text="Nachträge werden zuerst im Bereich Kalkulation angelegt und mit demselben Aufbau wie eine Vorkalkulation kalkuliert (Leistungsverzeichnis, Bestandteile, Zuschlagskalkulation, Dokumente). Sobald ein Nachtrag den Status „Beauftragt“ erhält, erscheint er hier in den Projektdetails – sein Leistungsverzeichnis steht dann auch im Bautagebuch zur Zeiterfassung zur Verfügung."
          action={
            <Link to="/kalkulation?tab=kalkulationen&nachtrag=1" className="btn btn-primary">
              <FilePlus2 size={17} /> Nachtrag in Kalkulation anlegen
            </Link>
          }
        />
      ) : (
        <div className="aufmass-sheets">
          {nachtraege.map((n) => {
            const tree = (lvTitles || []).filter(
              (t) => Number(t.nachtrag_kalkulation_id) === Number(n.id)
            );
            return (
              <div key={n.id} className="aufmass-sheet nachtrag-card">
                <div className="aufmass-sheet-head">
                  <div>
                    <span className="project-number">{n.kalkulation_number}</span> <strong>{n.title}</strong>{' '}
                    <span className="badge badge-green">
                      <span className="badge-dot" />
                      Beauftragt
                    </span>
                    <span className="cell-sub cell-block">
                      {n.auftrag_datum ? `Beauftragt am ${fmtDate(n.auftrag_datum)} · ` : ''}
                      {n.position_count} {n.position_count === 1 ? 'Position' : 'Positionen'}
                      {n.lohn_hours > 0 ? ` · ${fmtNum(n.lohn_hours, 2)} h Lohn` : ''}
                      {n.description ? ` · Begründung: ${n.description}` : ''}
                    </span>
                  </div>
                  <div className="row-actions mn-sheet-actions">
                    <div className="nachtrag-sum">
                      <span className="cell-sub">Netto</span>
                      <strong>{fmtEuro(n.net_total)}</strong>
                      <span className="cell-sub">Brutto {fmtEuro(n.gross_total)}</span>
                    </div>
                    <Link to={`/kalkulation/${n.id}`} className="btn btn-sm btn-ghost">
                      Kalkulation öffnen <ExternalLink size={14} />
                    </Link>
                  </div>
                </div>
                {tree.length > 0 ? (
                  <div className="lv-list nachtrag-lv-list">
                    {tree.map((t) => (
                      <LvTitleNode
                        key={t.id}
                        node={t}
                        depth={0}
                        canPlan={canPlan}
                        actualHoursByItem={actualHoursByItem}
                        onAddItem={onAddItem}
                        onAddChild={onAddChild}
                        onEditTitle={onEditTitle}
                        onDeleteTitle={onDeleteTitle}
                        onEditItem={onEditItem}
                        onDeleteItem={onDeleteItem}
                      />
                    ))}
                  </div>
                ) : n.positions?.length > 0 ? (
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Pos.</th>
                          <th>Kurz-/Langtext</th>
                          <th className="num">Menge</th>
                          <th>Einheit</th>
                          <th className="num">EP netto</th>
                          <th className="num">GP netto</th>
                        </tr>
                      </thead>
                      <tbody>
                        {n.positions.map((p) => (
                          <tr key={p.id}>
                            <td className="nowrap lv-pos">{p.position_no || '–'}</td>
                            <td>
                              <span className="cell-activity">{p.short_text || p.description || '–'}</span>
                              {p.short_text && p.description && p.description !== p.short_text && (
                                <span className="cell-sub cell-block">{p.description}</span>
                              )}
                            </td>
                            <td className="num nowrap">{fmtNum(p.quantity, 2)}</td>
                            <td>{p.unit || '–'}</td>
                            <td className="num nowrap">
                              {p.calculated ? fmtEuroUnit(p.unit_price) : <span className="muted">offen</span>}
                            </td>
                            <td className="num nowrap">
                              {p.calculated ? <strong>{fmtEuro(p.total_price)}</strong> : <span className="muted">–</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
                {n.note && <p className="muted aufmass-note">Hinweis: {n.note}</p>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
