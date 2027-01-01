import { Router } from 'express';
import { pool, startOfWeek, addDays, isoDate } from '../db.js';
import { requireAuth } from '../auth.js';

const router = Router();
router.use(requireAuth);

const DAY_LABELS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
const KALK_STATUSES = ['angebot_in_bearbeitung', 'angebot_abgegeben', 'auftrag_erhalten', 'auftrag_nicht_erhalten'];

router.get('/', async (req, res) => {
  const now = new Date();
  const today = isoDate(now);
  const monday = startOfWeek(now);
  const from = isoDate(monday);
  const to = isoDate(addDays(monday, 6));
  const monthStart = isoDate(new Date(now.getFullYear(), now.getMonth(), 1));
  const monthEnd = isoDate(new Date(now.getFullYear(), now.getMonth() + 1, 0));

  const role = req.user.role;
  const isEmployee = role === 'mitarbeiter';
  const me = req.user.id;

  // Wochenstunden pro Tag (gesamt für Admin/Bauleiter, eigene für Mitarbeiter)
  const dailyRes = await pool.query(
    `SELECT to_char(date, 'YYYY-MM-DD') AS date, COALESCE(SUM(hours), 0) AS hours
       FROM time_entries
      WHERE status <> 'abgelehnt' AND date BETWEEN $1 AND $2
            ${isEmployee ? 'AND user_id = $3' : ''}
      GROUP BY date`,
    isEmployee ? [from, to, me] : [from, to]
  );
  const dailyMap = new Map(dailyRes.rows.map((r) => [r.date, Number(r.hours) || 0]));
  const week = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(monday, i);
    const ds = isoDate(d);
    week.push({ date: ds, label: DAY_LABELS[i], hours: dailyMap.get(ds) || 0, is_today: ds === today });
  }
  const weekHours = week.reduce((s, d) => s + d.hours, 0);

  // ---------- Administrator & Bauleiter ----------
  if (!isEmployee) {
    const isAdmin = role === 'admin';
    const [
      projectCounts,
      empStats,
      pendingStats,
      monthRes,
      projectRes,
      recentRes,
      todayPlanRes,
      pendingEntriesRes,
      pipelineRes,
      myPlanRes,
      deviceDueRes,
    ] = await Promise.all([
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE status IN ('geplant','laufend','pausiert'))::int AS active,
                COUNT(*)::int AS total
           FROM projects`
      ),
      pool.query(`SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE active)::int AS active FROM users`),
      pool.query(
        `SELECT COUNT(*)::int AS pending_count, COALESCE(SUM(hours), 0) AS pending_hours
           FROM time_entries WHERE status = 'eingereicht'`
      ),
      pool.query(
        `SELECT COALESCE(SUM(hours), 0) AS hours FROM time_entries WHERE status <> 'abgelehnt' AND date BETWEEN $1 AND $2`,
        [monthStart, monthEnd]
      ),
      pool.query(
        `SELECT p.id, p.name, p.project_number, p.color, p.status, p.planned_hours,
                COALESCE(SUM(t.hours), 0) AS logged_hours
           FROM projects p
           LEFT JOIN time_entries t ON t.project_id = p.id AND t.status <> 'abgelehnt'
          GROUP BY p.id
          ORDER BY CASE p.status WHEN 'laufend' THEN 0 WHEN 'geplant' THEN 1 WHEN 'pausiert' THEN 2 ELSE 3 END,
                   logged_hours DESC
          LIMIT 6`
      ),
      pool.query(
        `SELECT t.id, to_char(t.date, 'YYYY-MM-DD') AS date, u.name AS user_name, u.color AS user_color,
                p.name AS project_name, p.color AS project_color, t.hours, t.status, t.activity
           FROM time_entries t
           JOIN users u ON u.id = t.user_id
           JOIN projects p ON p.id = t.project_id
          ORDER BY t.date DESC, t.start_time DESC NULLS LAST, t.id DESC
          LIMIT 7`
      ),
      pool.query(
        `SELECT pl.id, pl.user_id, u.name AS user_name, u.color AS user_color,
                p.name AS project_name, p.color AS project_color,
                to_char(pl.start_time, 'HH24:MI') AS start_time,
                to_char(pl.end_time, 'HH24:MI') AS end_time,
                pl.note
           FROM planning pl
           JOIN users u ON u.id = pl.user_id
           JOIN projects p ON p.id = pl.project_id
          WHERE pl.date = $1
          ORDER BY pl.start_time NULLS LAST, u.name`,
        [today]
      ),
      pool.query(
        `SELECT t.id, to_char(t.date, 'YYYY-MM-DD') AS date, u.name AS user_name, u.color AS user_color,
                p.name AS project_name, p.color AS project_color, t.hours, t.activity, t.status
           FROM time_entries t
           JOIN users u ON u.id = t.user_id
           JOIN projects p ON p.id = t.project_id
          WHERE t.status = 'eingereicht'
          ORDER BY t.date DESC, t.id DESC
          LIMIT 6`
      ),
      isAdmin
        ? pool.query(`SELECT status, COUNT(*)::int AS count FROM kalkulationen WHERE kind = 'kalkulation' GROUP BY status`)
        : Promise.resolve({ rows: [] }),
      role === 'bauleiter'
        ? pool.query(
            `SELECT pl.id, pl.project_id, p.name AS project_name, p.project_number, p.color AS project_color,
                    p.status AS project_status, to_char(pl.date, 'YYYY-MM-DD') AS date,
                    to_char(pl.start_time, 'HH24:MI') AS start_time,
                    to_char(pl.end_time, 'HH24:MI') AS end_time,
                    pl.note
               FROM planning pl
               JOIN projects p ON p.id = pl.project_id
              WHERE pl.user_id = $1 AND pl.date BETWEEN $2 AND $3
              ORDER BY pl.date, pl.start_time NULLS LAST`,
            [me, from, to]
          )
        : Promise.resolve({ rows: [] }),
      pool.query(
        `SELECT id, name, kind, reminder_days, inspection_due, maintenance_due
           FROM devices
          WHERE inspection_due IS NOT NULL OR maintenance_due IS NOT NULL
          ORDER BY name, id`
      ),
    ]);

    const projects = projectRes.rows.map((p) => ({
      ...p,
      logged_hours: Number(p.logged_hours) || 0,
      progress:
        Number(p.planned_hours) > 0 ? Math.min(100, Math.round((Number(p.logged_hours) / Number(p.planned_hours)) * 100)) : null,
    }));

    const todayPlanning = todayPlanRes.rows;
    const todayEmployees = new Set(todayPlanning.map((p) => p.user_id)).size;

    const pipeline = {};
    for (const st of KALK_STATUSES) pipeline[st] = 0;
    for (const row of pipelineRes.rows) {
      if (KALK_STATUSES.includes(row.status)) pipeline[row.status] = Number(row.count) || 0;
    }

    // Fällige Geräteprüfungen (TÜV/UVV) und Wartungen innerhalb des Erinnerungsvorlaufs
    const todayMs = Date.parse(`${today}T00:00:00Z`);
    const deviceDue = [];
    for (const d of deviceDueRes.rows) {
      const limit = Number.isInteger(Number(d.reminder_days)) ? Number(d.reminder_days) : 30;
      for (const [due_kind, due_date] of [
        ['pruefung', d.inspection_due],
        ['wartung', d.maintenance_due],
      ]) {
        if (!due_date) continue;
        const days_left = Math.round((Date.parse(`${due_date}T00:00:00Z`) - todayMs) / 86400000);
        if (days_left <= limit) {
          deviceDue.push({
            device_id: d.id,
            device_name: d.name,
            kind: d.kind,
            due_kind,
            due_date,
            days_left,
            overdue: days_left < 0,
          });
        }
      }
    }
    deviceDue.sort((a, b) => a.days_left - b.days_left || a.device_name.localeCompare(b.device_name, 'de'));

    return res.json({
      role,
      today,
      week_range: { from, to },
      stats: {
        active_projects: projectCounts.rows[0].active,
        total_projects: projectCounts.rows[0].total,
        active_employees: empStats.rows[0].active,
        total_employees: empStats.rows[0].total,
        week_hours: weekHours,
        month_hours: Number(monthRes.rows[0].hours) || 0,
        pending_count: pendingStats.rows[0].pending_count,
        pending_hours: Number(pendingStats.rows[0].pending_hours) || 0,
        today_plan_count: todayPlanning.length,
        today_planned_employees: todayEmployees,
        due_devices_count: deviceDue.length,
      },
      week,
      projects,
      recent: recentRes.rows,
      today_planning: todayPlanning,
      pending_entries: pendingEntriesRes.rows,
      device_due: deviceDue,
      ...(isAdmin ? { pipeline } : {}),
      ...(role === 'bauleiter' ? { my_planning: myPlanRes.rows } : {}),
    });
  }

  // ---------- Mitarbeiter-Sicht ----------
  const [monthRes, pendingRes, planRes, recentRes, upcomingRes] = await Promise.all([
    pool.query(
      `SELECT COALESCE(SUM(hours), 0) AS hours FROM time_entries
        WHERE user_id = $1 AND status <> 'abgelehnt' AND date BETWEEN $2 AND $3`,
      [me, monthStart, monthEnd]
    ),
    pool.query(`SELECT COUNT(*)::int AS c FROM time_entries WHERE user_id = $1 AND status = 'eingereicht'`, [me]),
    pool.query(
      `SELECT pl.id, pl.project_id, p.name AS project_name, p.project_number, p.color AS project_color, p.status AS project_status,
              to_char(pl.date, 'YYYY-MM-DD') AS date,
              to_char(pl.start_time, 'HH24:MI') AS start_time,
              to_char(pl.end_time, 'HH24:MI') AS end_time,
              pl.note
         FROM planning pl
         JOIN projects p ON p.id = pl.project_id
        WHERE pl.user_id = $1 AND pl.date BETWEEN $2 AND $3
        ORDER BY pl.date, pl.start_time NULLS LAST`,
      [me, from, to]
    ),
    pool.query(
      `SELECT t.id, to_char(t.date, 'YYYY-MM-DD') AS date, u.name AS user_name, u.color AS user_color,
              p.name AS project_name, p.color AS project_color, t.hours, t.status, t.activity
         FROM time_entries t
         JOIN users u ON u.id = t.user_id
         JOIN projects p ON p.id = t.project_id
        WHERE t.user_id = $1
        ORDER BY t.date DESC, t.start_time DESC NULLS LAST, t.id DESC
        LIMIT 6`,
      [me]
    ),
    pool.query(
      `SELECT pl.id, pl.project_id, p.name AS project_name, p.project_number, p.color AS project_color, p.status AS project_status,
              to_char(pl.date, 'YYYY-MM-DD') AS date,
              to_char(pl.start_time, 'HH24:MI') AS start_time,
              to_char(pl.end_time, 'HH24:MI') AS end_time,
              pl.note
         FROM planning pl
         JOIN projects p ON p.id = pl.project_id
        WHERE pl.user_id = $1 AND pl.date >= $2
        ORDER BY pl.date, pl.start_time NULLS LAST
        LIMIT 5`,
      [me, today]
    ),
  ]);

  const myPlanning = planRes.rows;
  const todayPlanning = myPlanning
    .filter((p) => p.date === today)
    .map((p) => ({
      id: p.id,
      user_id: me,
      user_name: req.user.name,
      user_color: req.user.color,
      project_name: p.project_name,
      project_color: p.project_color,
      start_time: p.start_time,
      end_time: p.end_time,
      note: p.note,
    }));

  res.json({
    role,
    today,
    week_range: { from, to },
    stats: {
      week_hours: weekHours,
      month_hours: Number(monthRes.rows[0].hours) || 0,
      pending_count: pendingRes.rows[0].c,
      planned_days: myPlanning.length,
    },
    week,
    my_planning: myPlanning,
    recent: recentRes.rows,
    today_planning: todayPlanning,
    upcoming_planning: upcomingRes.rows,
  });
});

export default router;
