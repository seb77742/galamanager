import { Router } from 'express';
import { pool, startOfWeek, addDays, isoDate } from '../db.js';
import { requireAuth } from '../auth.js';

const router = Router();
router.use(requireAuth);

const DAY_LABELS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

router.get('/', async (req, res) => {
  const now = new Date();
  const today = isoDate(now);
  const monday = startOfWeek(now);
  const from = isoDate(monday);
  const to = isoDate(addDays(monday, 6));
  const monthStart = isoDate(new Date(now.getFullYear(), now.getMonth(), 1));
  const monthEnd = isoDate(new Date(now.getFullYear(), now.getMonth() + 1, 0));

  const isApprover = req.user.role !== 'mitarbeiter';
  const me = req.user.id;

  // Wochenstunden pro Tag (gesamt für Admin/Bauleiter, eigene für Mitarbeiter)
  const dailyRes = await pool.query(
    `SELECT to_char(date, 'YYYY-MM-DD') AS date, COALESCE(SUM(hours), 0) AS hours
       FROM time_entries
      WHERE status <> 'abgelehnt' AND date BETWEEN $1 AND $2
            ${isApprover ? '' : 'AND user_id = $3'}
      GROUP BY date`,
    isApprover ? [from, to] : [from, to, me]
  );
  const dailyMap = new Map(dailyRes.rows.map((r) => [r.date, r.hours]));
  const week = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(monday, i);
    const ds = isoDate(d);
    week.push({ date: ds, label: DAY_LABELS[i], hours: dailyMap.get(ds) || 0, is_today: ds === today });
  }
  const weekHours = week.reduce((s, d) => s + d.hours, 0);

  if (isApprover) {
    const [projectCounts, empStats, pendingStats, monthRes, projectRes, recentRes, todayPlanRes] = await Promise.all([
      pool.query(
        `SELECT COUNT(*) FILTER (WHERE status IN ('geplant','laufend','pausiert')) AS active, COUNT(*) AS total FROM projects`
      ),
      pool.query(`SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE active) AS active FROM users`),
      pool.query(`SELECT COUNT(*) AS pending_count, COALESCE(SUM(hours), 0) AS pending_hours FROM time_entries WHERE status = 'eingereicht'`),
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
                p.name AS project_name, p.color AS project_color, t.hours, t.status
           FROM time_entries t
           JOIN users u ON u.id = t.user_id
           JOIN projects p ON p.id = t.project_id
          ORDER BY t.date DESC, t.start_time DESC NULLS LAST, t.id DESC
          LIMIT 6`
      ),
      pool.query(
        `SELECT pl.id, pl.user_id, u.name AS user_name, u.color AS user_color,
                p.name AS project_name, p.color AS project_color,
                to_char(pl.start_time, 'HH24:MI') AS start_time,
                to_char(pl.end_time, 'HH24:MI') AS end_time
           FROM planning pl
           JOIN users u ON u.id = pl.user_id
           JOIN projects p ON p.id = pl.project_id
          WHERE pl.date = $1
          ORDER BY pl.start_time NULLS LAST, u.name`,
        [today]
      ),
    ]);

    const projects = projectRes.rows.map((p) => ({
      ...p,
      progress: p.planned_hours > 0 ? Math.min(100, Math.round((p.logged_hours / p.planned_hours) * 100)) : null,
    }));

    return res.json({
      role: req.user.role,
      today,
      week_range: { from, to },
      stats: {
        active_projects: projectCounts.rows[0].active,
        total_projects: projectCounts.rows[0].total,
        active_employees: empStats.rows[0].active,
        total_employees: empStats.rows[0].total,
        week_hours: weekHours,
        month_hours: monthRes.rows[0].hours,
        pending_count: pendingStats.rows[0].pending_count,
        pending_hours: pendingStats.rows[0].pending_hours,
      },
      week,
      projects,
      recent: recentRes.rows,
      today_planning: todayPlanRes.rows,
    });
  }

  // --- Mitarbeiter-Sicht ---
  const [monthRes, pendingRes, planRes, recentRes] = await Promise.all([
    pool.query(
      `SELECT COALESCE(SUM(hours), 0) AS hours FROM time_entries
        WHERE user_id = $1 AND status <> 'abgelehnt' AND date BETWEEN $2 AND $3`,
      [me, monthStart, monthEnd]
    ),
    pool.query(`SELECT COUNT(*) AS c FROM time_entries WHERE user_id = $1 AND status = 'eingereicht'`, [me]),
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
              p.name AS project_name, p.color AS project_color, t.hours, t.status
         FROM time_entries t
         JOIN users u ON u.id = t.user_id
         JOIN projects p ON p.id = t.project_id
        WHERE t.user_id = $1
        ORDER BY t.date DESC, t.start_time DESC NULLS LAST, t.id DESC
        LIMIT 5`,
      [me]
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
    }));

  res.json({
    role: req.user.role,
    today,
    week_range: { from, to },
    stats: {
      week_hours: weekHours,
      month_hours: monthRes.rows[0].hours,
      pending_count: pendingRes.rows[0].c,
      planned_days: myPlanning.length,
    },
    week,
    my_planning: myPlanning,
    recent: recentRes.rows,
    today_planning: todayPlanning,
  });
});

export default router;
