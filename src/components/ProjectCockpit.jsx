import { AlertTriangle, Clock, Euro, Info, Package, Timer, TrendingUp, Users } from 'lucide-react';
import { fmtEuro, fmtNum } from '../lib/format.js';
import { Avatar, Loading } from './ui.jsx';

// Baustellen-Cockpit: Soll/Ist-Stunden je LV-Position, kalkulierte vs. erfasste Kosten, Deckungsbeitrag/Ergebnis.
// Wird nur auf der Projektseite für Admin/Bauleiter gerendert (API nur für Admin/Bauleiter).

const STATUS_META = {
  open: { label: 'offen', tone: 'gray' },
  active: { label: 'im Plan', tone: 'green' },
  over: { label: 'über Soll', tone: 'red' },
  extra: { label: 'ohne Ansatz', tone: 'amber' },
  none: { label: 'kein Ansatz', tone: 'gray' },
};

const CATEGORY_TONE = {
  lohn: 'blue',
  geraet: 'amber',
  material: 'green',
  sonstiges: 'gray',
  pflanze: 'teal',
  entsorgung: 'red',
  fremdunternehmer: 'purple',
};

function ResultPanel({ result, hours, actual, kalkulation }) {
  const hasMehr = result.lohn_mehrkosten > 0;
  const perHourLabel = result.is_deckungsbeitrag ? 'DB je Baustellenstunde' : 'Ergebnis je Baustellenstunde';
  return (
    <section className="bc-panel">
      <div className="bc-panel-head">
        <h4>
          <TrendingUp size={15} />
          {result.is_deckungsbeitrag ? 'Deckungsbeitrag & Ergebnis' : 'Ergebnis'}
        </h4>
        <span className="bc-panel-meta">
          {kalkulation.kalkulation_number} ·{' '}
          {result.method === 'zuschlag2' ? 'Zuschlagskalkulation 2' : 'Zuschlagskalkulation 1'}
        </span>
      </div>
      <div className="kalk-summary kalk-db-summary bc-summary">
        <div>
          <span>Umsatz (netto)</span>
          <span>{fmtEuro(result.revenue)}</span>
        </div>
        <div>
          <span>– Herstellkosten (EKT + BGK)</span>
          <span>{fmtEuro(result.herstellkosten)}</span>
        </div>
        <div className="is-net">
          <span>= {result.is_deckungsbeitrag ? 'Deckungsbeitrag (DB)' : 'Ergebnis vor Fixkosten'}</span>
          <strong>{fmtEuro(result.db)}</strong>
        </div>
        {result.is_deckungsbeitrag && (
          <>
            <div>
              <span>– Fixkosten (AGK) {fmtNum(result.fixkosten_pct, 2)} % vom Umsatz</span>
              <span>{fmtEuro(result.fixkosten)}</span>
            </div>
            <div className={result.ergebnis >= 0 ? 'kalk-db-pos' : 'kalk-db-neg'}>
              <span>= Gewinn/Verlust nach Fixkosten</span>
              <strong>{fmtEuro(result.ergebnis)}</strong>
            </div>
          </>
        )}
        <div className="kalk-db-hours">
          <span>Baustellenstunden (Lohn, Plan)</span>
          <strong>{fmtNum(result.baustellenstunden, 2)} Std.</strong>
        </div>
        {result.is_deckungsbeitrag && result.soll_db_std !== null && (
          <div>
            <span>– Soll-DB {fmtNum(result.soll_db_std, 2)} €/Std. × Stunden</span>
            <span>{fmtEuro(result.soll_db_ergebnis)}</span>
          </div>
        )}
        {result.is_deckungsbeitrag && result.ziel_db_std !== null && (
          <div>
            <span>– Ziel-DB {fmtNum(result.ziel_db_std, 2)} €/Std. × Stunden</span>
            <span>{fmtEuro(result.ziel_db_ergebnis)}</span>
          </div>
        )}
        {result.db_per_hour !== null && (
          <div>
            <span>{perHourLabel}</span>
            <span>{fmtEuro(result.db_per_hour)}/Std.</span>
          </div>
        )}
        {result.ziel_db_stunden !== null && (
          <div>
            <span>Stunden bis Ziel-DB (DB ÷ Ziel-DB/Std.)</span>
            <span>{fmtNum(result.ziel_db_stunden, 2)} Std.</span>
          </div>
        )}
        {result.soll_db_stunden !== null && (
          <div>
            <span>Stunden bis Soll-DB (DB ÷ Soll-DB/Std.)</span>
            <span>{fmtNum(result.soll_db_stunden, 2)} Std.</span>
          </div>
        )}
        <div className={result.prognose_db >= 0 ? 'kalk-db-pos bc-summary-prognose' : 'kalk-db-neg bc-summary-prognose'}>
          <span>
            = Prognose-DB
            {hasMehr
              ? ` (${fmtNum(hours.over, 2)} h über Soll → ${fmtEuro(result.lohn_mehrkosten)} Mehrstunden)`
              : ' (keine Mehrstunden)'}
          </span>
          <strong>{fmtEuro(result.prognose_db)}</strong>
        </div>
      </div>
      <p className="bc-panel-note">
        Planwerte aus der Vorkalkulation. Die Prognose mindert den Deckungsbeitrag um die mit dem Ø-Lohnsatz (
        {actual.lohn.rate !== null ? `${fmtEuro(actual.lohn.rate)}/h` : '–'}) bewerteten Stunden über dem Stundenansatz.
      </p>
    </section>
  );
}

