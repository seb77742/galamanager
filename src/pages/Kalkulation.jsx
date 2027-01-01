import { Fragment, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  RefreshCw,
  Calculator,
  Layers,
  FileText,
  ArrowRight,
  Building2,
  MapPin,
  FolderOpen,
  GripVertical,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { fmtEuro, fmtEuroUnit, fmtNum, fmtTimestampDate } from '../lib/format.js';
import {
  KALK_CATEGORIES,
  KALK_CATEGORY_MAP,
  KALK_UNITS,
  KALK_ANSATZ_METHODS,
  KALK_DISTRIBUTIONS,
  customerAddress,
  defaultAnsatz,
  normalizeAnsatz,
} from '../lib/kalkulation.js';
import AnsatzFields from '../components/KalkulationAnsatz.jsx';
import StammdatenPositionFormModal from '../components/KalkulationStammdatenPosition.jsx';
import KalkulationJahresplanung from '../components/KalkulationJahresplanung.jsx';
import KalkulationStatusSelect from '../components/KalkulationStatusSelect.jsx';
import KalkulationKataloge from '../components/KalkulationKataloge.jsx';
import { ConfirmDialog, EmptyState, Field, Loading, Modal } from '../components/ui.jsx';

function ansatzSummary(ab) {
  const a = normalizeAnsatz({ ...ab.settings, method: ab.method, distribution: ab.distribution });
  if (a.method === 'zuschlag1') {
    if (a.distribution === 'gleich') {
      return `Z1 gleich · BGK ${a.gleich.bgk} % · AGK ${a.gleich.agk} % · WuG ${a.gleich.wug} %`;
    }
    const lohn = (Number(a.bgk.lohn_geraete) || 0) + (Number(a.bgk.lohn_rest) || 0);
    return `Z1 ungleich · BGK Lohn ${lohn} % · Material ${a.bgk.material} % · Gerät ${a.bgk.geraet} % · AGK ${a.agk.lohn} % · WuG ${a.wug.lohn} %`;
  }
  return `Z2 ${a.distribution === 'gleich' ? 'gleich' : 'ungleich'} · BGK Lohn ${(Number(a.bgk.lohn_geraete) || 0) + (Number(a.bgk.lohn_rest) || 0)} % · AGK ${a.agk_pct} % HK · WuG ${a.wug_pct} % SK`;
}

// --- Neue Vorkalkulation anlegen ---

function KalkulationFormModal({ onClose, arbeitsbereiche = [] }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [customers, setCustomers] = useState([]);
  const [customerId, setCustomerId] = useState('');
  const [arbeitsbereichId, setArbeitsbereichId] = useState(() =>
    arbeitsbereiche[0] ? String(arbeitsbereiche[0].id) : ''
  );
  const [form, setForm] = useState({
    title: '',
    client_name: '',
    client_address: '',
    site_address: '',
    description: '',
    note: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api('/addresses?type=kunde')
      .then((d) => {
        if (alive) setCustomers(d.addresses || []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  function onPickCustomer(e) {
    const value = e.target.value;
    setCustomerId(value);
    const c = customers.find((x) => String(x.id) === value);
    if (!c) return;
    setForm((f) => ({ ...f, client_name: c.name, client_address: customerAddress(c) }));
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.title.trim()) return setError('Bitte eine Bezeichnung angeben.');
    setBusy(true);
    try {
      const res = await api('/kalkulation', {
        method: 'POST',
        body: { ...form, arbeitsbereich_id: arbeitsbereichId || null },
      });
      toast('Vorkalkulation wurde angelegt.');
      navigate(`/kalkulation/${res.kalkulation.id}`);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Neue Vorkalkulation"
      subtitle="Grunddaten erfassen – Zuschläge und Positionen folgen in der Kalkulation"
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Bezeichnung" required className="span-2">
            <input
              value={form.title}
              onChange={set('title')}
              placeholder="z. B. Neugestaltung Vorgarten Familie Müller"
              autoFocus
              required
            />
          </Field>
          <Field
            label="Arbeitsbereich (Kalkulationsgrundlage)"
            hint="Arbeitsbereich mit Verfahren, Zuschlagssätzen und Pflanzen-/DB-Parametern - im LV später anpassbar."
            className="span-2"
          >
            <select
              value={arbeitsbereichId}
              onChange={(e) => setArbeitsbereichId(e.target.value)}
              disabled={arbeitsbereiche.length === 0}
            >
              <option value="">
                {arbeitsbereiche.length === 0 ? 'Kein Arbeitsbereich vorhanden – Standardansatz' : 'Standardansatz (ohne Arbeitsbereich)'}
              </option>
              {arbeitsbereiche.map((ab) => (
                <option key={ab.id} value={ab.id}>
                  {ab.number} · {ab.name}
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Kunde wählen"
            hint={
              customers.length === 0
                ? 'Noch keine Kunden in den Adressen – Kundendaten können unten frei eingegeben werden.'
                : 'Aus dem Bereich Adressen (Kunden) – Name und Anschrift werden übernommen.'
            }
            className="span-2"
          >
            <select value={customerId} onChange={onPickCustomer} disabled={customers.length === 0}>
              <option value="">
                {customers.length === 0 ? 'Keine Kunden in den Adressen' : 'Kunde wählen (optional) …'}
              </option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {c.city ? ` · ${c.city}` : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Kunde / Auftraggeber">
            <input value={form.client_name} onChange={set('client_name')} placeholder="z. B. Familie Müller" />
          </Field>
          <Field label="Baustellenadresse">
            <input value={form.site_address} onChange={set('site_address')} placeholder="Straße, PLZ Ort" />
          </Field>
          <Field label="Anschrift Kunde" hint="für PDF-Dokumente (Zeilenumbrüche bleiben erhalten)" className="span-2">
            <textarea rows={2} value={form.client_address} onChange={set('client_address')} placeholder="Straße&#10;PLZ Ort" />
          </Field>
          <Field label="Beschreibung" hint="optional" className="span-2">
            <textarea
              rows={2}
              value={form.description}
              onChange={set('description')}
              placeholder="Kurze Beschreibung des Vorhabens …"
            />
          </Field>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Wird angelegt …' : 'Vorkalkulation anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// --- Arbeitsbereich (Kalkulationsgrundlage) erfassen / bearbeiten ---

function ArbeitsbereichFormModal({ item, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(item);
  const [form, setForm] = useState({ number: item?.number || '', name: item?.name || '' });
  const [ansatz, setAnsatz] = useState(() =>
    item
      ? normalizeAnsatz({ ...item.settings, method: item.method, distribution: item.distribution })
      : defaultAnsatz('zuschlag1')
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.number.trim()) return setError('Bitte eine Arbeitsbereich-Nummer angeben.');
    if (!form.name.trim()) return setError('Bitte eine Bezeichnung angeben.');
    setBusy(true);
    try {
      const body = {
        number: form.number,
        name: form.name,
        method: ansatz.method,
        distribution: ansatz.distribution,
        settings: ansatz,
      };
      if (isEdit) {
        await api(`/kalkulation/arbeitsbereiche/${item.id}`, { method: 'PUT', body });
        toast('Arbeitsbereich wurde aktualisiert.');
      } else {
        await api('/kalkulation/arbeitsbereiche', { method: 'POST', body });
        toast('Arbeitsbereich wurde angelegt.');
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={isEdit ? 'Arbeitsbereich bearbeiten' : 'Neuer Arbeitsbereich'}
      subtitle="Kalkulationsgrundlage: Verfahren, Zuschlagssätze, Pflanzen und Deckungsbeitrag"
      onClose={busy ? undefined : onClose}
      size="xl"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Arbeitsbereich-Nr." required>
            <input value={form.number} onChange={set('number')} placeholder="z. B. AB-01" autoFocus required />
          </Field>
          <Field label="Bezeichnung" required>
            <input value={form.name} onChange={set('name')} placeholder="z. B. GaLaBau, Dachbegrünung, Pflege" required />
          </Field>
        </div>
        <AnsatzFields ansatz={ansatz} onChange={setAnsatz} disabled={busy} />
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Arbeitsbereich anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// --- Stammdaten-Position erfassen / bearbeiten ---

function StammdatenFormModal({ item, defaultCategory, materialSources = [], deviceSources = [], onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(item);
  const [form, setForm] = useState(() => ({
    category: item?.category || defaultCategory || 'lohn',
    name: item?.name || '',
    unit: item?.unit || '',
    unit_price: item?.unit_price !== undefined && item?.unit_price !== null ? String(item.unit_price) : '',
    note: item?.note || '',
  }));
  const [sourceKey, setSourceKey] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const sourceList =
    form.category === 'geraet' ? deviceSources : form.category === 'material' ? materialSources : [];

  function changeCategory(e) {
    setSourceKey('');
    setForm((f) => ({ ...f, category: e.target.value }));
  }

  function pickSource(e) {
    const key = e.target.value;
    setSourceKey(key);
    const src = sourceList.find((s) => s.key === key);
    if (!src) return;
    setForm((f) => ({
      ...f,
      name: src.name,
      unit: src.unit,
      unit_price: String(src.price),
      note: src.note || f.note,
    }));
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Bitte eine Bezeichnung angeben.');
    if (!form.unit.trim()) return setError('Bitte eine Einheit angeben.');
    if (form.unit_price === '' || !Number.isFinite(Number(form.unit_price)) || Number(form.unit_price) < 0) {
      return setError('Bitte einen gültigen Preis angeben (0 oder größer).');
    }
    setBusy(true);
    try {
      if (isEdit) {
        await api(`/kalkulation/stammdaten/${item.id}`, { method: 'PUT', body: form });
        toast('Stammdaten wurden aktualisiert.');
      } else {
        await api('/kalkulation/stammdaten', { method: 'POST', body: form });
        toast('Stammdaten wurden angelegt.');
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={isEdit ? 'Stammdaten bearbeiten' : 'Neue Stammdaten'}
      subtitle="Stammdaten der Kostenart Lohn, Gerät, Material usw. – Grundlage für Bestandteile in Vorkalkulation und Stammdatenpositionen"
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Kostenart" required>
            <select value={form.category} onChange={changeCategory}>
              {KALK_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          {(form.category === 'material' || form.category === 'geraet') && (
            <Field
              label={form.category === 'geraet' ? 'Aus Geräte übernehmen' : 'Aus Material übernehmen'}
              hint="Nur Einträge mit hinterlegtem Preis aus den Hauptbereichen Material und Geräte"
            >
              {sourceList.length > 0 ? (
                <select value={sourceKey} onChange={pickSource} aria-label="Vorlage aus Hauptbereich übernehmen">
                  <option value="">– manuell eingeben / Eintrag wählen –</option>
                  {sourceList.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.source ? `${s.source}: ` : ''}
                      {s.name} · {s.unit} · {fmtEuroUnit(s.price)}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="form-static">
                  {form.category === 'geraet'
                    ? 'Keine Geräte mit Preis hinterlegt (Hauptbereich Geräte).'
                    : 'Keine Materialien mit Preis hinterlegt (Hauptbereich Material).'}
                </div>
              )}
            </Field>
          )}
          <Field label="Bezeichnung" required>
            <input
              value={form.name}
              onChange={set('name')}
              placeholder="z. B. Facharbeiter GaLaBau"
              autoFocus
              required
            />
          </Field>
          <Field label="Einheit" required hint="z. B. h, m², Stück, pauschal">
            <input value={form.unit} onChange={set('unit')} list="kalk-stammdaten-units" placeholder="h" required />
            <datalist id="kalk-stammdaten-units">
              {KALK_UNITS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
          <Field label="Preis (netto je Einheit)" required>
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.unit_price}
              onChange={set('unit_price')}
              placeholder="z. B. 32,00"
              required
            />
          </Field>
          <Field label="Notiz" hint="optional" className="span-2">
            <input value={form.note} onChange={set('note')} placeholder="z. B. inkl. Betriebsstoffe" />
          </Field>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Stammdaten anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function Kalkulation() {
  const { user: me } = useAuth();
  const isAdmin = me?.role === 'admin';
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState(() => {
    const t = searchParams.get('tab');
    if (t === 'stammdaten' || t === 'arbeitsbereiche') return t;
    if (t === 'jahresplanung' && me?.role === 'admin') return 'jahresplanung';
    return 'kalkulationen';
  });
  const [kalkulationen, setKalkulationen] = useState([]);
  const [stammdaten, setStammdaten] = useState([]);
  const [stammPositionen, setStammPositionen] = useState([]);
  const [kataloge, setKataloge] = useState([]);
  const [arbeitsbereiche, setArbeitsbereiche] = useState([]);
  const [materialQuellen, setMaterialQuellen] = useState([]);
  const [stockQuellen, setStockQuellen] = useState([]);
  const [deviceQuellen, setDeviceQuellen] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [search, setSearch] = useState('');
  const [stammSearch, setStammSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [expandedStammPos, setExpandedStammPos] = useState(null);
  const [posDragId, setPosDragId] = useState(null);
  const [posDropTarget, setPosDropTarget] = useState(null);
  const [posOrderBusy, setPosOrderBusy] = useState(false);

  const [kalkModalOpen, setKalkModalOpen] = useState(false);
  const [stammModal, setStammModal] = useState(null);
  const [stammPosModal, setStammPosModal] = useState(null);
  const [abModal, setAbModal] = useState(null);
  const [deletingKalk, setDeletingKalk] = useState(null);
  const [deletingStamm, setDeletingStamm] = useState(null);
  const [deletingStammPos, setDeletingStammPos] = useState(null);
  const [deletingAb, setDeletingAb] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  useEffect(() => {
    let alive = true;
    Promise.all([
      api('/kalkulation'),
      api('/kalkulation/stammdaten'),
      api('/kalkulation/arbeitsbereiche'),
      api('/kalkulation/stammdaten-positionen'),
      api('/materials'),
      api('/stock-items'),
      api('/devices'),
      api('/kalkulation/kataloge'),
    ])
      .then(([k, s, a, sp, m, st, d, kat]) => {
        if (!alive) return;
        setKalkulationen(k.kalkulationen || []);
        setStammdaten(s.items || []);
        setArbeitsbereiche(a.items || []);
        setStammPositionen(sp.items || []);
        setKataloge(kat.kataloge || []);
        setMaterialQuellen(m.materials || []);
        setStockQuellen(st.items || []);
        setDeviceQuellen(d.devices || []);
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

  function reload() {
    setReloadKey((k) => k + 1);
  }

  function retry() {
    setLoading(true);
    reload();
  }

  const filteredKalk = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return kalkulationen;
    return kalkulationen.filter((k) =>
      [k.kalkulation_number, k.title, k.client_name, k.site_address, k.project_number, k.project_name].some((v) =>
        (v || '').toLowerCase().includes(q)
      )
    );
  }, [kalkulationen, search]);

  const filteredStamm = useMemo(() => {
    const q = stammSearch.trim().toLowerCase();
    return stammdaten.filter((s) => {
      if (categoryFilter && s.category !== categoryFilter) return false;
      if (!q) return true;
      return [s.name, s.note, s.unit, KALK_CATEGORY_MAP[s.category]?.label].some((v) =>
        (v || '').toLowerCase().includes(q)
      );
    });
  }, [stammdaten, stammSearch, categoryFilter]);

  const hasStammFilter = Boolean(stammSearch.trim() || categoryFilter);

  // Kataloge werden in den Kostenarten-Stammdaten wie Ordner angezeigt; Filter nach Kostenart
  // (ein Katalog erscheint, wenn er Einträge dieser Kostenart enthält; leere Kataloge bei „Material“)
  const filteredKataloge = useMemo(() => {
    const q = stammSearch.trim().toLowerCase();
    return kataloge.filter((k) => {
      const artikel = k.artikel || [];
      if (categoryFilter) {
        const hasCategory = artikel.some((a) => (a.category || 'material') === categoryFilter);
        const emptyMaterialFolder = categoryFilter === 'material' && artikel.length === 0;
        if (!hasCategory && !emptyMaterialFolder) return false;
      }
      if (!q) return true;
      if ([k.name, k.note].some((v) => (v || '').toLowerCase().includes(q))) return true;
      return artikel.some((a) =>
        [
          a.article_no,
          a.matchcode,
          a.warengruppe,
          a.supplier_address_name,
          a.supplier_name,
          a.name,
          a.unit,
          a.note,
          KALK_CATEGORY_MAP[a.category || 'material']?.label,
        ].some((v) => (v || '').toLowerCase().includes(q))
      );
    });
  }, [kataloge, stammSearch, categoryFilter]);

  // Quellen für die Stammdaten-Übernahme: nur Materialien/Geräte mit hinterlegtem Preis
  const materialSourceItems = useMemo(() => {
    const out = [];
    for (const s of stockQuellen) {
      if (s.price === null || s.price === undefined || s.price === '') continue;
      out.push({
        key: `stock-${s.id}`,
        source: 'Lagermaterial',
        name: s.name,
        unit: s.unit,
        price: Number(s.price),
        note: s.note || '',
      });
    }
    for (const m of materialQuellen) {
      if (m.price === null || m.price === undefined || m.price === '') continue;
      out.push({
        key: `material-${m.id}`,
        source: 'Material',
        name: m.name,
        unit: m.unit,
        price: Number(m.price),
        note: [m.project_name, m.note].filter(Boolean).join(' · '),
      });
    }
    const seen = new Set();
    return out.filter((x) => {
      const k = `${x.name.trim().toLowerCase()}|${String(x.unit).trim().toLowerCase()}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [stockQuellen, materialQuellen]);

  const deviceSourceItems = useMemo(
    () =>
      deviceQuellen
        .filter((d) => d.hourly_rate !== null && d.hourly_rate !== undefined && d.hourly_rate !== '')
        .map((d) => ({
          key: `device-${d.id}`,
          source: 'Geräte',
          name: d.name,
          unit: 'h',
          price: Number(d.hourly_rate),
          note: d.note || '',
        })),
    [deviceQuellen]
  );

  function resetStammFilters() {
    setStammSearch('');
    setCategoryFilter('');
  }

  // --- Stammdatenpositionen per Drag & Drop sortieren ---
  function clearPosDrag() {
    setPosDragId(null);
    setPosDropTarget(null);
  }

  function handlePosDragStart(e, sp) {
    if (posOrderBusy) {
      e.preventDefault();
      return;
    }
    setPosDragId(sp.id);
    setPosDropTarget(null);
    try {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', String(sp.id));
    } catch {
      // ältere Browser ohne dataTransfer
    }
  }

  function handlePosDragOver(e, sp) {
    if (posOrderBusy || !posDragId || posDragId === sp.id) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = e.currentTarget.getBoundingClientRect();
    const before = e.clientY < rect.top + rect.height / 2;
    setPosDropTarget((t) => (t && t.id === sp.id && t.before === before ? t : { id: sp.id, before }));
  }

  async function handlePosDrop(e, sp) {
    if (posOrderBusy || !posDragId) return;
    e.preventDefault();
    const dragged = stammPositionen.find((x) => x.id === posDragId);
    const target = stammPositionen.find((x) => x.id === sp.id);
    if (!dragged || !target || dragged.id === target.id) {
      clearPosDrag();
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const before = e.clientY < rect.top + rect.height / 2;
    const next = stammPositionen.filter((x) => x.id !== dragged.id);
    let insertAt = next.findIndex((x) => x.id === target.id);
    if (insertAt < 0) {
      clearPosDrag();
      return;
    }
    if (!before) insertAt += 1;
    next.splice(insertAt, 0, dragged);
    setPosOrderBusy(true);
    try {
      await api('/kalkulation/stammdaten-positionen/order', {
        method: 'PUT',
        body: { ids: next.map((x) => x.id) },
      });
      toast('Reihenfolge der Stammdatenpositionen wurde gespeichert.');
      reload();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setPosOrderBusy(false);
      clearPosDrag();
    }
  }

  async function confirmDeleteKalk() {
    if (!deletingKalk) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/kalkulation/${deletingKalk.id}`, { method: 'DELETE' });
      toast(`Vorkalkulation „${deletingKalk.title}“ wurde gelöscht.`);
      setDeletingKalk(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  async function confirmDeleteStamm() {
    if (!deletingStamm) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/kalkulation/stammdaten/${deletingStamm.id}`, { method: 'DELETE' });
      toast(`Stammdaten „${deletingStamm.name}“ wurden gelöscht.`);
      setDeletingStamm(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  async function confirmDeleteStammPos() {
    if (!deletingStammPos) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/kalkulation/stammdaten-positionen/${deletingStammPos.id}`, { method: 'DELETE' });
      toast(`Stammdatenposition „${deletingStammPos.description}“ wurde gelöscht.`);
      setDeletingStammPos(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  async function confirmDeleteAb() {
    if (!deletingAb) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      await api(`/kalkulation/arbeitsbereiche/${deletingAb.id}`, { method: 'DELETE' });
      toast(`Arbeitsbereich „${deletingAb.name}“ wurde gelöscht.`);
      setDeletingAb(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  if (loading) return <Loading />;

  return (
    <div className="page kalk-page">
      <div className="view-switch" role="group" aria-label="Bereich wählen">
        <button
          type="button"
          className={`view-switch-btn ${tab === 'kalkulationen' ? 'is-active' : ''}`}
          aria-pressed={tab === 'kalkulationen'}
          onClick={() => setTab('kalkulationen')}
        >
          Kalkulationen
        </button>
        <button
          type="button"
          className={`view-switch-btn ${tab === 'stammdaten' ? 'is-active' : ''}`}
          aria-pressed={tab === 'stammdaten'}
          onClick={() => setTab('stammdaten')}
        >
          Stammdaten
        </button>
        <button
          type="button"
          className={`view-switch-btn ${tab === 'arbeitsbereiche' ? 'is-active' : ''}`}
          aria-pressed={tab === 'arbeitsbereiche'}
          onClick={() => setTab('arbeitsbereiche')}
        >
          Arbeitsbereiche
        </button>
        {isAdmin && (
          <button
            type="button"
            className={`view-switch-btn ${tab === 'jahresplanung' ? 'is-active' : ''}`}
            aria-pressed={tab === 'jahresplanung'}
            onClick={() => setTab('jahresplanung')}
          >
            Jahresplanung
          </button>
        )}
      </div>

      {error && (
        <div className="alert alert-error alert-row">
          <span>Kalkulation konnte nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      {tab === 'kalkulationen' ? (
        <>
          <div className="page-toolbar">
            <div className="search-box">
              <Search size={17} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Bezeichnung, Nummer oder Kunde suchen …"
                aria-label="Vorkalkulationen durchsuchen"
              />
            </div>
            <span className="toolbar-count">
              {filteredKalk.length} {filteredKalk.length === 1 ? 'Vorkalkulation' : 'Vorkalkulationen'}
            </span>
            <div className="spacer" />
            <button type="button" className="btn btn-primary" onClick={() => setKalkModalOpen(true)}>
              <Plus size={17} /> Neue Kalkulation
            </button>
          </div>

          {filteredKalk.length === 0 ? (
            <div className="card">
              <EmptyState
                icon={Calculator}
                title={kalkulationen.length === 0 ? 'Noch keine Vorkalkulationen' : 'Keine Vorkalkulationen gefunden'}
                text={
                  kalkulationen.length === 0
                    ? 'Erstelle eine Vorkalkulation (Zuschlagskalkulation 1/2) auf Basis deiner Stammdaten (Lohn, Gerät, Material, Sonstiges, Pflanze, Entsorgung, Fremdleistung) und Arbeitsbereiche.'
                    : 'Passe die Suche an, um andere Vorkalkulationen zu sehen.'
                }
                action={
                  kalkulationen.length === 0 ? (
                    <button type="button" className="btn btn-primary" onClick={() => setKalkModalOpen(true)}>
                      <Plus size={17} /> Neue Kalkulation
                    </button>
                  ) : null
                }
              />
            </div>
          ) : (
            <div className="kalk-grid">
              {filteredKalk.map((k) => (
                <article key={k.id} className="card kalk-card">
                  <div className="kalk-card-head">
                    <span className="project-number">{k.kalkulation_number}</span>
                    <KalkulationStatusSelect
                      kalkulationId={k.id}
                      value={k.status}
                      onChange={(next) =>
                        setKalkulationen((list) => list.map((x) => (x.id === k.id ? { ...x, status: next } : x)))
                      }
                    />
                  </div>
                  <h3>
                    <Link to={`/kalkulation/${k.id}`} className="project-title-link">
                      {k.title}
                    </Link>
                  </h3>
                  <div className="project-facts">
                    {k.client_name && (
                      <span>
                        <Building2 size={15} /> {k.client_name}
                      </span>
                    )}
                    {k.site_address && (
                      <span>
                        <MapPin size={15} /> {k.site_address}
                      </span>
                    )}
                    <span>
                      <FileText size={15} /> {k.item_count} {k.item_count === 1 ? 'Position' : 'Positionen'}
                    </span>
                  </div>
                  <div className="kalk-card-totals">
                    <div>
                      <span>Einzelkosten</span>
                      <strong>{fmtEuro(k.base_total)}</strong>
                    </div>
                    <div title="W&G – Wagnis und Gewinn (Summe aus der Vorkalkulation)">
                      <span>W&amp;G (Wagnis und Gewinn)</span>
                      <strong>{fmtEuro(k.wug_total)}</strong>
                    </div>
                    <div>
                      <span>Netto</span>
                      <strong>{fmtEuro(k.net_total)}</strong>
                    </div>
                    <div className="is-strong">
                      <span>Brutto</span>
                      <strong>{fmtEuro(k.gross_total)}</strong>
                    </div>
                  </div>
                  {k.project_id && (
                    <Link to={`/projekte/${k.project_id}`} className="kalk-project-link">
                      <FolderOpen size={14} /> Projekt {k.project_number}
                      {k.project_name ? ` · ${k.project_name}` : ''}
                    </Link>
                  )}
                  <div className="kalk-card-foot">
                    <span className="cell-sub">Stand {fmtTimestampDate(k.updated_at || k.created_at)}</span>
                    <div className="row-actions">
                      <Link to={`/kalkulation/${k.id}`} className="btn btn-sm btn-ghost">
                        Öffnen <ArrowRight size={15} />
                      </Link>
                      <button
                        type="button"
                        className="icon-btn icon-btn-danger"
                        title="Vorkalkulation löschen"
                        onClick={() => {
                          setDeleteError('');
                          setDeletingKalk(k);
                        }}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : tab === 'stammdaten' ? (
        <>
          <div className="page-toolbar">
            <div className="search-box">
              <Search size={17} />
              <input
                value={stammSearch}
                onChange={(e) => setStammSearch(e.target.value)}
                placeholder="Bezeichnung, Artikelnummer oder Notiz suchen …"
                aria-label="Stammdaten durchsuchen"
              />
            </div>
            <select
              className="toolbar-select"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Nach Kostenart filtern"
            >
              <option value="">Alle Kostenarten</option>
              {KALK_CATEGORIES.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
            <span className="toolbar-count">
              {filteredStamm.length} {filteredStamm.length === 1 ? 'Position' : 'Positionen'}
              {filteredKataloge.length > 0 && (
                <>
                  {' '}
                  · {filteredKataloge.length} {filteredKataloge.length === 1 ? 'Katalog' : 'Kataloge'}
                </>
              )}
            </span>
            <div className="spacer" />
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setStammModal({ item: null, category: categoryFilter || 'lohn' })}
            >
              <Plus size={17} /> Stammdaten
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setStammPosModal({ item: null })}>
              <Plus size={17} /> Stammdatenposition
            </button>
          </div>

          <div className="card">
            <div className="card-head card-head-wrap">
              <div>
                <h3>Kostenarten-Stammdaten</h3>
                <p>
                  Grundlage für die Vorkalkulation: Lohn, Gerät, Material, Sonstiges, Pflanze, Entsorgung und
                  Fremdleistung - mit Einheit und Preis (netto je Einheit). Kataloge (z. B. je Baustoffhändler) werden
                  als Ordner mit ihren Stammdaten aller Kostenarten innerhalb dieser Übersicht angezeigt.
                </p>
              </div>
            </div>
            <KalkulationKataloge
              kataloge={kataloge}
              filteredKataloge={filteredKataloge}
              stammdaten={stammdaten}
              filteredStamm={filteredStamm}
              search={stammSearch}
              categoryFilter={categoryFilter}
              hasFilter={hasStammFilter}
              canReorder={!hasStammFilter}
              onNewStamm={() => setStammModal({ item: null, category: categoryFilter || 'lohn' })}
              onEditStamm={(s) => setStammModal({ item: s, category: s.category })}
              onDeleteStamm={(s) => {
                setDeleteError('');
                setDeletingStamm(s);
              }}
              onResetFilters={resetStammFilters}
              onChanged={reload}
            />
          </div>
          <div className="card kalk-stammpos-card">
            <div className="card-head card-head-wrap">
              <div>
                <h3>Stammdatenpositionen (vorkalkuliert)</h3>
                <p>
                  Wiederverwendbare Positionen mit Kurztext, optionalem Langtext, Einheit und vorkalkulierten Bestandteilen aus
                  mehreren Kostenarten (Lohn, Gerät, Material, Sonstiges, Pflanze, Entsorgung, Fremdleistung). Beim Kalkulieren
                  einer LV-Position lassen sich die Bestandteile übernehmen und werden dort mit dem Kalkulationsansatz des LV
                  berechnet.
                </p>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => setStammPosModal({ item: null })}>
                <Plus size={17} /> Neue Stammdatenposition
              </button>
            </div>
            {stammPositionen.length === 0 ? (
              <EmptyState
                icon={Layers}
                title="Noch keine Stammdatenpositionen"
                text="Lege eine Stammdatenposition mit Kurztext, optionalem Langtext, Einheit und Bestandteilen an – z. B. „Pflasterfläche herstellen“ aus Lohn, Material und Gerät."
                action={
                  <button type="button" className="btn btn-primary" onClick={() => setStammPosModal({ item: null })}>
                    <Plus size={17} /> Neue Stammdatenposition
                  </button>
                }
              />
            ) : (
              <div className="table-wrap">
                <table className="table table-stammdaten table-stammpositionen">
                  <thead>
                    <tr>
                      <th className="drag-col" aria-label="Sortieren" />
                      <th aria-label="Bestandteile anzeigen" />
                      <th>Kurztext</th>
                      <th>Einheit</th>
                      <th className="num">Bestandteile</th>
                      <th className="num">EKT</th>
                      <th className="num">EP netto (vorkalkuliert)</th>
                      <th>Arbeitsbereich</th>
                      <th>Notiz</th>
                      <th className="actions-col">Aktionen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stammPositionen.map((sp) => {
                      const open = expandedStammPos === sp.id;
                      const posRowClass = `${posDragId === sp.id ? 'is-dragging' : ''} ${
                        posDropTarget?.id === sp.id ? (posDropTarget.before ? 'is-drop-before' : 'is-drop-after') : ''
                      }`.trim();
                      return (
                        <Fragment key={sp.id}>
                          <tr
                            className={posRowClass}
                            onDragOver={(e) => handlePosDragOver(e, sp)}
                            onDrop={(e) => handlePosDrop(e, sp)}
                          >
                            <td className="drag-col">
                              <span
                                className={`kalk-stamm-drag-handle ${posOrderBusy ? 'is-disabled' : ''}`}
                                draggable={!posOrderBusy}
                                title="Zum Sortieren ziehen"
                                onDragStart={(e) => handlePosDragStart(e, sp)}
                                onDragEnd={clearPosDrag}
                              >
                                <GripVertical size={15} />
                              </span>
                            </td>
                            <td className="nowrap">
                              <button
                                type="button"
                                className="icon-btn"
                                title={open ? 'Bestandteile ausblenden' : 'Bestandteile anzeigen'}
                                aria-expanded={open}
                                onClick={() => setExpandedStammPos(open ? null : sp.id)}
                              >
                                {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                              </button>
                            </td>
                            <td>
                              <strong>{sp.description}</strong>
                              {sp.long_text && (
                                <span className="cell-sub kalk-cell-sub kalk-stammpos-longtext" title={sp.long_text}>
                                  {sp.long_text}
                                </span>
                              )}
                            </td>
                            <td className="nowrap">{sp.unit}</td>
                            <td className="num nowrap">
                              {sp.component_count} {sp.component_count === 1 ? 'Bestandteil' : 'Bestandteile'}
                            </td>
                            <td className="num nowrap">{fmtEuro(sp.calc?.base)}</td>
                            <td className="num nowrap">
                              <strong>{fmtEuro(sp.calc?.net)}</strong>
                              <span className="cell-sub kalk-cell-sub">
                                {sp.calc?.method === 'zuschlag2' ? 'Z2' : 'Z1'} · {sp.calc?.distribution === 'gleich' ? 'gleich' : 'ungleich'}
                              </span>
                            </td>
                            <td>
                              {sp.arbeitsbereich ? (
                                <>
                                  <span className="project-number">{sp.arbeitsbereich.number}</span> {sp.arbeitsbereich.name}
                                </>
                              ) : (
                                <span className="muted">Standardansatz</span>
                              )}
                            </td>
                            <td>{sp.note ? sp.note : <span className="muted">–</span>}</td>
                            <td className="actions-col">
                              <div className="row-actions">
                                <button
                                  type="button"
                                  className="icon-btn"
                                  title="Stammdatenposition bearbeiten"
                                  onClick={() => setStammPosModal({ item: sp })}
                                >
                                  <Pencil size={16} />
                                </button>
                                <button
                                  type="button"
                                  className="icon-btn icon-btn-danger"
                                  title="Stammdatenposition löschen"
                                  onClick={() => {
                                    setDeleteError('');
                                    setDeletingStammPos(sp);
                                  }}
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            </td>
                          </tr>
                          {open && (
                            <tr className="kalk-stammpos-detail-row">
                              <td colSpan={10}>
                                <div className="kalk-stammpos-detail">
                                  {sp.long_text && (
                                    <p className="kalk-stammpos-longtext-full">
                                      <strong>Langtext:</strong> {sp.long_text}
                                    </p>
                                  )}
                                  <div className="kalk-stammpos-detail-head">
                                    <strong>Bestandteile je 1 {sp.unit || 'Einheit'}</strong>
                                    <span className="cell-sub">
                                      {sp.calc?.method === 'zuschlag2' ? 'Zuschlagskalkulation 2' : 'Zuschlagskalkulation 1'} ·{' '}
                                      {sp.calc?.distribution === 'gleich' ? 'gleichbelastend' : 'ungleichbelastend'} ·{' '}
                                      {sp.arbeitsbereich
                                        ? `${sp.arbeitsbereich.number} · ${sp.arbeitsbereich.name}`
                                        : 'Standardansatz'}
                                    </span>
                                  </div>
                                  {sp.components.length === 0 ? (
                                    <span className="muted">Keine Bestandteile hinterlegt.</span>
                                  ) : (
                                    <div className="table-wrap">
                                      <table className="table kalk-comp-table kalk-stammpos-comps">
                                        <thead>
                                          <tr>
                                            <th>Kostenart</th>
                                            <th>Bezeichnung</th>
                                            <th className="num">Menge je Einheit</th>
                                            <th>Einheit</th>
                                            <th className="num">EKT-Preis je Einheit</th>
                                            <th className="num">BGK</th>
                                            <th className="num">AGK</th>
                                            <th className="num">WuG</th>
                                            <th className="num">EKT</th>
                                            <th className="num">Netto</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {sp.components.map((c) => (
                                            <tr key={c.id}>
                                              <td>
                                                <span className={`badge badge-${KALK_CATEGORY_MAP[c.category]?.tone || 'gray'}`}>
                                                  <span className="badge-dot" />
                                                  {KALK_CATEGORY_MAP[c.category]?.label || c.category}
                                                </span>
                                              </td>
                                              <td>{c.description}</td>
                                              <td className="num nowrap">{fmtNum(c.quantity, 2)}</td>
                                              <td>{c.unit || '–'}</td>
                                              <td className="num nowrap">{fmtEuroUnit(c.base_unit_price ?? c.unit_cost)}</td>
                                              <td className="num nowrap">{fmtEuro(c.bgk_amount)}</td>
                                              <td className="num nowrap">{fmtEuro(c.agk_amount)}</td>
                                              <td className="num nowrap">{fmtEuro(c.wug_amount)}</td>
                                              <td className="num nowrap">{fmtEuro(c.base_cost)}</td>
                                              <td className="num nowrap">
                                                <strong>{fmtEuro(c.net_price)}</strong>
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

        </>
      ) : tab === 'jahresplanung' && isAdmin ? (
        <KalkulationJahresplanung arbeitsbereiche={arbeitsbereiche} />
      ) : (
        <>
          <div className="page-toolbar">
            <span className="toolbar-count">
              {arbeitsbereiche.length} {arbeitsbereiche.length === 1 ? 'Arbeitsbereich' : 'Arbeitsbereiche'}
            </span>
            <div className="spacer" />
            <button type="button" className="btn btn-primary" onClick={() => setAbModal({ item: null })}>
              <Plus size={17} /> Neuer Arbeitsbereich
            </button>
          </div>
          <div className="card">
            <div className="card-head card-head-wrap">
              <div>
                <h3>Arbeitsbereiche</h3>
                <p>
                  Kalkulationsgrundlage je Tätigkeitsfeld (z. B. GaLaBau, Dachbegrünung, Pflege): Kalkulationsverfahren
                  (Zuschlagskalkulation 1/2), Verteilung, Zuschlagssätze BGK/AGK/WuG, Pflanzenpreise und
                  Deckungsbeitrags-Parameter. Neue Vorkalkulationen übernehmen den gewählten Arbeitsbereich als Ansatz.
                </p>
              </div>
            </div>
            {arbeitsbereiche.length === 0 ? (
              <EmptyState
                icon={Calculator}
                title="Noch keine Arbeitsbereiche"
                text="Lege einen Arbeitsbereich als Kalkulationsgrundlage an – z. B. GaLaBau mit Zuschlagskalkulation 1."
                action={
                  <button type="button" className="btn btn-primary" onClick={() => setAbModal({ item: null })}>
                    <Plus size={17} /> Neuer Arbeitsbereich
                  </button>
                }
              />
            ) : (
              <div className="table-wrap">
                <table className="table table-arbeitsbereiche">
                  <thead>
                    <tr>
                      <th>Nr.</th>
                      <th>Bezeichnung</th>
                      <th>Verfahren</th>
                      <th>Verteilung</th>
                      <th>Zuschlagssätze</th>
                      <th className="actions-col">Aktionen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {arbeitsbereiche.map((ab) => (
                      <tr key={ab.id}>
                        <td className="nowrap">
                          <span className="project-number">{ab.number}</span>
                        </td>
                        <td>
                          <strong>{ab.name}</strong>
                        </td>
                        <td className="nowrap">
                          {KALK_ANSATZ_METHODS.find(([v]) => v === ab.method)?.[1] || ab.method}
                        </td>
                        <td className="nowrap">
                          {KALK_DISTRIBUTIONS.find(([v]) => v === ab.distribution)?.[1] || ab.distribution}
                        </td>
                        <td>{ansatzSummary(ab)}</td>
                        <td className="actions-col">
                          <div className="row-actions">
                            <button
                              type="button"
                              className="icon-btn"
                              title="Arbeitsbereich bearbeiten"
                              onClick={() => setAbModal({ item: ab })}
                            >
                              <Pencil size={16} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn icon-btn-danger"
                              title="Arbeitsbereich löschen"
                              onClick={() => {
                                setDeleteError('');
                                setDeletingAb(ab);
                              }}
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

      {kalkModalOpen && (
        <KalkulationFormModal onClose={() => setKalkModalOpen(false)} arbeitsbereiche={arbeitsbereiche} />
      )}

      {abModal && (
        <ArbeitsbereichFormModal
          item={abModal.item}
          onClose={() => setAbModal(null)}
          onSaved={reload}
        />
      )}

      {stammModal && (
        <StammdatenFormModal
          item={stammModal.item}
          defaultCategory={stammModal.category}
          materialSources={materialSourceItems}
          deviceSources={deviceSourceItems}
          onClose={() => setStammModal(null)}
          onSaved={reload}
        />
      )}

      {stammPosModal && (
        <StammdatenPositionFormModal
          item={stammPosModal.item}
          stammdaten={stammdaten}
          arbeitsbereiche={arbeitsbereiche}
          materialQuellen={materialQuellen}
          stockQuellen={stockQuellen}
          deviceQuellen={deviceQuellen}
          kataloge={kataloge}
          onClose={() => setStammPosModal(null)}
          onSaved={reload}
        />
      )}

      {deletingKalk && (
        <ConfirmDialog
          title="Vorkalkulation löschen?"
          confirmLabel="Vorkalkulation löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeletingKalk(null)}
          onConfirm={confirmDeleteKalk}
        >
          <p>
            Soll die Vorkalkulation <strong>„{deletingKalk.title}“</strong> ({deletingKalk.kalkulation_number}) wirklich
            gelöscht werden?
          </p>
          <p className="muted">
            {deletingKalk.project_id
              ? 'Das bereits angelegte Projekt und sein Leistungsverzeichnis bleiben bestehen.'
              : 'Alle Positionen und ausgegebenen Dokumente dieser Vorkalkulation werden entfernt.'}
          </p>
        </ConfirmDialog>
      )}

      {deletingStamm && (
        <ConfirmDialog
          title="Stammdaten löschen?"
          confirmLabel="Stammdaten löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeletingStamm(null)}
          onConfirm={confirmDeleteStamm}
        >
          <p>
            Soll der Stammdaten-Eintrag <strong>„{deletingStamm.name}“</strong> (
            {KALK_CATEGORY_MAP[deletingStamm.category]?.label || deletingStamm.category}) gelöscht werden?
          </p>
          <p className="muted">
            Bereits angelegte Vorkalkulationen und Stammdatenpositionen behalten ihre Werte und Bestandteile.
          </p>
        </ConfirmDialog>
      )}

      {deletingStammPos && (
        <ConfirmDialog
          title="Stammdatenposition löschen?"
          confirmLabel="Stammdatenposition löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeletingStammPos(null)}
          onConfirm={confirmDeleteStammPos}
        >
          <p>
            Soll die Stammdatenposition <strong>„{deletingStammPos.description}“</strong> ({deletingStammPos.unit}) wirklich
            gelöscht werden?
          </p>
          <p className="muted">
            Bereits in LV-Positionen übernommene Bestandteile und bestehende Vorkalkulationen bleiben unverändert.
          </p>
        </ConfirmDialog>
      )}

      {deletingAb && (
        <ConfirmDialog
          title="Arbeitsbereich löschen?"
          confirmLabel="Arbeitsbereich löschen"
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeletingAb(null)}
          onConfirm={confirmDeleteAb}
        >
          <p>
            Soll der Arbeitsbereich <strong>„{deletingAb.name}“</strong> ({deletingAb.number}) gelöscht werden?
          </p>
          <p className="muted">
            Vorkalkulationen, die auf diesem Arbeitsbereich basieren, behalten ihren gespeicherten Kalkulationsansatz.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}
