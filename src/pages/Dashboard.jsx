import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  Calculator,
  CalendarDays,
  CheckCircle2,
  Clock,
  FolderKanban,
  HardHat,
  Leaf,
  RefreshCw,
  TriangleAlert,
  Users,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { api } from '../lib/api.js';
import { fmtDate, fmtNum, fmtDateShort, greet, projectProgress, todayISO } from '../lib/format.js';
import { KALK_STATUS_OPTIONS } from '../lib/kalkulation.js';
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

function WeeklyChartCard({ week, total, title, subtitle }) {
  const maxHours = Math.max(...week.map((d) => d.hours), 1);
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
        <span className="pill pill-green">
          <Clock size={14} /> {fmtNum(total, 1)} Std.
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
  );
}

function ProjectsCard({ projects }) {
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h3>Baustellenfortschritt</h3>
          <p>Erfasste zu geplanten Stunden</p>
        </div>
        <Link to="/projekte" className="link-more">
          Alle <ArrowRight size={15} />
        </Link>
      </div>
      {projects.length === 0 ? (
        <div className="mini-empty">Noch keine Projekte angelegt.</div>
      ) : (
        <div className="progress-list">
          {projects.map((p) => {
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
    </div>
  );
}

function RecentEntriesCard({
  entries,
  showEmployee = false,
  title = 'Letzte Zeiteinträge',
  subtitle = 'Die zuletzt erfassten Arbeitszeiten',
  to = '/zeiterfassung',
}) {
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
        <Link to={to} className="link-more">
          Alle <ArrowRight size={15} />
        </Link>
      </div>
      {entries.length === 0 ? (
        <div className="mini-empty">Noch keine Zeiteinträge vorhanden.</div>
      ) : (
        <div className="table-wrap">
          <table className="table dash-recent-table">
            <thead>
              <tr>
                <th>Datum</th>
                {showEmployee && <th>Mitarbeiter</th>}
                <th>Projekt</th>
                <th className="num">Stunden</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td className="nowrap dash-recent-date">{fmtDateShort(e.date)}</td>
                  {showEmployee && (
                    <td className="dash-recent-employee">
                      <span className="cell-user">
                        <Avatar name={e.user_name} color={e.user_color} size={26} />
                        {e.user_name}
                      </span>
                    </td>
                  )}
                  <td className="dash-recent-project">
                    <span className="cell-project">
                      <i style={{ background: e.project_color }} />
                      {e.project_name}
                    </span>
                  </td>
                  <td className="num nowrap dash-recent-hours">{fmtNum(e.hours, 2)} h</td>
                  <td className="dash-recent-status">
                    <StatusBadge status={e.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function PendingApprovalsCard({ entries = [], pendingCount = 0, pendingHours = 0 }) {
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h3>Offene Freigaben</h3>
          <p>
            {pendingCount} {pendingCount === 1 ? 'Eintrag' : 'Einträge'} · {fmtNum(pendingHours, 1)} Std. warten auf
            Prüfung
          </p>
        </div>
        <Link to="/zeiterfassung?status=eingereicht" className="link-more">
          Prüfen <ArrowRight size={15} />
        </Link>
      </div>
      {entries.length === 0 ? (
        <div className="mini-empty">
          <CheckCircle2 size={16} /> Keine offenen Freigaben – alles erledigt.
        </div>
      ) : (
        <div className="dash-pending-list">
          {entries.map((e) => (
            <div key={e.id} className="dash-pending-row">
              <Avatar name={e.user_name} color={e.user_color} size={32} />
              <div className="dash-pending-info">
                <strong>{e.user_name}</strong>
                <span>
                  <i style={{ background: e.project_color }} />
                  {e.project_name}
                </span>
              </div>
              <div className="dash-pending-meta">
                <strong>{fmtNum(e.hours, 2)} h</strong>
                <span>{fmtDateShort(e.date)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function TodayTeamCard({ items = [], today, canPlan }) {
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h3>Heute im Einsatz</h3>
          <p>{fmtDateShort(today)}</p>
        </div>
        <span className="pill pill-gray">{items.length}</span>
      </div>
      {items.length === 0 ? (
        <div className="mini-empty">
          <TriangleAlert size={16} /> Für heute sind keine Einsätze geplant.
        </div>
      ) : (
        <div className="today-list">
          {items.map((p) => (
            <div key={p.id} className="today-row">
              <Avatar name={p.user_name} color={p.user_color} size={34} />
              <div className="today-info">
                <strong>{p.user_name}</strong>
                <span>
                  <i style={{ background: p.project_color }} />
                  {p.project_name}
                  {p.note ? ` · ${p.note}` : ''}
                </span>
              </div>
              <span className="today-time">{p.start_time ? `${p.start_time}–${p.end_time}` : 'offen'}</span>
            </div>
          ))}
        </div>
      )}
      {!canPlan && items.length > 0 && (
        <p className="card-note">Änderungen an der Planung nimmt deine Bauleitung vor.</p>
      )}
    </div>
  );
}

function planTime(p) {
  return p.start_time ? `${p.start_time}${p.end_time ? ` – ${p.end_time}` : ''} Uhr` : 'Ganztägig';
}

function MyPlanningCard({ items = [], today, title, subtitle }) {
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
        <Link to="/planung" className="link-more">
          Plan <ArrowRight size={15} />
        </Link>
      </div>
      {items.length === 0 ? (
        <div className="mini-empty">Für diese Woche sind noch keine Einsätze geplant.</div>
      ) : (
        <div className="plan-list">
          {items.map((p) => (
            <div key={p.id} className={`plan-row ${p.date === today ? 'is-today' : ''}`}>
              <div className="plan-date">
                <strong>{fmtDateShort(p.date).split(',')[1]?.trim() || fmtDateShort(p.date)}</strong>
                <span>{fmtDateShort(p.date).split(',')[0]}</span>
              </div>
              <div className="plan-info">
                <strong>{p.project_name}</strong>
                <span>
                  {planTime(p)}
                  {p.note ? ` · ${p.note}` : ''}
                </span>
              </div>
              <i style={{ background: p.project_color }} className="color-dot-static" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AngebotePipelineCard({ pipeline = {} }) {
  const total = KALK_STATUS_OPTIONS.reduce((s, o) => s + (Number(pipeline[o.value]) || 0), 0);
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h3>Angebote &amp; Aufträge</h3>
          <p>Status aller Vorkalkulationen im Überblick</p>
        </div>
        <Link to="/angebote" className="link-more">
          Übersicht <ArrowRight size={15} />
        </Link>
      </div>
      <div className="dash-pipeline-grid">
        {KALK_STATUS_OPTIONS.map((o) => (
          <Link key={o.value} to={`/angebote?status=${o.value}`} className={`dash-pipeline-item dash-tone-${o.tone}`}>
            <span className={`badge badge-${o.tone}`}>
              <span className="badge-dot" />
              {o.label}
            </span>
            <strong>{pipeline[o.value] ?? 0}</strong>
          </Link>
        ))}
      </div>
      <div className="dash-pipeline-foot">
        <span>
          {total} {total === 1 ? 'Vorkalkulation' : 'Vorkalkulationen'} insgesamt
        </span>
        <Link to="/angebote" className="inline-link">
          Zu Angeboten &amp; Aufträgen <ArrowRight size={14} />
        </Link>
      </div>
    </div>
  );
}

function DeviceDueCard({ items = [] }) {
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <h3>Geräte: Prüfung &amp; Wartung</h3>
          <p>
            {items.length === 0
              ? 'Alle Prüf- und Wartungsfristen sind aktuell'
              : `${items.length} fällige oder bald fällige ${items.length === 1 ? 'Frist' : 'Fristen'}`}
          </p>
        </div>
        <Link to="/geraete" className="link-more">
          Geräte <ArrowRight size={15} />
        </Link>
      </div>
      {items.length === 0 ? (
        <div className="mini-empty">
          <CheckCircle2 size={16} /> Keine Prüfungen oder Wartungen fällig.
        </div>
      ) : (
        <div className="dash-pending-list">
          {items.map((it, idx) => (
            <div key={`${it.device_id}-${it.due_kind}-${idx}`} className="dash-pending-row">
              <div className="dash-pending-info">
                <strong>{it.device_name}</strong>
                <span>
                  {it.due_kind === 'pruefung' ? 'Prüfung (TÜV/UVV)' : 'Wartung'} · fällig am {fmtDate(it.due_date)}
                </span>
              </div>
              <div className="dash-pending-meta">
                <span className={`badge badge-${it.overdue ? 'red' : 'amber'}`}>
                  <span className="badge-dot" />
                  {it.overdue
                    ? `${Math.abs(it.days_left)} ${Math.abs(it.days_left) === 1 ? 'Tag' : 'Tage'} überfällig`
                    : it.days_left === 0
                      ? 'heute fällig'
                      : `in ${it.days_left} ${it.days_left === 1 ? 'Tag' : 'Tagen'}`}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const HERO_CONFIG = {
  admin: {
    label: 'Administrator',
    heading: 'Unternehmensübersicht',
    text: 'Projekte, Team, Zeiten und Angebote – der aktuelle Stand deines Betriebs auf einen Blick.',
  },
  bauleiter: {
    label: 'Bauleiter',
    heading: 'Baustellen & Einsätze im Griff.',
    text: 'Tagesplanung, offene Freigaben und der Fortschritt deiner Baustellen.',
  },
  mitarbeiter: {
    label: 'Mitarbeiter',
    heading: 'Deine Woche auf einen Blick.',
    text: 'Deine erfassten Stunden, geplanten Einsätze und letzten Zeiteinträge.',
  },
};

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

  const role = user.role; // admin | bauleiter | mitarbeiter
  const stats = data.stats || {};
  const week = data.week || [];
  const projects = data.projects || [];
  const recent = data.recent || [];
  const todayPlan = data.today_planning || [];
  const pendingEntries = data.pending_entries || [];
  const myPlanning = data.my_planning || [];
  const deviceDue = data.device_due || [];
  const firstName = user.name.split(' ')[0];
  const today = todayISO();
  const hero = HERO_CONFIG[role] || HERO_CONFIG.mitarbeiter;

  const heroArt =
    role === 'admin' ? <Building2 size={190} strokeWidth={1} /> : role === 'bauleiter' ? <HardHat size={190} strokeWidth={1} /> : <Leaf size={190} strokeWidth={1} />;

  return (
    <div className={`page dash-page dash-role-${role}`}>
      <section className={`hero hero-role-${role}`}>
        <div className="hero-art" aria-hidden="true">
          {heroArt}
        </div>
        <div className="hero-text">
          <span className="hero-eyebrow">
            {hero.label} · {greet()}, {firstName}
          </span>
          <h2>{hero.heading}</h2>
          <p>{hero.text}</p>
        </div>
        <div className="hero-actions">
          {role === 'admin' && (
            <>
              <Link to="/projekte" className="btn btn-light">
                <FolderKanban size={17} /> Projekte
              </Link>
              <Link to="/kalkulation" className="btn btn-ghost-light">
                <Calculator size={17} /> Kalkulation
              </Link>
              <Link to="/zeiterfassung" className="btn btn-ghost-light">
                <Clock size={17} /> Zeiterfassung
              </Link>
            </>
          )}
          {role === 'bauleiter' && (
            <>
              <Link to="/zeiterfassung" className="btn btn-light">
                <Clock size={17} /> Zeit erfassen
              </Link>
              <Link to="/planung" className="btn btn-ghost-light">
                <CalendarDays size={17} /> Einsatzplanung
              </Link>
              <Link to="/projekte" className="btn btn-ghost-light">
                <FolderKanban size={17} /> Projekte
              </Link>
            </>
          )}
          {role === 'mitarbeiter' && (
            <>
              <Link to="/zeiterfassung" className="btn btn-light">
                <Clock size={17} /> Zeit erfassen
              </Link>
              <Link to="/planung" className="btn btn-ghost-light">
                <CalendarDays size={17} /> Einsatzplanung
              </Link>
            </>
          )}
        </div>
      </section>

      {role === 'admin' && (
        <>
          <section className="stat-grid">
            <StatCard
              icon={FolderKanban}
              tone="green"
              label="Aktive Baustellen"
              value={stats.active_projects}
              sub={`von ${stats.total_projects} Projekten insgesamt`}
              to="/projekte"
            />
            <StatCard
              icon={CheckCircle2}
              tone="violet"
              label="Offene Freigaben"
              value={stats.pending_count}
              sub={`${fmtNum(stats.pending_hours, 1)} Std. warten auf Prüfung`}
              to="/zeiterfassung?status=eingereicht"
            />
            <StatCard
              icon={Users}
              tone="cyan"
              label="Team"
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
          </section>

          <section className="dash-grid dash-even">
            <AngebotePipelineCard pipeline={data.pipeline || {}} />
            <PendingApprovalsCard
              entries={pendingEntries}
              pendingCount={stats.pending_count}
              pendingHours={stats.pending_hours}
            />
          </section>

          <section className="dash-grid dash-single">
            <DeviceDueCard items={deviceDue} />
          </section>

          <section className="dash-grid">
            <WeeklyChartCard week={week} total={stats.week_hours} title="Wochenstunden" subtitle="Alle Mitarbeiter, Mo–So" />
            <TodayTeamCard items={todayPlan} today={today} canPlan={canPlan} />
          </section>

          <section className="dash-grid dash-even">
            <ProjectsCard projects={projects} />
            <RecentEntriesCard entries={recent} showEmployee />
          </section>
        </>
      )}

      {role === 'bauleiter' && (
        <>
          <section className="stat-grid">
            <StatCard
              icon={HardHat}
              tone="green"
              label="Heute im Einsatz"
              value={stats.today_planned_employees ?? 0}
              unit={(stats.today_planned_employees ?? 0) === 1 ? 'Mitarbeiter' : 'Mitarbeiter'}
              sub={`${stats.today_plan_count ?? 0} ${(stats.today_plan_count ?? 0) === 1 ? 'Einsatz' : 'Einsätze'} geplant`}
              to="/planung"
            />
            <StatCard
              icon={CheckCircle2}
              tone="violet"
              label="Offene Freigaben"
              value={stats.pending_count}
              sub={`${fmtNum(stats.pending_hours, 1)} Std. warten auf Prüfung`}
              to="/zeiterfassung?status=eingereicht"
            />
            <StatCard
              icon={FolderKanban}
              tone="cyan"
              label="Aktive Baustellen"
              value={stats.active_projects}
              sub={`von ${stats.total_projects} Projekten insgesamt`}
              to="/projekte"
            />
            <StatCard
              icon={Clock}
              tone="amber"
              label="Stunden diese Woche"
              value={fmtNum(stats.week_hours, 1)}
              unit="Std."
              sub={`Diesen Monat: ${fmtNum(stats.month_hours, 1)} Std.`}
            />
          </section>

          <section className="dash-grid dash-even">
            <PendingApprovalsCard
              entries={pendingEntries}
              pendingCount={stats.pending_count}
              pendingHours={stats.pending_hours}
            />
            <TodayTeamCard items={todayPlan} today={today} canPlan={canPlan} />
          </section>

          <section className="dash-grid dash-single">
            <DeviceDueCard items={deviceDue} />
          </section>

          <section className="dash-grid dash-single">
            <MyPlanningCard items={myPlanning} today={today} title="Meine Einsätze" subtitle="Deine Planung diese Woche" />
          </section>

          <section className="dash-grid dash-even">
            <ProjectsCard projects={projects} />
            <RecentEntriesCard entries={recent} showEmployee />
          </section>
        </>
      )}

      {role === 'mitarbeiter' && (
        <>
          <section className="stat-grid">
            <StatCard
              icon={Clock}
              tone="green"
              label="Stunden diese Woche"
              value={fmtNum(stats.week_hours, 1)}
              unit="Std."
              sub={`Soll: ${fmtNum(user.weekly_hours, 0)} Std.`}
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
          </section>

          <section className="dash-grid dash-single">
            <WeeklyChartCard week={week} total={stats.week_hours} title="Meine Wochenstunden" subtitle="Deine erfassten Stunden, Mo–So" />
          </section>

          <section className="dash-grid dash-even">
            <MyPlanningCard items={myPlanning} today={today} title="Meine Einsätze" subtitle="Deine Planung diese Woche" />
            <RecentEntriesCard
              entries={recent}
              showEmployee={false}
              title="Meine letzten Zeiteinträge"
              subtitle="Deine zuletzt erfassten Arbeitszeiten"
            />
          </section>
        </>
      )}
    </div>
  );
}