function CostPanel({ costs, actual }) {
  const rows = costs.categories.filter((c) => c.plan_base > 0 || (c.actual_cost !== null && c.actual_cost > 0));
  return (
    <section className="bc-panel">
      <div className="bc-panel-head">
        <h4>
          <Package size={15} />
          Kosten nach Kostenart
        </h4>
        <span className="bc-panel-meta">Plan (EKT) vs. erfasste Ist-Kosten</span>
      </div>
      {rows.length === 0 ? (
        <p className="bc-empty">Keine kalkulierten Kostenarten in der Vorkalkulation.</p>
      ) : (
        <div className="table-wrap">
          <table className="table bc-cost-table">
            <thead>
              <tr>
                <th>Kostenart</th>
                <th className="num">Plan (EKT)</th>
                <th className="num">Ist erfasst</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.category}>
                  <td>
                    <span className={`badge badge-${CATEGORY_TONE[c.category] || 'gray'}`}>
                      <span className="badge-dot" />
                      {c.label}
                    </span>
                  </td>
                  <td className="num nowrap">{fmtEuro(c.plan_base)}</td>
                  <td className="num nowrap">
                    {c.actual_cost !== null ? <strong>{fmtEuro(c.actual_cost)}</strong> : <span className="muted">–</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="bc-panel-note">
        Ist erfasst: Lohn = {fmtNum(actual.lohn.hours, 2)} h ×{' '}
        {actual.lohn.rate !== null ? `${fmtEuro(actual.lohn.rate)}/h Ø-Lohnsatz` : 'Ø-Lohnsatz (keine Kalkulation)'}
        {actual.lohn.cost !== null ? ` = ${fmtEuro(actual.lohn.cost)}` : ''} · Material = {actual.material.priced_count} von{' '}
        {actual.material.count} Buchungen mit Preis · Gerät = {actual.geraet.priced_count} von {actual.geraet.count} Einsätzen
        mit Stundensatz
        {costs.planned_device_hours > 0 || costs.actual_device_hours > 0
          ? ` (${fmtNum(costs.actual_device_hours, 2)} von ${fmtNum(costs.planned_device_hours, 2)} Gerätestunden)`
          : ''}
        .
      </p>
    </section>
  );
}

export default function ProjectCockpit({ cockpit, loading, error, pdfError, onRetry }) {
  if (loading) return <Loading label="Baustellen-Cockpit wird geladen …" />;
  if (error) {
    return (
      <div className="alert alert-error alert-row">
        <span>{error}</span>
        {onRetry && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={onRetry}>
            Erneut versuchen
          </button>
        )}
      </div>
    );
  }
  if (!cockpit) return null;

  const { hours, positions, position_summary: ps, kalkulation, costs, result, actual, lv } = cockpit;
  const hasKalk = Boolean(result && costs);
  const percent = hours.percent === null || hours.percent === undefined ? null : hours.percent;
  const overHours = hours.over > 0;
  const relevant = positions.filter(
    (p) => (p.hours_planned !== null && p.hours_planned > 0) || p.hours_actual > 0
  );
  const hiddenPositions = positions.length - relevant.length;

  const profit = hasKalk ? (result.is_deckungsbeitrag ? result.ergebnis : result.db) : null;
  const profitLabel = hasKalk
    ? result.is_deckungsbeitrag
      ? 'Planwert nach Fixkosten'
      : 'Planwert vor Fixkosten'
    : 'keine Vorkalkulation verknüpft';

  const kpis = [
    {
      key: 'revenue',
      icon: <Euro size={17} />,
      tone: 'green',
      label: hasKalk ? 'Auftragssumme (netto)' : 'LV-Summe (netto)',
      value: fmtEuro(hasKalk ? result.revenue : lv.net_total),
      sub: `${lv.position_count} ${lv.position_count === 1 ? 'LV-Position' : 'LV-Positionen'}${
        kalkulation ? ` · ${kalkulation.kalkulation_number}` : ' · ohne Vorkalkulation'
      }`,
    },
    hasKalk
      ? {
          key: 'db',
          icon: <TrendingUp size={17} />,
          tone: result.db >= 0 ? 'green' : 'red',
          label: result.is_deckungsbeitrag ? 'Deckungsbeitrag (Plan)' : 'Ergebnis vor Fixkosten (Plan)',
          value: fmtEuro(result.db),
          sub: result.db_pct !== null ? `Quote ${fmtNum(result.db_pct, 1)} % vom Umsatz` : 'aus der Vorkalkulation',
          neg: result.db < 0,
        }
      : {
          key: 'plan-hours',
          icon: <Clock size={17} />,
          tone: 'blue',
          label: 'Stunden Soll',
          value: `${fmtNum(hours.planned, 2)} h`,
          sub: 'keine Vorkalkulation verknüpft',
        },
    {
      key: 'hours',
      icon: <Clock size={17} />,
      tone: overHours ? 'red' : 'blue',
      label: 'Stunden Ist / Soll',
      value: `${fmtNum(hours.actual_contract, 2)} h`,
      sub: `${percent !== null ? `${fmtNum(percent, 1)} % · ` : ''}Soll ${fmtNum(hours.planned, 2)} h`,
      neg: overHours,
    },
    {
      key: 'profit',
      icon: <TrendingUp size={17} />,
      tone: profit === null ? 'blue' : profit >= 0 ? 'green' : 'red',
      label: 'Gewinn/Verlust',
      value: profit === null ? '–' : fmtEuro(profit),
      sub: profitLabel,
      neg: profit !== null && profit < 0,
    },
  ];

  return (
    <div className="bc-body">
      {(ps.over > 0 || !hasKalk || pdfError) && (
        <div className="bc-alerts">
          {ps.over > 0 && (
            <div className="alert alert-warn">
              <AlertTriangle size={17} />
              <span>
                <strong>
                  {ps.over} {ps.over === 1 ? 'Position' : 'Positionen'} über dem Stundenansatz
                </strong>{' '}
                – zusammen {fmtNum(ps.over_hours, 2)} h über Soll. Details in der Tabelle „Stunden-Soll/Ist je LV-Position“.
              </span>
            </div>
          )}
          {!hasKalk && (
            <div className="alert alert-info">
              <Info size={17} />
              <span>
                Für dieses Projekt ist keine Vorkalkulation verknüpft. Stunden-Soll/Ist wird aus dem Leistungsverzeichnis
                und dem Bautagebuch berechnet; Kosten und Deckungsbeitrag benötigen eine verknüpfte Vorkalkulation
                (Projekt über „Als Auftrag übernehmen“ anlegen).
              </span>
            </div>
          )}
          {pdfError && (
            <div className="alert alert-error">
              <AlertTriangle size={17} />
              <span>{pdfError}</span>
            </div>
          )}
        </div>
      )}

      <div className="bc-kpis">
        {kpis.map((k) => (
          <div className="bc-kpi" key={k.key}>
            <span className={`bc-kpi-icon tone-${k.tone}`}>{k.icon}</span>
            <span className="bc-kpi-body">
              <span className="bc-kpi-label">{k.label}</span>
              <strong className={`bc-kpi-value ${k.neg ? 'bc-neg' : ''}`}>{k.value}</strong>
              <span className="bc-kpi-sub">{k.sub}</span>
            </span>
          </div>
        ))}
      </div>

      <section className="bc-panel">
        <div className="bc-panel-head">
          <h4>
            <Clock size={15} />
            Stunden (Bautagebuch)
          </h4>
          <span className="bc-panel-meta">
            Soll {fmtNum(hours.planned, 2)} h · Ist {fmtNum(hours.actual_contract, 2)} h
          </span>
        </div>
        <div className="bc-progress-top">
          <span>
            <strong>{fmtNum(hours.actual_contract, 2)} h</strong> von {fmtNum(hours.planned, 2)} h vertraglich erfasst
          </span>
          <strong className={overHours ? 'bc-neg' : ''}>{percent !== null ? `${fmtNum(percent, 1)} %` : '–'}</strong>
        </div>
        <div className="progress-bar">
          <div
            className={`progress-fill ${overHours ? 'is-over' : ''}`}
            style={{ width: `${Math.min(100, Math.max(0, percent ?? 0))}%` }}
          />
        </div>
        <div className="bc-hours-meta">
          <span>
            Offen: <strong>{fmtNum(hours.remaining, 2)} h</strong>
          </span>
          {overHours && (
            <span className="bc-neg">
              Über Soll: <strong>+{fmtNum(hours.over, 2)} h</strong>
            </span>
          )}
          {hours.unassigned_contract > 0 && (
            <span>
              Vertragsarbeiten ohne LV-Position: <strong>{fmtNum(hours.unassigned_contract, 2)} h</strong>
            </span>
          )}
          {hours.actual_noncontract > 0 && (
            <span>
              Nicht vertraglich: <strong>{fmtNum(hours.actual_noncontract, 2)} h</strong>
            </span>
          )}
          {hours.actual_total > 0 && (
            <span>
              Gesamt erfasst (inkl. nicht vertraglich): <strong>{fmtNum(hours.actual_total, 2)} h</strong>
            </span>
          )}
        </div>
      </section>

      {hasKalk && (
        <div className="bc-columns">
          <ResultPanel result={result} hours={hours} actual={actual} kalkulation={kalkulation} />
          <CostPanel costs={costs} actual={actual} />
        </div>
      )}

      <section className="bc-panel">
        <div className="bc-panel-head">
          <h4>
            <Timer size={15} />
            Stunden-Soll/Ist je LV-Position
          </h4>
          <div className="bc-panel-legend">
            <span className="bc-legend">
              <i className="bc-dot is-open" /> offen
            </span>
            <span className="bc-legend">
              <i className="bc-dot is-active" /> im Plan
            </span>
            <span className="bc-legend">
              <i className="bc-dot is-over" /> über Soll
            </span>
          </div>
        </div>
        {relevant.length === 0 ? (
          <p className="bc-empty">
            {positions.length === 0
              ? 'Für dieses Projekt ist noch kein Leistungsverzeichnis angelegt.'
              : 'Keine LV-Position mit Stundenansatz oder erfassten Stunden. Die Soll-Stunden kommen aus der Vorkalkulation (Projekt über „Als Auftrag übernehmen“ anlegen).'}
          </p>
        ) : (
          <div className="table-wrap">
            <table className="table bc-pos-table">
              <thead>
                <tr>
                  <th>Pos.</th>
                  <th>Kurztext</th>
                  <th className="num">Soll</th>
                  <th className="num">Ist</th>
                  <th className="num">Rest</th>
                  <th className="num">Auslastung</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {relevant.map((p) => {
                  const meta = STATUS_META[p.status] || STATUS_META.none;
                  return (
                    <tr key={p.id} className={p.status === 'over' ? 'bc-row-over' : ''}>
                      <td className="nowrap lv-pos">{p.position_no || '–'}</td>
                      <td>
                        <span className="bc-pos-text">{p.short_text || p.description || '–'}</span>
                        {p.short_text && p.description && (
                          <span className="cell-sub cell-block" title={p.description}>
                            {p.description}
                          </span>
                        )}
                      </td>
                      <td className="num nowrap">
                        {p.hours_planned !== null ? `${fmtNum(p.hours_planned, 2)} h` : <span className="muted">–</span>}
                      </td>
                      <td className="num nowrap">
                        <strong>{fmtNum(p.hours_actual, 2)} h</strong>
                      </td>
                      <td className="num nowrap">
                        {p.hours_planned === null ? (
                          <span className="muted">–</span>
                        ) : p.hours_over > 0 ? (
                          <span className="bc-neg">+{fmtNum(p.hours_over, 2)} h</span>
                        ) : (
                          `${fmtNum(p.hours_remaining, 2)} h`
                        )}
                      </td>
                      <td className="num nowrap">{p.percent !== null ? `${fmtNum(p.percent, 0)} %` : '–'}</td>
                      <td>
                        <span className={`badge badge-${meta.tone}`}>
                          <span className="badge-dot" />
                          {meta.label}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="bc-panel-note">
          Soll = Stundenansatz aus der Vorkalkulation (übernommen ins LV), Ist = im Bautagebuch auf die Position gebuchte
          Stunden.
          {hours.unassigned_contract > 0
            ? ` Vertragsarbeiten ohne LV-Position (${fmtNum(hours.unassigned_contract, 2)} h) sind nicht je Position enthalten.`
            : ''}
          {hiddenPositions > 0
            ? ` ${hiddenPositions} ${hiddenPositions === 1 ? 'weitere Position' : 'weitere Positionen'} ohne Stundenansatz ausgeblendet.`
            : ''}
        </p>
      </section>

      <section className="bc-panel">
        <div className="bc-panel-head">
          <h4>
            <Users size={15} />
            Mitarbeiterstunden (Zeiterfassung)
          </h4>
          <span className="bc-panel-meta">
            {actual.employees.length} {actual.employees.length === 1 ? 'Mitarbeiter' : 'Mitarbeiter'} ·{' '}
            {fmtNum(actual.employees_total, 2)} h
          </span>
        </div>
        {actual.employees.length === 0 ? (
          <p className="bc-empty">Noch keine erfassten Arbeitszeiten auf diesem Projekt.</p>
        ) : (
          <div className="bc-emps">
            {actual.employees.map((e) => (
              <div className="bc-emp" key={e.id}>
                <Avatar name={e.name} color={e.color || '#2f855a'} size={28} />
                <span className="bc-emp-name">{e.name}</span>
                <span className="bc-emp-meta">
                  {e.entry_count} {e.entry_count === 1 ? 'Eintrag' : 'Einträge'}
                </span>
                <strong className="bc-emp-hours">{fmtNum(e.hours, 2)} h</strong>
              </div>
            ))}
          </div>
        )}
        <p className="bc-panel-note">
          Summe der nicht abgelehnten Zeiteinträge je Mitarbeiter (genehmigte und offene Einträge). Stunden aus dem
          Bautagebuch (inkl. Zuordnung zu LV-Positionen) stehen oben im Stundenfortschritt.
        </p>
      </section>
    </div>
  );
}
