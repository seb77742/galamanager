import { Plus, ListTree, Pencil, Trash2 } from 'lucide-react';
import { fmtEuro, fmtEuroUnit, fmtNum } from '../lib/format.js';

// Einheitliche Darstellung eines LV-Titels bzw. Untertitels mit Positionstabelle.
// Wird für das normale Projekt-Leistungsverzeichnis und für Nachträge verwendet, damit
// Aufbau, Spalten und Spaltenbreiten überall identisch sind.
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

const lvHasPrice = (it) => it?.unit_price !== null && it?.unit_price !== undefined;
const lvSumTotal = (items) => items.reduce((sum, it) => sum + (Number(it.total_price) || 0), 0);

// Spaltenbreiten in Prozent (keine festen Pixelbreiten): Haupt-LV und Nachträge teilen
// dieselben relativen Breiten, passen sich der Tabellenbreite an und brechen Inhalte um.
const LV_COLS_PLAN = ['7.5%', '26%', '8%', '7%', '11%', '12.5%', '9.5%', '10.5%', '8%'];
const LV_COLS_READ = ['8%', '43%', '11%', '9%', '15%', '14%'];

export default function LvTitleNode({
  node,
  depth,
  canPlan,
  actualHoursByItem,
  onAddItem,
  onAddChild,
  onEditTitle,
  onDeleteTitle,
  onEditItem,
  onDeleteItem,
}) {
  const items = node.items || [];
  const children = node.children || [];
  const titleTotal = lvSumTotal(items);
  const titleHasPrices = items.some(lvHasPrice);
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
                title="Soll-Stunden aus der Vorkalkulation / Ist-Stunden aus dem Bautagebuch"
              >
                · Soll {fmtNum(titleHours, 2)} h
                {titleActualHours > 0 ? ` · Ist ${fmtNum(titleActualHours, 2)} h` : ''}
              </span>
            )}
            {canPlan && titleHasPrices && <span className="cell-sub">· {fmtEuro(titleTotal)}</span>}
          </div>
          {canPlan && (
            <div className="row-actions">
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => onAddItem(node)}>
                <Plus size={14} /> Position
              </button>
              <button type="button" className="icon-btn" title="Untertitel hinzufügen" onClick={() => onAddChild(node)}>
                <ListTree size={15} />
              </button>
              <button type="button" className="icon-btn" title="Titel bearbeiten" onClick={() => onEditTitle(node)}>
                <Pencil size={15} />
              </button>
              <button type="button" className="icon-btn icon-btn-danger" title="Titel löschen" onClick={() => onDeleteTitle(node)}>
                <Trash2 size={15} />
              </button>
            </div>
          )}
        </div>

        {items.length > 0 && (
          <div className="table-wrap">
            <table className="table lv-standard">
              <colgroup>
                {(canPlan ? LV_COLS_PLAN : LV_COLS_READ).map((w, i) => (
                  <col key={i} style={{ width: w }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th>Pos.</th>
                  <th>Kurztext / Langtext</th>
                  <th className="num">Menge</th>
                  <th>Einheit</th>
                  <th className="num" title="Soll-Stunden aus der Vorkalkulation / Ist-Stunden aus dem Bautagebuch">
                    Stunden Soll / Ist
                  </th>
                  <th>Art</th>
                  {canPlan && <th className="num">Einheitspreis</th>}
                  {canPlan && <th className="num">Gesamtpreis</th>}
                  {canPlan && <th className="actions-col" />}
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
                          <span className={it.short_text ? 'lv-long cell-sub' : 'lv-long'} title={it.description}>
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
                            <span className="lv-hours-cell" title="Soll-Stunden aus der Vorkalkulation">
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
                      {canPlan && (
                        <td className="num nowrap">
                          {lvHasPrice(it) ? fmtEuroUnit(it.unit_price) : <span className="muted">–</span>}
                        </td>
                      )}
                      {canPlan && (
                        <td className="num nowrap">
                          {it.total_price !== null && it.total_price !== undefined ? (
                            <strong>{fmtEuro(it.total_price)}</strong>
                          ) : (
                            <span className="muted">–</span>
                          )}
                        </td>
                      )}
                      {canPlan && (
                        <td className="actions-col">
                          <div className="row-actions">
                            <button
                              type="button"
                              className="icon-btn"
                              title="Position bearbeiten"
                              onClick={() => onEditItem(node, it)}
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn icon-btn-danger"
                              title="Position löschen"
                              onClick={() => onDeleteItem(node, it)}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      )}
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
            <LvTitleNode
              key={child.id}
              node={child}
              depth={depth + 1}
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
      )}
    </div>
  );
}
