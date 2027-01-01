// Sortierung nach Ordnungszahl (LV-Positionsnummer wie 01.0010, 01.0020, 2.10, ...).
// Numerische Teile werden wie Zahlen verglichen, leere Nummern stehen am Ende.

export function compareOrdnungszahl(a, b) {
  const as = String(a ?? '').trim();
  const bs = String(b ?? '').trim();
  if (!as && !bs) return 0;
  if (!as) return 1;
  if (!bs) return -1;
  return as.localeCompare(bs, 'de', { numeric: true, sensitivity: 'base' });
}

// Stabile Sortierung einer Liste nach einem Ordnungszahl-Schlüssel
export function sortiereNachOrdnungszahl(items = [], getNumber = (it) => it?.position_no) {
  return (items || [])
    .map((item, index) => ({ item, index }))
    .sort((a, b) => compareOrdnungszahl(getNumber(a.item), getNumber(b.item)) || a.index - b.index)
    .map((x) => x.item);
}

// Mengenzeilen nach Ordnungszahl der verknüpften LV-Position sortieren:
// Zeilen mit LV-Position zuerst (nach Ordnungszahl gruppiert, Reihenfolge innerhalb der Position bleibt erhalten),
// freie Zeilen ohne LV-Position danach in ihrer bisherigen Reihenfolge.
export function sortiereMengenzeilen(items = []) {
  return (items || [])
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const aFree = a.item.lv_item_id ? 0 : 1;
      const bFree = b.item.lv_item_id ? 0 : 1;
      if (aFree !== bFree) return aFree - bFree;
      if (aFree === 1) return a.index - b.index;
      const aNo = a.item.lv_position_no || a.item.position_no || a.item.position_label || '';
      const bNo = b.item.lv_position_no || b.item.position_no || b.item.position_label || '';
      return compareOrdnungszahl(aNo, bNo) || a.index - b.index;
    })
    .map((x) => x.item);
}
