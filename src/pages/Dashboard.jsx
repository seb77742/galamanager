import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FolderKanban,
  Users,
  Clock,
  CheckCircle2,
  CalendarDays,
  Leaf,
  ArrowRight,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { api } from '../lib/api.js';
import {
  fmtNum,
  fmtDateShort,
  greet,
  projectProgress,
  todayISO,
} from '../lib/format.js';
import { Avatar, Loading, StatusBadge } from '../components/ui.jsx';

function StatCard({ icon: Icon, tone, label, value, unit, sub, to }) {
  const inner = (
    <>
      <div className={`stat-icon tone-${tone}`}>
        <Icon size={21} />
      </div>
      <div className="stat-info">
        <span className="stat-label">{label}</span>
        <div className="stat-value-row">
          <strong className="stat-value">{value}</strong>
          {unit && <span className="stat-unit">{unit}</span>}
        </div>
        <span className="stat-sub">{sub}</span>
      </div>
    </>
  );
  return to ? (
    <Link to={to} className="stat-card stat-card-link">
      {inner}
    </Link>
  ) : (
    <div className="stat-card">{inner}</div>
  );
}

export default function Dashboard() {
  const { user, canPlan } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let alive = true;
    api('/dashboard')
      .then((d) => {
        if (!alive) return;
        setData(d);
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
  }, [reloadKey]);

  function retry() {
    setLoading(true);
    setReloadKey((k) => k + 1);
  }

  if (loading) return <Loading />;
  if (error && !data) {
    return (
      <div className="alert alert-error alert-row">
        <span>Dashboard konnte nicht geladen werden: {error}</span>
        <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
          <RefreshCw size={15} /> Erneut versuchen
        </button>
      </div>
    );
  }
  if (!data) return null;

  const isApprover = user.role !== 'mitarbeiter';
  const { stats, week } = data;
  const maxHours = Math.max(...week.map((d) => d.hours), 1);
  const firstName = user.name.split(' ')[0];
  const todayPlan = data.today_planning || [];
  const myPlanning = data.my_planning || [];
  const today = todayISO();

  return (
    <div className="page">
      <section className="hero">
        <div className="hero-art" aria-hidden="true">
          <Leaf size={190} strokeWidth={1} />
        </div>
        <div className="hero-text">
          <span className="hero-eyebrow">
            {greet()}, {firstName}
          </span>
          <h2>{isApprover ? 'So läuft dein Betrieb diese Woche.' : 'Deine Woche auf einen Blick.'}</h2>
          <p>
            {isApprover
              ? 'Baustellen, Zeiten und Einsätze – der aktuelle Stand deines Betriebs.'
              : 'Deine erfassten Stunden und geplanten Einsätze für diese Woche.'}
          </p>
        </div>
        <div className="hero-actions">
          <Link to="/zeiterfassung" className="btn btn-light">
            <Clock size={17} /> Zeit erfassen
          </Link>
          <Link to="/planung" className="btn btn-ghost-light">
            <CalendarDays size={17} /> Einsatzplanung
          </Link>
        </div>
      </section>

      <section className="stat-grid">
        {isApprover ? (
          <>
            <StatCard
              icon={FolderKanban}
              tone="green"
              label="Aktive Baustellen"
              value={stats.active_projects}
              sub={`von ${stats.total_projects} Projekten insgesamt`}
              to="/projekte"
            />
            <StatCard
              icon={Users}
              tone="cyan"
              label="Mitarbeiter"
              value={stats.active_employees}
              sub={`${stats.total_employees} im Team`}
              to="/mitarbeiter"
            />
            <StatCard
              icon={Clock}
              tone="amber"
              label="Stunden diese Woche"
              value={fmtNum(stats.week_hours, 1)}
              unit="Std."
              sub={`Diesen Monat: ${fmtNum(stats.month_hours, 1)} Std.`}
            />
            <StatCard
              icon={CheckCircle2}
              tone="violet"
              label="Offene Freigaben"
              value={stats.pending_count}
              sub={`${fmtNum(stats.pending_hours, 1)} Std. warten auf Prüfung`}
              to="/zeiterfassung?status=eingereicht"
            />
          </>
        ) : (
          <>
            <StatCard
              icon={Clock}
              tone="green"
              label="Stunden diese Woche"
              value={fmtNum(stats.week_hours, 1)}
              unit="Std."
              sub="ohne abgelehnte Einträge"
            />
            <StatCard
              icon={CalendarDays}
              tone="cyan"
              label="Stunden diesen Monat"
              value={fmtNum(stats.month_hours, 1)}
              unit="Std."
              sub="bisher erfasst"
            />
            <StatCard
              icon={CheckCircle2}
              tone="amber"
              label="Offene Einträge"
              value={stats.pending_count}
              sub="warten auf Freigabe"
              to="/zeiterfassung?status=eingereicht"
            />
            <StatCard
              icon={FolderKanban}
              tone="violet"
              label="Geplante Einsätze"
              value={stats.planned_days}
              unit={stats.planned_days === 1 ? 'Tag' : 'Tage'}
              sub="in dieser Woche"
              to="/planung"
            />
          </>
        )}
      </section>

      <section className="dash-grid">
        <div className="card">
          <div className="card-head">
            <div>
              <h3>Wochenstunden</h3>
              <p>{isApprover ? 'Alle Mitarbeiter, Mo–So' : 'Deine erfassten Stunden, Mo–So'}</p>
            </div>
            <span className="pill pill-green">
              <Clock size={14} /> {fmtNum(stats.week_hours, 1)} Std.
            </span>
          </div>
          <div className="chart" role="img" aria-label="Wochenstunden nach Wochentag">
            {week.map((d) => {
              const pct = d.hours > 0 ? Math.max(6, Math.round((d.hours / maxHours) * 100)) : 0;
              return (
                <div key={d.date} className={`chart-col ${d.is_today ? 'is-today' : ''}`}>
                  <div className="chart-track">
                    <span className="chart-value">{d.hours > 0 ? fmtNum(d.hours, 1) : ''}</span>
                    <div
                      className={`chart-bar ${d.hours === 0 ? 'is-empty' : ''}`}
                      style={{ height: d.hours === 0 ? '3px' : `${pct}%` }}
                      title={`${d.label}: ${fmtNum(d.hours, 1)} Std.`}
                    />
                  </div>
                  <span className="chart-label">{d.label}</span>
                  <span className="chart-date">{d.date.slice(8, 10)}.</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card">
          {isApprover ? (
            <>
              <div className="card-head">
                <div>
                  <h3>Baustellenfortschritt</h3>
                  <p>Erfasste zu geplanten Stunden</p>
                </div>
                <Link to="/projekte" className="link-more">
                  Alle <ArrowRight size={15} />
                </Link>
              </div>
              {data.projects.length === 0 ? (
                <div className="mini-empty">Noch keine Projekte angelegt.</div>
              ) : (
                <div className="progress-list">
                  {data.projects.map((p) => {
                    const pct = projectProgress(p);
                    const over = pct !== null && pct > 100;
                    return (
                      <div key={p.id} className="progress-item">
                        <div className="progress-top">
                          <span className="progress-name">
                            <i style={{ background: p.color }} />
                            {p.name}
                          </span>
                          <span className={`progress-pct ${over ? 'is-over' : ''}`}>
                            {pct === null ? '–' : `${pct} %`}
                          </span>
                        </div>
                        <div className="progress-bar">
                          <div
                            className={`progress-fill ${over ? 'is-over' : ''}`}
                            style={{ width: `${Math.min(100, pct ?? 0)}%`, background: over ? undefined : p.color }}
                          />
                        </div>
                        <div className="progress-sub">
                          <span>
                            {fmtNum(p.logged_hours, 1)} / {fmtNum(p.planned_hours, 0)} Std.
                          </span>
                          <StatusBadge status={p.status} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="card-head">
                <div>
                  <h3>Meine Einsätze</h3>
                  <p>Deine Planung diese Woche</p>
                </div>
                <Link to="/planung" className="link-more">
                  Plan <ArrowRight size={15} />
                </Link>
              </div>
              {myPlanning.length === 0 ? (
                <div className="mini-empty">Für diese Woche sind noch keine Einsätze geplant.</div>
              ) : (
                <div className="plan-list">
                  {myPlanning.map((p) => (
                    <div key={p.id} className={`plan-row ${p.date === today ? 'is-today' : ''}`}>
                      <div className="plan-date">
                        <strong>{fmtDateShort(p.date).split(',')[1]?.trim() || fmtDateShort(p.date)}</strong>
                        <span>{fmtDateShort(p.date).split(',')[0]}</span>
                      </div>
                      <div className="plan-info">
                        <strong>{p.project_name}</strong>
                        <span>
                          {p.start_time ? `${p.start_time} – ${p.end_time} Uhr` : 'Ganztägig'}
                          {p.note ? ` · ${p.note}` : ''}
                        </span>
                      </div>
                      <i style={{ background: p.project_color }} className="color-dot-static" />
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <section className="dash-grid">
        <div className="card">
          <div className="card-head">
            <div>
              <h3>Letzte Zeiteinträge</h3>
              <p>Die zuletzt erfassten Arbeitszeiten</p>
            </div>
            <Link to="/zeiterfassung" className="link-more">
              Alle <ArrowRight size={15} />
            </Link>
          </div>
          {data.recent.length === 0 ? (
            <div className="mini-empty">Noch keine Zeiteinträge vorhanden.</div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Datum</th>
                    {isApprover && <th>Mitarbeiter</th>}
                    <th>Projekt</th>
                    <th className="num">Stunden</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((e) => (
                    <tr key={e.id}>
                      <td className="nowrap">{fmtDateShort(e.date)}</td>
                      {isApprover && (
                        <td>
                          <span className="cell-user">
                            <Avatar name={e.user_name} color={e.user_color} size={26} />
                            {e.user_name}
                          </span>
                        </td>
                      )}
                      <td>
                        <span className="cell-project">
                          <i style={{ background: e.project_color }} />
                          {e.project_name}
                        </span>
                      </td>
                      <td className="num nowrap">{fmtNum(e.hours, 2)} h</td>
                      <td>
                        <StatusBadge status={e.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <div>
              <h3>Heute im Einsatz</h3>
              <p>{fmtDateShort(today)}</p>
            </div>
            <span className="pill pill-gray">{todayPlan.length}</span>
          </div>
          {todayPlan.length === 0 ? (
            <div className="mini-empty">
              <TriangleAlert size={16} /> Für heute sind keine Einsätze geplant.
            </div>
          ) : (
            <div className="today-list">
              {todayPlan.map((p) => (
                <div key={p.id} className="today-row">
                  <Avatar name={p.user_name} color={p.user_color} size={34} />
                  <div className="today-info">
                    <strong>{p.user_name}</strong>
                    <span>
                      <i style={{ background: p.project_color }} />
                      {p.project_name}
                    </span>
                  </div>
                  <span className="today-time">{p.start_time ? `${p.start_time}–${p.end_time}` : 'offen'}</span>
                </div>
              ))}
            </div>
          )}
          {!canPlan && todayPlan.length > 0 && (
            <p className="card-note">Änderungen an der Planung nimmt deine Bauleitung vor.</p>
          )}
        </div>
      </section>
    </div>
  );
}
