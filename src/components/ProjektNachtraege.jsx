import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, FilePlus2, ExternalLink } from 'lucide-react';
import { api } from '../lib/api.js';
import { fmtDate, fmtEuro, fmtEuroUnit, fmtNum } from '../lib/format.js';
import { EmptyState, Loading } from './ui.jsx';

const LV_KIND_LABEL = { los: 'Los', titel: 'Titel', untertitel: 'Untertitel' };
const LV_KIND_TONE = { los: 'blue', titel: 'green', untertitel: 'amber' };
const POSITION_TYPES = [
  ['normal', 'Normal', 'gray'],
  ['bedarf', 'Bedarf / Eventual', 'amber'],
  ['wahl', 'Wahl / Alternativ', 'blue'],
  ['zulage', 'Zulage', 'green'],
];
const POSITION_TYPE_MAP = Object.fromEntries(
  POSITION_TYPES.map(([value, label, tone]) => [value, { label, tone }])
);

// Leistungsverzeichnis eines Nachtrags – gleicher Aufbau wie das normale Projekt-Leistungsverzeichnis (nur lesend)
function NachtragLvNode({ node, depth = 0, actualHoursByItem }) {
  const items = node.items || [];
  const children = node.children || [];
  const titleTotal = items.reduce((sum, it) => sum + (Number(it.total_price) || 0), 0);
  const titleHasPrices = items.some((it) => it.unit_price !== null && it.unit_price !== undefined);
  const titleHours = items.reduce((sum, it) => sum + (Number(it.hours) || 0), 0);
  const titleActualHours =
    Math.round(items.reduce((sum, it) => sum + (actualHoursByItem?.get(it.id) || 0), 0) * 100) / 100;
  const kindTone = LV_KIND_TONE[node.kind] || 'gray';

  return (
    <div className={`lv-node lv-depth-${Math.min(depth, 4)}`}>
      <section className="lv-title">
        <div className="lv-title-head">
          <div className="lv-title-name">
            {node.title_no && <span className="lv-no">{node.title_no}</span>}
            <span className={`badge badge-${kindTone} lv-kind-badge`}>
              <span className="badge-dot" />
              {LV_KIND_LABEL[node.kind] || 'Titel'}
            </span>
            <h4>{node.name}</h4>
            <span className="cell-sub">
              {items.length} {items.length === 1 ? 'Position' : 'Positionen'}
            </span>
            {(titleHours > 0 || titleActualHours > 0) && (
              <span
                className="cell-sub"
                title="Soll-Stunden aus der Kalkulation / Ist-Stunden aus dem Bautagebuch"
              >
                · Soll {fmtNum(titleHours, 2)} h
                {titleActualHours > 0 ? ` · Ist ${fmtNum(titleActualHours, 2)} h` : ''}
              </span>
            )}
            {titleHasPrices && <span className="cell-sub">· {fmtEuro(titleTotal)}</span>}
          </div>
        </div>
        {items.length > 0 && (
          <div className="table-wrap">
            <table className="table lv-table">
              <thead>
                <tr>
                  <th>Pos.</th>
                  <th>Kurztext / Langtext</th>
                  <th className="num">Menge</th>
                  <th>Einheit</th>
                  <th className="num" title="Soll-Stunden aus der Kalkulation / Ist-Stunden aus dem Bautagebuch">
                    Stunden Soll / Ist
                  </th>
                  <th>Art</th>
                  <th className="num">Einheitspreis</th>
                  <th className="num">Gesamtpreis</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => {
                  const pt = POSITION_TYPE_MAP[it.position_type] || POSITION_TYPE_MAP.normal;
                  const hasPlanHours = it.hours !== null && it.hours !== undefined;
                  const actualHours = actualHoursByItem?.get(it.id) || 0;
                  const hoursOver = hasPlanHours && actualHours > Number(it.hours) + 0.004;
                  return (
                    <tr key={it.id}>
                      <td className="nowrap lv-pos">{it.position_no || '-'}</td>
                      <td className="lv-text-cell">
                        {it.short_text && <span className="lv-short">{it.short_text}</span>}
                        {it.description && (
                          <span
                            className={it.short_text ? 'lv-long cell-sub' : 'lv-long'}
                            title={it.description}
                          >
                            {it.description}
                          </span>
                        )}
                      </td>
                      <td className="num nowrap">
                        <strong>{fmtNum(it.quantity, 2)}</strong>
                      </td>
                      <td className="nowrap">{it.unit || '-'}</td>
                      <td className="num nowrap">
                        <span className="lv-hours-pair">
                          {hasPlanHours ? (
                            <span className="lv-hours-cell" title="Soll-Stunden aus der Kalkulation">
                              <strong>{fmtNum(it.hours, 2)}</strong> h
                            </span>
                          ) : (
                            <span className="muted">-</span>
                          )}
                          {actualHours > 0 && (
                            <span
                              className={`lv-hours-ist ${hoursOver ? 'is-over' : 'is-ok'}`}
                              title="Ist-Stunden (im Bautagebuch auf diese Position gebucht)"
                            >
                              Ist {fmtNum(actualHours, 2)} h
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="nowrap">
                        <span className={`badge badge-${pt.tone}`}>
                          <span className="badge-dot" />
                          {pt.label}
                        </span>
                      </td>
                      <td className="num nowrap">
                        {it.unit_price !== null && it.unit_price !== undefined ? (
                          fmtEuroUnit(it.unit_price)
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                      <td className="num nowrap">
                        {it.total_price !== null && it.total_price !== undefined ? (
                          <strong>{fmtEuro(it.total_price)}</strong>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {items.length === 0 && children.length > 0 && (
          <p className="muted lv-empty">
            Untergliedert in {children.length} {children.length === 1 ? 'Untertitel' : 'Untertitel'}.
          </p>
        )}
      </section>
      {children.length > 0 && (
        <div className="lv-children">
          {children.map((child) => (
            <NachtragLvNode
              key={child.id}
              node={child}
              depth={depth + 1}
              actualHoursByItem={actualHoursByItem}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// Beauftragte Nachträge des Projekts: Nachträge werden im Bereich Kalkulation angelegt und kalkuliert
// (Aufbau wie eine Vorkalkulation) und erscheinen hier, sobald sie den Status „Beauftragt“ haben.
// Das Leistungsverzeichnis jedes Nachtrags wird wie das normale Projekt-Leistungsverzeichnis dargestellt.
export default function ProjektNachtraege({ projectId, lvTitles = [], actualHoursByItem }) {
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
  }, [projectId, reloadKey]);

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
                      <NachtragLvNode key={t.id} node={t} depth={0} actualHoursByItem={actualHoursByItem} />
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
