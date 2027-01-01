import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calculator, Euro, FileText, FilterX, Plus, RefreshCw, Search, Trash2, TrendingUp } from 'lucide-react';
import { api } from '../lib/api.js';
import { fmtDate, fmtEuro } from '../lib/format.js';
import { KALK_STATUS_OPTIONS } from '../lib/kalkulation.js';
import KalkulationStatusSelect from './KalkulationStatusSelect.jsx';
import { EmptyState, Loading } from './ui.jsx';

function SummaryCard({ icon: Icon, tone, label, value, sub }) {
  return (
    <div className="stat-card">
      <div className={`stat-icon tone-${tone}`}>
        <Icon size={21} />
      </div>
      <div className="stat-info">
        <span className="stat-label">{label}</span>
        <div className="stat-value-row">
          <strong className="stat-value">{value}</strong>
        </div>
        <span className="stat-sub">{sub}</span>
      </div>
    </div>
  );
}

// Übersicht im Bereich Kalkulation: Kennzahlen (Auftragsbestand, offene Angebote, in Bearbeitung, nicht erhalten)
// und Tabelle aller Vorkalkulationen/Angebote.
export default function KalkulationUebersicht({ reloadKey = 0, onChanged, onNewKalkulation, onNewNachtrag, onDelete }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [ownReloadKey, setOwnReloadKey] = useState(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  useEffect(() => {
    let alive = true;
    setError('');
    api('/kalkulation/uebersicht')
      .then((d) => {
        if (!alive) return;
        setData(d);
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
  }, [reloadKey, ownReloadKey]);

  const kalkulationen = useMemo(() => data?.kalkulationen || [], [data]);
  const summary = data?.summary;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return kalkulationen.filter((k) => {
      if (statusFilter && k.status !== statusFilter) return false;
      if (!q) return true;
      return [k.kalkulation_number, k.title, k.client_name, k.project_name, k.project_number, k.kind === 'nachtrag' ? 'Nachtrag' : 'Angebot'].some((v) =>
        String(v || '').toLowerCase().includes(q)
      );
    });
  }, [kalkulationen, search, statusFilter]);

  const filteredSum = useMemo(
    () => filtered.reduce((s, k) => s + (Number(k.net_total) || 0), 0),
    [filtered]
  );
  const filteredNachtraege = filtered.filter((k) => k.kind === 'nachtrag').length;
  const filteredAngebote = filtered.length - filteredNachtraege;

  function reload() {
    setOwnReloadKey((k) => k + 1);
  }

  function handleStatusChange() {
    reload();
    onChanged?.();
  }

  const hasFilter = Boolean(search.trim() || statusFilter);

  return (
    <>
      <div className="page-toolbar">
        <div className="search-box">
          <Search size={17} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Nummer, Titel, Kunde oder Projekt suchen …"
            aria-label="Angebote durchsuchen"
          />
        </div>
        <select
          className="toolbar-select"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Nach Status filtern"
        >
          <option value="">Alle Status</option>
          {KALK_STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <span className="toolbar-count">
          {filteredAngebote} {filteredAngebote === 1 ? 'Angebot' : 'Angebote'}
          {filteredNachtraege > 0
            ? ` · ${filteredNachtraege} ${filteredNachtraege === 1 ? 'Nachtrag' : 'Nachträge'}`
            : ''}
          {filtered.length > 0 ? ` · ${fmtEuro(filteredSum)} netto` : ''}
        </span>
        <div className="spacer" />
        <button type="button" className="btn btn-ghost" onClick={onNewNachtrag}>
          <FileText size={17} /> Neuer Nachtrag
        </button>
        <button type="button" className="btn btn-primary" onClick={onNewKalkulation}>
          <Plus size={17} /> Neue Kalkulation
        </button>
      </div>

      {loading ? (
        <Loading label="Übersicht wird geladen …" />
      ) : error ? (
        <div className="alert alert-error alert-row">
          <span>Übersicht konnte nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={reload}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      ) : (
        <>
          {summary && (
            <section className="stat-grid">
              <SummaryCard
                icon={TrendingUp}
                tone="green"
                label="Auftragsbestand (netto)"
                value={fmtEuro(summary.auftragsbestand)}
                sub={`${summary.auftraege_count} ${summary.auftraege_count === 1 ? 'Auftrag' : 'Aufträge'}${
                  summary.auftragsbestand_nachtraege > 0
                    ? ` · inkl. ${fmtEuro(summary.auftragsbestand_nachtraege)} beauftragte Nachträge`
                    : ''
                }`}
              />
              <SummaryCard
                icon={FileText}
                tone="amber"
                label="Eingereichte Angebote"
                value={fmtEuro(summary.angebotssumme_offen)}
                sub={`${summary.angebote_abgegeben_count} eingereicht beim Kunden`}
              />
              <SummaryCard
                icon={Calculator}
                tone="blue"
                label="Entwürfe"
                value={fmtEuro(summary.angebotssumme_bearbeitung)}
                sub={`${summary.counts.angebot_in_bearbeitung} ${
                  summary.counts.angebot_in_bearbeitung === 1 ? 'Entwurf' : 'Entwürfe'
                }`}
              />
              <SummaryCard
                icon={Euro}
                tone="red"
                label="Abgelehnt"
                value={String(summary.counts.auftrag_nicht_erhalten)}
                sub={`${fmtEuro(summary.sums.auftrag_nicht_erhalten)} Angebotssumme`}
              />
            </section>
          )}

          <div className="card">
            <div className="card-head card-head-wrap">
              <div>
                <h3>Angebotsübersicht &amp; Auftragsbestand</h3>
                <p>
                  Alle Angebote und Vorkalkulationen · Auftragsbestand inkl. beauftragter Nachträge der verknüpften Projekte
                </p>
              </div>
            </div>
            {filtered.length === 0 ? (
              <EmptyState
                icon={FileText}
                title={kalkulationen.length === 0 ? 'Noch keine Angebote vorhanden' : 'Keine Angebote gefunden'}
                text={
                  kalkulationen.length === 0
                    ? 'Lege eine neue Vorkalkulation an – sie erscheint dann hier in der Übersicht.'
                    : 'Passe Suche oder Statusfilter an, um andere Angebote zu sehen.'
                }
                action={
                  kalkulationen.length === 0 ? (
                    <button type="button" className="btn btn-primary" onClick={onNewKalkulation}>
                      <Plus size={17} /> Neue Kalkulation
                    </button>
                  ) : hasFilter ? (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => {
                        setSearch('');
                        setStatusFilter('');
                      }}
                    >
                      <FilterX size={16} /> Filter zurücksetzen
                    </button>
                  ) : null
                }
              />
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Nummer</th>
                      <th>Bezeichnung / Kunde</th>
                      <th>Status</th>
                      <th className="num">Angebotssumme (netto)</th>
                      <th>Angebot</th>
                      <th>Projekt / Auftrag</th>
                      <th className="num">Nachträge</th>
                      <th className="actions-col">Aktion</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((k) => (
                      <tr key={k.id}>
                        <td className="nowrap">
                          <Link to={`/kalkulation/${k.id}`} className="project-number">
                            {k.kalkulation_number}
                          </Link>
                          {k.kind === 'nachtrag' && (
                            <span className="badge badge-amber badge-inline">
                              <span className="badge-dot" />
                              Nachtrag
                            </span>
                          )}
                        </td>
                        <td>
                          <Link to={`/kalkulation/${k.id}`} className="cell-activity">
                            {k.title}
                          </Link>
                          {k.client_name && <span className="cell-sub cell-block">{k.client_name}</span>}
                        </td>
                        <td>
                          <KalkulationStatusSelect
                            kalkulationId={k.id}
                            value={k.status}
                            kind={k.kind || 'kalkulation'}
                            onChange={handleStatusChange}
                          />
                        </td>
                        <td className="num nowrap">
                          <strong>{fmtEuro(k.net_total)}</strong>
                          {k.open_count > 0 && (
                            <span className="cell-sub cell-block">{k.open_count} Positionen offen</span>
                          )}
                        </td>
                        <td className="nowrap">
                          {k.angebot_doc_number ? (
                            <>
                              {k.angebot_doc_number}
                              {k.angebot_doc_date && (
                                <span className="cell-sub cell-block">{fmtDate(k.angebot_doc_date)}</span>
                              )}
                            </>
                          ) : (
                            <span className="muted">–</span>
                          )}
                        </td>
                        <td>
                          {k.project_id ? (
                            <>
                              <Link to={`/projekte/${k.project_id}`} className="project-number">
                                {k.project_number || `Projekt ${k.project_id}`}
                              </Link>
                              <span className="cell-sub cell-block">
                                {k.auftrag_datum ? `Auftrag ${fmtDate(k.auftrag_datum)}` : k.project_name || ''}
                              </span>
                            </>
                          ) : (
                            <span className="muted">–</span>
                          )}
                        </td>
                        <td className="num nowrap">
                          {k.nachtrag_count > 0 ? (
                            <>
                              <strong>{fmtEuro(k.nachtrag_sum)}</strong>
                              <span className="cell-sub cell-block">{k.nachtrag_count} beauftragt</span>
                            </>
                          ) : (
                            <span className="muted">–</span>
                          )}
                        </td>
                        <td className="actions-col">
                          <div className="row-actions">
                            <Link to={`/kalkulation/${k.id}`} className="btn btn-sm btn-ghost">
                              Öffnen
                            </Link>
                            <button
                              type="button"
                              className="icon-btn icon-btn-danger"
                              title={k.kind === 'nachtrag' ? 'Nachtrag löschen' : 'Vorkalkulation löschen'}
                              onClick={() => onDelete?.(k)}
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
            )}
          </div>
        </>
      )}
    </>
  );
}
