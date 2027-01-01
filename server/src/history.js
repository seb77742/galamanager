// Änderungshistorie für LV und Vorkalkulation: protokolliert, wer wann was geändert hat.
// Fehler beim Protokollieren dürfen den eigentlichen Vorgang nicht abbrechen.

export async function logHistory(
  db,
  {
    bereich,
    projectId = null,
    kalkulationId = null,
    entityType,
    entityId = null,
    action,
    summary,
    details = null,
    userId = null,
  }
) {
  try {
    await db.query(
      `INSERT INTO aenderungshistorie
         (bereich, project_id, kalkulation_id, entity_type, entity_id, action, summary, details, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)`,
      [
        bereich,
        projectId || null,
        kalkulationId || null,
        entityType,
        entityId || null,
        action,
        summary,
        details ? JSON.stringify(details) : null,
        userId || null,
      ]
    );
  } catch (err) {
    console.error('Änderungshistorie konnte nicht geschrieben werden:', err.message);
  }
}

// Vergleichbare kurze Beschreibung geänderter Felder für die Historie.
// fields: Array aus [key, label, formatter?]
export function describeChanges(before, after, fields) {
  const changes = [];
  for (const [key, label, formatter] of fields) {
    const a = before?.[key] ?? null;
    const b = after?.[key] ?? null;
    const same =
      (a === null && b === null) ||
      (typeof a === 'number' || typeof b === 'number'
        ? Number(a) === Number(b)
        : String(a ?? '') === String(b ?? ''));
    if (same) continue;
    const fmt = formatter || ((v) => (v === null || v === undefined || v === '' ? '–' : String(v)));
    changes.push(`${label}: ${fmt(a)} → ${fmt(b)}`);
  }
  return changes;
}
