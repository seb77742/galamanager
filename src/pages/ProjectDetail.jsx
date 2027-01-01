import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Building2,
  MapPin,
  Calendar,
  Clock,
  Package,
  ListChecks,
  Pencil,
  Plus,
  Trash2,
  RefreshCw,
  Truck,
  Upload,
  Camera,
  FileText,
  Download,
  Wrench,
  ListTree,
  BookOpen,
  ChevronDown,
  Image as ImageIcon,
  Ruler,
  FolderOpen,
  FolderArchive,
  Mail,
  Eye,
  EyeOff,
  Check,
  Save,
  X,
  RotateCcw,
  LoaderCircle,
  Gauge,
  ClipboardCheck,
  ShoppingCart,
  ExternalLink,
  History,
  Copy,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api, qs } from '../lib/api.js';
import { fmtDate, fmtDateLong, fmtDateShort, fmtEuro, fmtEuroUnit, fmtNum, fmtTimestampDate, projectProgress, todayISO } from '../lib/format.js';
import { DEVICE_KIND_MAP } from '../lib/devices.js';
import ProjectWeather from '../components/ProjectWeather.jsx';
import ProjectCockpit from '../components/ProjectCockpit.jsx';
import ProjektAufmass from '../components/ProjektAufmass.jsx';
import ProjektNachtraege from '../components/ProjektNachtraege.jsx';
import VerlaufModal from '../components/VerlaufModal.jsx';
import { LvVorlageModal, LvCopyModal } from '../components/LvToolsModals.jsx';
import InlinePriceInput from '../components/InlinePriceInput.jsx';
import LexwareInvoiceModal from '../components/LexwareInvoiceModal.jsx';
import { MaterialFormModal } from './Materials.jsx';
import {
  Avatar,
  ConfirmDialog,
  DeviceKindBadge,
  EmptyState,
  Field,
  Loading,
  Modal,
  StatusBadge,
} from '../components/ui.jsx';

const LV_UNITS = ['Stück', 'm²', 'm³', 'lfm', 'kg', 't', 'l', 'Sack', 'Palette', 'Pauschale'];

// GAEB-Gliederungsebenen
const LV_KINDS = [
  ['titel', 'Titel'],
  ['untertitel', 'Untertitel'],
  ['los', 'Los'],
];
const LV_KIND_LABEL = { los: 'Los', titel: 'Titel', untertitel: 'Untertitel' };
const LV_KIND_TONE = { los: 'blue', titel: 'green', untertitel: 'amber' };

// GAEB-Positionsarten
const POSITION_TYPES = [
  ['normal', 'Normal', 'gray'],
  ['bedarf', 'Bedarf / Eventual', 'amber'],
  ['wahl', 'Wahl / Alternativ', 'blue'],
  ['zulage', 'Zulage', 'green'],
];
const POSITION_TYPE_MAP = Object.fromEntries(
  POSITION_TYPES.map(([value, label, tone]) => [value, { label, tone }])
);

// Lieferscheinprüfung (Wareneingang): Status der Prüfung gegen die Bestellung
const CHECK_META = {
  offen: { label: 'Prüfung offen', tone: 'gray' },
  geprueft: { label: 'Geprüft', tone: 'green' },
  beanstandet: { label: 'Beanstandet', tone: 'red' },
};

// Abweichungstexte einer geprüften Bestellposition (Menge/Preis)
function deviationLabels(item) {
  const labels = [];
  const qtyDiff = Number(item.qty_diff) || 0;
  const priceDiff = Number(item.price_diff) || 0;
  if (Math.abs(qtyDiff) > 0.004) {
    labels.push(`Menge ${qtyDiff > 0 ? '+' : ''}${fmtNum(qtyDiff, 2)} ${item.unit || ''}`.trim());
  }
  if (Math.abs(priceDiff) > 0.00004) {
    labels.push(`Preis ${priceDiff > 0 ? '+' : ''}${fmtEuroUnit(priceDiff)}`);
  }
  return labels;
}

const LV_PHASES = [
  ['80', 'DA 80 – LV-Stammdaten'],
  ['81', 'DA 81 – Leistungsbeschreibung'],
  ['82', 'DA 82 – Kostenanschlag'],
  ['83', 'DA 83 – Angebotsaufforderung'],
  ['84', 'DA 84 – Angebotsabgabe'],
  ['85', 'DA 85 – Nebenangebot'],
  ['86', 'DA 86 – Auftragserteilung'],
  ['87', 'DA 87 – Auftragsbestätigung'],
  ['88', 'DA 88 – Nachtrag'],
  ['89', 'DA 89 – Rechnung'],
];

function phaseLabel(phase) {
  const p = phase === null || phase === undefined ? '' : String(phase).trim();
  if (!p) return '–';
  return LV_PHASES.find(([value]) => value === p)?.[1] || p;
}

function emptyLvHeader(projectId = null) {
  return {
    project_id: projectId,
    project_name: null,
    client: null,
    bidder: null,
    tender_number: null,
    phase: null,
    currency: 'EUR',
    tax_rate: null,
  };
}

function lvHasPrice(item) {
  return (
    (item.unit_price !== null && item.unit_price !== undefined) ||
    (item.total_price !== null && item.total_price !== undefined)
  );
}

function lvSumTotal(items) {
  return items.reduce((sum, it) => sum + (Number(it.total_price) || 0), 0);
}

// Baum-Hilfen für die GAEB-Gliederung (Los / Titel / Untertitel)
function flattenLvTree(nodes, depth = 0, out = []) {
  for (const node of nodes || []) {
    out.push({ ...node, depth });
    flattenLvTree(node.children || [], depth + 1, out);
  }
  return out;
}

function countLv(nodes) {
  let titles = 0;
  let items = 0;
  const walk = (list) => {
    for (const node of list || []) {
      titles += 1;
      items += (node.items || []).length;
      walk(node.children || []);
    }
  };
  walk(nodes);
  return { titles, items };
}

function lvTreeHasPrices(nodes) {
  return flattenLvTree(nodes).some((node) => (node.items || []).some(lvHasPrice));
}

function lvTreeTotal(nodes) {
  return flattenLvTree(nodes).reduce((sum, node) => sum + lvSumTotal(node.items || []), 0);
}

function lvTreeHours(nodes) {
  return flattenLvTree(nodes).reduce(
    (sum, node) => sum + (node.items || []).reduce((s, it) => s + (Number(it.hours) || 0), 0),
    0
  );
}

// Beschriftung einer Bautagebuch-Zuordnung (LV-Position, Vertragsarbeit ohne LV oder nicht vertraglich)
function allocationBadgeLabel(a) {
  if (a.kind !== 'lv') return 'Nicht vertraglich';
  return a.lv_item_id || a.position_no || a.position_title ? 'LV-Position' : 'Vertragsarbeit';
}

function allocationText(a) {
  if (a.kind === 'lv') {
    const lvRef = [a.position_no, a.position_title].filter(Boolean).join(' · ');
    return lvRef || a.description || 'Vertragsarbeit';
  }
  return a.description || 'Nicht vertraglich';
}

const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const DELIVERY_FILE_TYPES = [...PHOTO_TYPES, 'application/pdf'];
// Bauakte (alle Kategorien): PDF, Bilder sowie Word/Excel/PowerPoint und DWG
const PLAN_FILE_TYPES = [
  ...DELIVERY_FILE_TYPES,
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/vnd.dwg',
];
const PLAN_FILE_ACCEPT =
  'image/jpeg,image/png,image/webp,application/pdf,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.dwg';
const PLAN_FILE_EXT_RE = /\.(pdf|jpe?g|png|webp|docx?|xlsx?|pptx?|dwg)$/i;

// Bauakte: Kategorien für die hochgeladenen Dateien. Lieferscheine liegen in einer eigenen Tabelle,
// die übrigen Kategorien werden als project_files.kind (API: category) gespeichert.
const DOCUMENT_FILE_KINDS = ['plan', 'schriftverkehr', 'dokumentation'];
const BAUAKTE_CATEGORIES = [
  { key: 'lieferscheine', label: 'Lieferscheine' },
  { key: 'bild', label: 'Bilder' },
  { key: 'aufmass', label: 'Aufmaße' },
  { key: 'plan', label: 'Pläne und Dateien' },
  { key: 'schriftverkehr', label: 'Schriftverkehr' },
  { key: 'dokumentation', label: 'Dokumentation' },
];
// Kategorien, die im Dialog „Datei hinzufügen“ gewählt werden können (Lieferscheine + Datei-Kategorien)
const BAUAKTE_UPLOAD_KINDS = BAUAKTE_CATEGORIES.map((c) => c.key);

function isDocumentFileKind(kind) {
  return DOCUMENT_FILE_KINDS.includes(kind);
}

function fileCategoryLabel(kind) {
  return BAUAKTE_CATEGORIES.find((c) => c.key === kind)?.label || 'Datei';
}

function isPdfNote(note) {
  if (note?.mime_type) return note.mime_type === 'application/pdf';
  return /\.pdf$/i.test(String(note?.filename || ''));
}

// Link auf die Datei eines Material-Lieferscheins (aus Lager → PDF, Bilder → Anzeige, sonst Datei)
function deliveryNoteHref(item) {
  const base = `/api/delivery-notes/${item.delivery_note_id}`;
  if (item.delivery_note_kind === 'stock') return `${base}/pdf`;
  if (item.delivery_note_kind === 'image') return `${base}/image`;
  return `${base}/file`;
}

function deliveryNoteLinkLabel(kind) {
  if (kind === 'stock' || kind === 'pdf') return 'PDF';
  if (kind === 'image') return 'Ansehen';
  return 'Datei';
}

function fileKindNoun(kind) {
  return kind === 'bild' ? 'Bild' : kind === 'aufmass' ? 'Aufmaß' : kind === 'plan' ? 'Datei' : 'Dokument';
}

// Drag & Drop / Mehrfachauswahl in der Bauakte: höchstens so viele Dateien auf einmal
const MAX_BAUAKTE_FILES = 20;
const PHOTO_EXT_RE = /\.(jpe?g|png|webp)$/i;

// Erlaubte Dateitypen in der Bauakte (in allen Kategorien gleich):
// PDF, Bilder (JPG/PNG/WebP), Word, Excel, PowerPoint und DWG – geprüft über MIME-Typ oder Dateiendung.
const BAUAKTE_TYPES_LABEL = 'PDF, JPG, PNG, WebP, Word, Excel, PowerPoint oder DWG';

function fileFitsCategory(file) {
  const name = String(file?.name || '');
  const type = String(file?.type || '');
  return PLAN_FILE_TYPES.includes(type) || PLAN_FILE_EXT_RE.test(name);
}

function unsupportedFilesMessage(count, firstName = '') {
  return count === 1
    ? `„${firstName}“ wird nicht unterstützt (erlaubt: ${BAUAKTE_TYPES_LABEL}) und wurde nicht übernommen.`
    : `${count} Dateien werden nicht unterstützt (erlaubt: ${BAUAKTE_TYPES_LABEL}) und wurden nicht übernommen.`;
}

// Datei als Data-URL einlesen (für Upload und Vorschau)
function readUploadFile(file, { isPdf = false, isImage = false } = {}) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({
        name: file.name || (isPdf ? 'dokument.pdf' : isImage ? 'bild.jpg' : 'datei'),
        size: file.size || 0,
        type: file.type || '',
        dataUrl: String(reader.result),
        isPdf,
        isImage,
      });
    reader.onerror = () => reject(new Error(`„${file.name || 'Datei'}“ konnte nicht gelesen werden.`));
    reader.readAsDataURL(file);
  });
}

function prepareProjectFileItem(file) {
  const name = String(file?.name || '');
  const type = String(file?.type || '');
  const pdf = type === 'application/pdf' || /\.pdf$/i.test(name);
  const image = !pdf && (PHOTO_TYPES.includes(type) || PHOTO_EXT_RE.test(name));
  return readUploadFile(file, { isPdf: pdf, isImage: image });
}

// Automatische Kategorie-Vorauswahl beim Ablegen in „Alle“: nur Bilder → Bilder, sonst Dokumentation
function guessBauakteCategory(files) {
  if (files.length > 0 && files.every((f) => fileFitsCategory(f) && f.type && PHOTO_TYPES.includes(f.type))) return 'bild';
  if (files.length > 0 && files.every((f) => fileFitsCategory(f) && PHOTO_EXT_RE.test(String(f.name || '')))) return 'bild';
  return 'dokumentation';
}

// Datei-Vorschau in Upload-Dialogen (einzelne oder mehrere Dateien)
function PickedFileRow({ file, onRemove, disabled }) {
  const meta = [
    file.isPdf
      ? 'PDF'
      : file.isImage
        ? 'Bild'
        : fileExtLabel(file.name)
          ? `${fileExtLabel(file.name)}-Datei`
          : 'Dokument',
    fmtSize(file.size),
  ].join(' · ');
  return (
    <div className="dn-picked">
      {file.isImage ? (
        <img src={file.dataUrl} alt={`Vorschau ${file.name}`} />
      ) : (
        <span className="dn-picked-doc" aria-hidden="true">
          <FileText size={36} />
        </span>
      )}
      <div className="dn-picked-info">
        <strong>{file.name}</strong>
        <span className="cell-sub">{meta}</span>
        <button type="button" className="link-btn" onClick={onRemove} disabled={disabled}>
          Entfernen
        </button>
      </div>
    </div>
  );
}

function fileExtLabel(name) {
  const m = String(name || '').match(/\.([a-z0-9]+)$/i);
  return m ? m[1].toUpperCase() : '';
}

// GPS-Koordinaten eines Bildes als lesbarer Text (z. B. „52,120094° N · 9,351578° O“); null wenn keine vorhanden
function fmtGps(file) {
  if (file?.latitude === null || file?.latitude === undefined || file?.longitude === null || file?.longitude === undefined) {
    return null;
  }
  const lat = Number(file.latitude);
  const lon = Number(file.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const fmt = (v) => Math.abs(v).toLocaleString('de-DE', { minimumFractionDigits: 5, maximumFractionDigits: 6 });
  return `${fmt(lat)}° ${lat >= 0 ? 'N' : 'S'} · ${fmt(lon)}° ${lon >= 0 ? 'O' : 'W'}`;
}

function gpsMapUrl(file) {
  return `https://www.openstreetmap.org/?mlat=${file.latitude}&mlon=${file.longitude}#map=17/${file.latitude}/${file.longitude}`;
}

const ORIGIN_META = {
  vom_lager: { label: 'Vom Lager', tone: 'blue' },
  zum_lager: { label: 'Zum Lager', tone: 'amber' },
  lieferant: { label: 'Lieferant', tone: 'green' },
};

function fmtSize(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

function fmtDateTime(value) {
  const d = new Date(value);
  if (!value || Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

function noteNumber(id) {
  return `LS-${String(id).padStart(4, '0')}`;
}

// Datum eines Zeitstempels in deutscher Zeit als 'YYYY-MM-DD' (passend zu Backend/PDF)
function berlinISODate(value) {
  const d = new Date(value);
  if (!value || Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

// Einklappbare Bereiche auf der Projektseite: standardmäßig eingeklappt; per Deep-Link (z. B. aus der
// unteren Navigationsleiste) kann ein Bereich direkt geöffnet und in den Blick gescrollt werden.
function CollapsibleCard({ section, icon, title, summary, actions, children, initialOpen = false }) {
  const [open, setOpen] = useState(initialOpen);
  const sectionRef = useRef(null);
  const bodyId = `pd-section-${section}`;

  useEffect(() => {
    if (!initialOpen) return undefined;
    const timer = setTimeout(() => {
      sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 220);
    return () => clearTimeout(timer);
  }, [initialOpen]);

  function toggle() {
    setOpen((prev) => !prev);
  }

  return (
    <section ref={sectionRef} className={`card pd-section ${open ? '' : 'is-collapsed'}`} data-section={section}>
      <div className="card-head card-head-wrap pd-section-head">
        <button
          type="button"
          className="pd-section-toggle"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={bodyId}
          title={open ? `${title} einklappen` : `${title} ausklappen`}
        >
          <span className="pd-section-chevron" aria-hidden="true">
            <ChevronDown size={18} />
          </span>
          <span className="pd-section-heading">
            <span className="pd-section-title with-icon">
              {icon} {title}
            </span>
            {summary ? <span className="pd-section-summary">{summary}</span> : null}
          </span>
        </button>
        {actions ? <div className="card-head-actions">{actions}</div> : null}
      </div>
      {open && (
        <div id={bodyId} className="pd-section-body">
          {children}
        </div>
      )}
    </section>
  );
}

// Zusammenfassung des Baustellen-Cockpits für die eingeklappte Kartenzeile
function cockpitSummary(cockpit) {
  if (!cockpit) return 'Soll/Ist-Stunden, Kosten und Deckungsbeitrag auf einen Blick';
  const parts = [];
  if (cockpit.result) {
    parts.push(
      <span key="db">
        {cockpit.result.is_deckungsbeitrag ? 'DB' : 'Ergebnis'} <strong>{fmtEuro(cockpit.result.db)}</strong>
        {cockpit.result.db_pct !== null ? ` (${fmtNum(cockpit.result.db_pct, 0)} %)` : ''}
      </span>
    );
  }
  if (cockpit.hours.planned > 0 || cockpit.hours.actual_contract > 0) {
    parts.push(
      <span key="h">
        Stunden{' '}
        <strong>
          {fmtNum(cockpit.hours.actual_contract, 2)} / {fmtNum(cockpit.hours.planned, 2)} h
        </strong>
      </span>
    );
  }
  if (cockpit.position_summary.over > 0) {
    parts.push(
      <span key="over" className="bc-neg">
        {cockpit.position_summary.over} {cockpit.position_summary.over === 1 ? 'Position' : 'Positionen'} über Soll
      </span>
    );
  }
  if (!parts.length) return 'Soll/Ist-Stunden, Kosten und Deckungsbeitrag auf einen Blick';
  return parts.map((part, i) => (
    <span key={i}>
      {i > 0 ? ' · ' : null}
      {part}
    </span>
  ));
}

// Schalter für die Rapport-Kennzeichnung (Materialliste / Geräteliste)
function RapportSwitch({ checked, busy, onChange, label }) {
  return (
    <label
      className={`rapport-switch ${checked ? 'is-on' : ''} ${busy ? 'is-busy' : ''}`}
      title={checked ? 'Rapportleistung – zum Aufheben klicken' : 'Als Rapportleistung kennzeichnen'}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={busy}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={label}
      />
      <span className="rapport-switch-track" aria-hidden="true">
        <span className="rapport-switch-thumb" />
      </span>
      <span className="rapport-switch-text">{checked ? 'Rapport' : '–'}</span>
    </label>
  );
}

// Ein Tag im Bautagebuch – einklappbar; der Zustand bleibt je Projekt und Tag im Browser gespeichert.
function readBtDayOpen(projectId, date) {
  try {
    const value = localStorage.getItem(`gm-bt-day-${projectId}-${date}`);
    return value === null ? true : value === '1';
  } catch {
    return true;
  }
}

function BautagebuchDay({ projectId, day, hasRapport, canPlan, onAssign, onEdit, onDelete, onNotesSaved, onReview }) {
  const [open, setOpen] = useState(() => readBtDayOpen(projectId, day.date));
  const hasNotes = Boolean(day.behinderungen || day.anordnungen || day.bemerkungen);
  const reviewStatus = day.review_status || 'offen';
  const locked = reviewStatus === 'genehmigt';

  function toggle() {
    setOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(`gm-bt-day-${projectId}-${day.date}`, next ? '1' : '0');
      } catch {
        // localStorage nicht verfügbar – Zustand gilt dann nur für die aktuelle Ansicht
      }
      return next;
    });
  }

  const stateClass = day.complete ? 'is-complete' : day.over_hours > 0 ? 'is-over' : 'is-open';

  return (
    <section className={`bt-day ${stateClass} ${open ? '' : 'is-collapsed'}`}>
      <div className="bt-day-head">
        <button
          type="button"
          className="bt-day-toggle"
          onClick={toggle}
          aria-expanded={open}
          aria-controls={`bt-day-${day.date}`}
          title={open ? 'Tag einklappen' : 'Tag ausklappen'}
        >
          <span className="bt-day-chevron" aria-hidden="true">
            <ChevronDown size={16} />
          </span>
          <span className="bt-day-title">
            <strong>{fmtDateLong(day.date)}</strong>
            {day.complete ? (
              <span className="badge badge-green">
                <span className="badge-dot" />
                Vollständig verteilt
              </span>
            ) : day.over_hours > 0 ? (
              <span className="badge badge-red">
                <span className="badge-dot" />
                {fmtNum(day.over_hours, 2)} h überverteilt
              </span>
            ) : day.recorded_hours > 0 ? (
              <span className="badge badge-amber">
                <span className="badge-dot" />
                {fmtNum(day.open_hours, 2)} h offen
              </span>
            ) : (
              <span className="badge badge-gray">
                <span className="badge-dot" />
                Keine erfassten Stunden
              </span>
            )}
            {reviewStatus === 'genehmigt' ? (
              <span
                className="badge badge-green"
                title={`Genehmigt${day.reviewed_by_name ? ` von ${day.reviewed_by_name}` : ''}${day.reviewed_at ? ` am ${fmtDateTime(day.reviewed_at)}` : ''}`}
              >
                <span className="badge-dot" />
                Genehmigt
              </span>
            ) : reviewStatus === 'abgelehnt' ? (
              <span className="badge badge-red" title={day.review_note ? `Begründung: ${day.review_note}` : 'Abgelehnt'}>
                <span className="badge-dot" />
                Abgelehnt
              </span>
            ) : (
              <span className="badge badge-gray" title="Noch nicht geprüft">
                <span className="badge-dot" />
                Ungeprüft
              </span>
            )}
          </span>
        </button>
        <div className="bt-day-actions">
          {locked && (
            <a
              className="btn btn-sm btn-ghost"
              href={`/api/projects/${projectId}/bautagebuch-pdf?date=${day.date}`}
              title="Bautagebuch dieses Tages als PDF exportieren (genehmigter Tag: Wetter, Mitarbeiter, ausgeführte Arbeiten, Material, Maschineneinsatz, Eintragungen)"
            >
              <Download size={14} /> Bautagebuch-PDF
            </a>
          )}
          {hasRapport && (
            <a
              className="btn btn-sm btn-ghost"
              href={`/api/projects/${projectId}/rapport-pdf?date=${day.date}`}
              title="Rapport dieses Tages als PDF exportieren (Rapportstunden, Rapport-Material und Rapport-Geräte dieses Tages)"
            >
              <Download size={14} /> Rapport-PDF
            </a>
          )}
          {!locked && day.recorded_hours > 0 && day.open_hours > 0 && day.over_hours === 0 && (
            <button type="button" className="btn btn-sm btn-primary" onClick={onAssign}>
              <Plus size={14} /> Zeit zuordnen
            </button>
          )}
        </div>
      </div>

      {open && (
        <div id={`bt-day-${day.date}`} className="bt-day-body">
          <div className="bt-day-meta">
            <span>
              <strong>{fmtNum(day.recorded_hours, 2)} h</strong> erfasst (alle Mitarbeiter)
            </span>
            <span>
              <strong>{fmtNum(day.allocated_hours, 2)} h</strong> verteilt
            </span>
            {day.rapport_hours > 0 && (
              <span>
                <strong>{fmtNum(day.rapport_hours, 2)} h</strong> Rapportstunden
              </span>
            )}
            {day.open_hours > 0 && (
              <span className="bt-open">
                <strong>{fmtNum(day.open_hours, 2)} h</strong> noch offen
              </span>
            )}
            {day.over_hours > 0 && (
              <span className="bt-over">
                <strong>{fmtNum(day.over_hours, 2)} h</strong> überverteilt
              </span>
            )}
          </div>

          {day.entries.length > 0 && (
            <div className="bt-entries">
              {day.entries.map((entry) => (
                <span
                  key={entry.id}
                  className="bt-entry-chip"
                  title={`${entry.activity || 'Zeit'}${entry.start_time ? ` · ${entry.start_time}–${entry.end_time}` : ''} · ${entry.user_name}`}
                >
                  <span className="bt-dot" style={{ background: entry.user_color || '#2f855a' }} />
                  {entry.user_name}: <strong>{fmtNum(entry.hours, 2)} h</strong>
                  {entry.start_time && ` (${entry.start_time}–${entry.end_time})`}
                </span>
              ))}
            </div>
          )}

          {day.allocations.length === 0 ? (
            <p className="muted bt-empty">
              Noch keine Zuordnungen – es sind {fmtNum(day.recorded_hours, 2)} h zu verteilen.
              {locked ? ' Der Tag ist genehmigt und gesperrt.' : ''}
            </p>
          ) : (
            <div className="table-wrap">
              <table className="table bt-table">
                <thead>
                  <tr>
                    <th>Art</th>
                    <th>Position / Beschreibung</th>
                    <th className="num">Stunden</th>
                    <th>Rapport</th>
                    {!locked && <th className="actions-col">Aktionen</th>}
                  </tr>
                </thead>
                <tbody>
                  {day.allocations.map((a) => (
                    <tr key={a.id}>
                      <td className="nowrap">
                        <span className={`badge badge-${a.kind === 'lv' ? 'blue' : 'amber'}`}>
                          <span className="badge-dot" />
                          {allocationBadgeLabel(a)}
                        </span>
                      </td>
                      <td>
                        <span className="cell-activity">{allocationText(a)}</span>
                        {a.created_by_name && <span className="cell-sub cell-block">von {a.created_by_name}</span>}
                      </td>
                      <td className="num nowrap">
                        <strong>{fmtNum(a.hours, 2)} h</strong>
                      </td>
                      <td className="nowrap">
                        {a.is_rapport ? (
                          <span className="badge badge-amber">
                            <span className="badge-dot" />
                            Rapport
                          </span>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                      {!locked && (
                        <td className="actions-col">
                          <div className="row-actions">
                            <button
                              type="button"
                              className="icon-btn"
                              title="Zuordnung bearbeiten"
                              onClick={() => onEdit(a)}
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn icon-btn-danger"
                              title="Zuordnung löschen"
                              onClick={() => onDelete(a)}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="bt-notes">
            <div className="bt-notes-head">
              <span className="bt-notes-title">Behinderungen, Anordnungen &amp; Bemerkungen</span>
            </div>
            {locked ? (
              hasNotes ? (
                <dl className="bt-notes-list">
                  <div>
                    <dt>Behinderungen / Bedenken</dt>
                    <dd>{day.behinderungen || <span className="muted">–</span>}</dd>
                  </div>
                  <div>
                    <dt>Anordnungen durch den Auftraggeber</dt>
                    <dd>{day.anordnungen || <span className="muted">–</span>}</dd>
                  </div>
                  <div>
                    <dt>Bemerkungen</dt>
                    <dd>{day.bemerkungen || <span className="muted">–</span>}</dd>
                  </div>
                </dl>
              ) : (
                <p className="muted bt-notes-empty">
                  Noch keine Eintragungen zu Behinderungen/Bedenken, Anordnungen oder Bemerkungen.
                </p>
              )
            ) : (
              <BautagebuchNotesForm projectId={projectId} day={day} onSaved={onNotesSaved} />
            )}
          </div>

          <div className={`bt-review is-${reviewStatus}`}>
            <div className="bt-review-info">
              <span className="bt-review-title">Prüfung &amp; Genehmigung</span>
              {reviewStatus === 'genehmigt' ? (
                <span>
                  Genehmigt von <strong>{day.reviewed_by_name || '–'}</strong>
                  {day.reviewed_at ? ` am ${fmtDateTime(day.reviewed_at)}` : ''}
                  {day.review_note ? ` · Vermerk: ${day.review_note}` : ''}. Der Tag ist gesperrt – Änderungen erst nach
                  dem Zurücknehmen der Genehmigung.
                </span>
              ) : reviewStatus === 'abgelehnt' ? (
                <span>
                  Abgelehnt von <strong>{day.reviewed_by_name || '–'}</strong>
                  {day.reviewed_at ? ` am ${fmtDateTime(day.reviewed_at)}` : ''}
                  {day.review_note ? ` · Begründung: ${day.review_note}` : ''}. Der Tag kann überarbeitet werden und gilt
                  danach wieder als ungeprüft. Das Bautagebuch-PDF ist erst nach der Genehmigung verfügbar.
                </span>
              ) : (
                <span>
                  Noch nicht geprüft – ein Bauleiter oder Administrator muss diesen Tag prüfen und genehmigen. Das
                  Bautagebuch-PDF ist erst nach der Genehmigung verfügbar.
                </span>
              )}
            </div>
            {canPlan && (
              <div className="bt-review-actions">
                {reviewStatus === 'genehmigt' ? (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => onReview('revoke', day)}>
                    <RotateCcw size={14} /> Genehmigung zurücknehmen
                  </button>
                ) : (
                  <>
                    {reviewStatus === 'abgelehnt' && (
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => onReview('revoke', day)}>
                        <RotateCcw size={14} /> Zurücksetzen
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost btn-danger-text"
                      onClick={() => onReview('reject', day)}
                    >
                      <X size={14} /> Ablehnen
                    </button>
                    <button type="button" className="btn btn-sm btn-primary" onClick={() => onReview('approve', day)}>
                      <Check size={14} /> Genehmigen
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function LvTitleModal({ projectId, title, defaultParentId = '', titles, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(title);
  const [form, setForm] = useState(() => ({
    title_no: title?.title_no || '',
    name: title?.name || '',
    kind: title?.kind || (defaultParentId ? 'untertitel' : 'titel'),
    parent_id: title ? title.parent_id ?? '' : defaultParentId || '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  // Übergeordnete Titel zur Auswahl (nicht sich selbst oder eigene Untertitel)
  const excluded = useMemo(() => {
    const ids = new Set();
    if (title) {
      ids.add(title.id);
      for (const node of flattenLvTree(title.children || [])) ids.add(node.id);
    }
    return ids;
  }, [title]);
  const parentOptions = useMemo(
    () => flattenLvTree(titles || []).filter((node) => !excluded.has(node.id)),
    [titles, excluded]
  );

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Bitte eine Titelbezeichnung angeben.');
    setBusy(true);
    try {
      const body = {
        project_id: projectId,
        title_no: form.title_no,
        name: form.name,
        kind: form.kind,
        parent_id: form.parent_id ? Number(form.parent_id) : null,
      };
      if (isEdit) {
        await api(`/lv/titles/${title.id}`, { method: 'PUT', body });
        toast('Titel wurde aktualisiert.');
      } else {
        await api('/lv/titles', { method: 'POST', body });
        toast('Titel wurde angelegt.');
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
      title={isEdit ? 'Titel bearbeiten' : form.parent_id ? 'Untertitel anlegen' : 'Neuer Titel'}
      subtitle="Gliederungsebene im Leistungsverzeichnis (Los / Titel / Untertitel)"
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Nummer / OZ" hint="optional, z. B. 01 oder 01.02">
            <input value={form.title_no} onChange={set('title_no')} placeholder="z. B. 01" autoFocus />
          </Field>
          <Field label="Art" hint="GAEB-Gliederungsebene">
            <select value={form.kind} onChange={set('kind')}>
              {LV_KINDS.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Bezeichnung" required>
          <input value={form.name} onChange={set('name')} placeholder="z. B. Erdarbeiten" required />
        </Field>
        <Field
          label="Übergeordneter Titel"
          hint="Leer = oberste Ebene (z. B. Los oder Titel); Untertitel werden darunter eingeordnet."
        >
          <select value={form.parent_id} onChange={set('parent_id')}>
            <option value="">– oberste Ebene –</option>
            {parentOptions.map((node) => (
              <option key={node.id} value={node.id}>
                {'— '.repeat(node.depth)}
                {node.title_no ? `${node.title_no} ` : ''}
                {node.name}
              </option>
            ))}
          </select>
        </Field>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Titel anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function LvItemModal({ title, item, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(item);
  const [form, setForm] = useState(() => ({
    position_no: item?.position_no || '',
    short_text: item?.short_text || '',
    description: item?.description || '',
    quantity: item ? String(item.quantity) : '',
    unit: item?.unit || '',
    unit_price: item?.unit_price !== null && item?.unit_price !== undefined ? String(item.unit_price) : '',
    position_type: item?.position_type || 'normal',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.short_text.trim() && !form.description.trim()) {
      return setError('Bitte Kurz- oder Langtext angeben.');
    }
    const qty = form.quantity === '' ? 0 : Number(form.quantity);
    if (!Number.isFinite(qty) || qty < 0) return setError('Bitte eine gültige Menge angeben (0 oder größer).');
    let unitPrice = null;
    if (String(form.unit_price).trim() !== '') {
      unitPrice = Number(form.unit_price);
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        return setError('Bitte einen gültigen Einheitspreis angeben (0 oder größer).');
      }
    }
    setBusy(true);
    try {
      const body = {
        title_id: title.id,
        position_no: form.position_no,
        short_text: form.short_text,
        description: form.description,
        quantity: qty,
        unit: form.unit,
        unit_price: unitPrice,
        position_type: form.position_type,
      };
      if (isEdit) {
        await api(`/lv/items/${item.id}`, { method: 'PUT', body });
        toast('Position wurde aktualisiert.');
      } else {
        await api('/lv/items', { method: 'POST', body });
        toast('Position wurde angelegt.');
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
      title={isEdit ? 'Position bearbeiten' : 'Neue Position'}
      subtitle={`Titel ${title.title_no ? `${title.title_no} · ` : ''}${title.name}`}
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-3">
          <Field label="Pos. / OZ" hint="z. B. 01.02.0010">
            <input value={form.position_no} onChange={set('position_no')} placeholder="01.02.0010" autoFocus />
          </Field>
          <Field label="Menge">
            <input type="number" min="0" step="0.01" value={form.quantity} onChange={set('quantity')} placeholder="z. B. 250" />
          </Field>
          <Field label="Einheit">
            <input list="lv-units" value={form.unit} onChange={set('unit')} placeholder="z. B. m³" />
            <datalist id="lv-units">
              {LV_UNITS.map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
        </div>
        <div className="form-grid form-grid-2">
          <Field label="Positionsart" hint="GAEB-Positionsart">
            <select value={form.position_type} onChange={set('position_type')}>
              <option value="normal">Normalposition</option>
              <option value="bedarf">Bedarfs-/Eventualposition</option>
              <option value="wahl">Wahl-/Alternativposition</option>
              <option value="zulage">Zulageposition</option>
            </select>
          </Field>
          <Field label="Einheitspreis (€)" hint="optional – Gesamtpreis = Menge × Einheitspreis">
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.unit_price}
              onChange={set('unit_price')}
              placeholder="z. B. 12,50"
            />
          </Field>
        </div>
        <Field label="Kurztext" hint="optional – kurze Bezeichnung der Leistung (GAEB-Kurztext)">
          <input
            value={form.short_text}
            onChange={set('short_text')}
            placeholder="z. B. Oberboden abtragen"
          />
        </Field>
        <Field label="Langtext / Beschreibung" hint="Kurz- und/oder Langtext – mindestens eines angeben">
          <textarea
            rows={4}
            value={form.description}
            onChange={set('description')}
            placeholder="Ausführliche Leistungsbeschreibung (GAEB-Langtext)"
          />
        </Field>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Position anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function LvHeaderModal({ projectId, header, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(() => ({
    project_name: header?.project_name || '',
    client: header?.client || '',
    bidder: header?.bidder || '',
    tender_number: header?.tender_number || '',
    phase: header?.phase || '',
    currency: header?.currency || 'EUR',
    tax_rate: header?.tax_rate !== null && header?.tax_rate !== undefined ? String(header.tax_rate) : '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    let taxRate = null;
    if (String(form.tax_rate).trim() !== '') {
      taxRate = Number(form.tax_rate);
      if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
        return setError('Der Steuersatz muss zwischen 0 und 100 liegen.');
      }
    }
    setBusy(true);
    try {
      await api('/lv/header', {
        method: 'PUT',
        body: {
          project_id: projectId,
          project_name: form.project_name,
          client: form.client,
          bidder: form.bidder,
          tender_number: form.tender_number,
          phase: form.phase,
          currency: form.currency || 'EUR',
          tax_rate: taxRate,
        },
      });
      toast('LV-Kopfdaten wurden gespeichert.');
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
      title="Projekt- & Vergabekopf bearbeiten"
      subtitle="Metadaten des Leistungsverzeichnisses (GAEB-Kopfdaten)"
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <div className="form-grid form-grid-2">
          <Field label="Bauvorhaben">
            <input value={form.project_name} onChange={set('project_name')} placeholder="z. B. Neubau Sportheim" autoFocus />
          </Field>
          <Field label="Vergabenummer">
            <input value={form.tender_number} onChange={set('tender_number')} placeholder="z. B. 2026-014" />
          </Field>
          <Field label="Auftraggeber">
            <input value={form.client} onChange={set('client')} placeholder="z. B. Stadtwerke Aerzen" />
          </Field>
          <Field label="Bieter / Auftragnehmer">
            <input value={form.bidder} onChange={set('bidder')} placeholder="z. B. GaLaBau Abel GmbH" />
          </Field>
          <Field label="Phase (DA)" hint="GAEB-Datenaustauschphase">
            <select value={form.phase} onChange={set('phase')}>
              <option value="">– keine Angabe –</option>
              {LV_PHASES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Währung" hint="z. B. EUR">
            <input value={form.currency} onChange={set('currency')} placeholder="EUR" maxLength={10} />
          </Field>
          <Field label="USt-Satz (%)" hint="z. B. 19 – optional">
            <input
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={form.tax_rate}
              onChange={set('tax_rate')}
              placeholder="z. B. 19"
            />
          </Field>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : 'Kopfdaten speichern'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function LvTitleNode({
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
            <table className="table lv-table">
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
                          {it.unit_price !== null && it.unit_price !== undefined ? (
                            fmtEuroUnit(it.unit_price)
                          ) : (
                            <span className="muted">–</span>
                          )}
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

function lvPositionsForSelect(titles) {
  const out = [];
  for (const node of flattenLvTree(titles || [])) {
    for (const item of node.items || []) {
      out.push({
        id: item.id,
        position_no: item.position_no || '',
        label: item.short_text || (item.description || '').split('\n')[0] || 'Position',
        section: `${node.title_no ? `${node.title_no} ` : ''}${node.name}`,
        description: item.description || '',
      });
    }
  }
  return out;
}

function BautagebuchRejectModal({ projectId, day, onClose, onSaved }) {
  const toast = useToast();
  const [note, setNote] = useState(day.review_status === 'abgelehnt' ? day.review_note || '' : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (note.trim().length > 2000) return setError('Die Begründung ist zu lang (max. 2.000 Zeichen).');
    setBusy(true);
    try {
      await api('/bautagebuch/review', {
        method: 'POST',
        body: { project_id: projectId, date: day.date, decision: 'abgelehnt', review_note: note },
      });
      toast('Bautagebuch-Tag wurde abgelehnt.');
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
      title="Bautagebuch-Tag ablehnen"
      subtitle={fmtDateLong(day.date)}
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <Field label="Begründung / Hinweis" hint="optional – wird beim Tag und im Bautagebuch-PDF angezeigt">
          <textarea
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="z. B. Zuordnung der Stunden unvollständig, bitte Ergänzung …"
          />
        </Field>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary btn-danger" disabled={busy}>
            {busy ? 'Speichern …' : 'Ablehnen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Inline-Eingabe für Behinderungen/Bedenken, Anordnungen und Bemerkungen je Bautagebuch-Tag –
// Layout und Texte wie in der früheren mobilen Bautagebuch-Eingabe.
function BautagebuchNotesForm({ projectId, day, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(() => ({
    behinderungen: day.behinderungen || '',
    anordnungen: day.anordnungen || '',
    bemerkungen: day.bemerkungen || '',
  }));
  const [meta, setMeta] = useState(() =>
    day.notes_updated_at ? { updated_at: day.notes_updated_at, updated_by_name: day.notes_updated_by_name } : null
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (Object.values(form).some((v) => v.trim().length > 5000)) {
      return setError('Eine Eintragung ist zu lang (max. 5.000 Zeichen).');
    }
    setBusy(true);
    try {
      const res = await api('/bautagebuch/notes', {
        method: 'PUT',
        body: { project_id: projectId, date: day.date, ...form },
      });
      const n = res.notes || {};
      setMeta({ updated_at: n.updated_at, updated_by_name: n.updated_by_name });
      toast('Bautagebuch-Eintragungen wurden gespeichert.');
      onSaved?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="form bt-notes-form">
      <Field label="Behinderungen / Bedenken">
        <textarea
          rows={3}
          value={form.behinderungen}
          onChange={set('behinderungen')}
          placeholder="z. B. Regen, Lieferverzug, Zufahrt blockiert"
        />
      </Field>
      <Field label="Anordnungen durch den Auftraggeber">
        <textarea
          rows={3}
          value={form.anordnungen}
          onChange={set('anordnungen')}
          placeholder="z. B. zusätzliche Pflanzfläche"
        />
      </Field>
      <Field label="Bemerkungen">
        <textarea
          rows={3}
          value={form.bemerkungen}
          onChange={set('bemerkungen')}
          placeholder="z. B. Besprechung mit Bauherr"
        />
      </Field>
      {meta?.updated_at && (
        <p className="cell-sub bt-notes-meta">
          Zuletzt gespeichert: {fmtDateTime(meta.updated_at)}
          {meta.updated_by_name ? ` · ${meta.updated_by_name}` : ''}
        </p>
      )}
      {error && <div className="alert alert-error">{error}</div>}
      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          <Save size={16} /> {busy ? 'Speichern …' : 'Eintragungen speichern'}
        </button>
      </div>
    </form>
  );
}

function BautagebuchModal({ projectId, day, allocation, lvTitles, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(allocation);
  const options = useMemo(() => lvPositionsForSelect(lvTitles), [lvTitles]);
  const ownHours = allocation ? Number(allocation.hours) || 0 : 0;
  const available = Math.round((Number(day.open_hours || 0) + ownHours) * 100) / 100;
  const [form, setForm] = useState(() => ({
    kind: allocation?.kind || 'lv',
    lv_item_id: allocation
      ? allocation.lv_item_id
        ? String(allocation.lv_item_id)
        : ''
      : options[0]
        ? String(options[0].id)
        : '',
    description:
      allocation && (allocation.kind === 'nicht_vertraglich' || !allocation.lv_item_id) ? allocation.description || '' : '',
    hours: allocation ? String(allocation.hours) : day.open_hours > 0 ? String(day.open_hours) : '',
    is_rapport: Boolean(allocation?.is_rapport),
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const selected = options.find((o) => String(o.id) === String(form.lv_item_id)) || null;
  const lvUsesPosition = form.kind === 'lv' && Boolean(selected);
  const needsDescription = form.kind === 'nicht_vertraglich' || (form.kind === 'lv' && !lvUsesPosition);

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (form.kind === 'lv' && options.length > 0 && form.lv_item_id && !selected) {
      return setError('Bitte eine gültige LV-Position auswählen.');
    }
    if (needsDescription && !form.description.trim()) {
      return setError(
        form.kind === 'lv' ? 'Bitte die Tätigkeiten beschreiben.' : 'Bitte die nicht vertragliche Arbeit beschreiben.'
      );
    }
    const h = Number(form.hours);
    if (!Number.isFinite(h) || h <= 0) return setError('Bitte eine Stundenzahl größer als 0 angeben.');
    if (h > 24) return setError('Bitte höchstens 24 Stunden pro Zuordnung angeben.');
    if (Math.round(h * 100) > Math.round(available * 100)) {
      return setError(
        `An diesem Tag sind nur noch ${fmtNum(available, 2)} h verfügbar (erfasst: ${fmtNum(day.recorded_hours, 2)} h).`
      );
    }
    setBusy(true);
    try {
      const body = {
        project_id: projectId,
        date: day.date,
        kind: form.kind,
        lv_item_id: lvUsesPosition ? Number(form.lv_item_id) : null,
        description: needsDescription ? form.description.trim() : '',
        hours: h,
        is_rapport: form.is_rapport,
      };
      if (isEdit) {
        await api(`/bautagebuch/${allocation.id}`, { method: 'PUT', body });
        toast('Zuordnung wurde aktualisiert.');
      } else {
        await api('/bautagebuch', { method: 'POST', body });
        toast('Zeit wurde zugeordnet.');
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
      title={isEdit ? 'Zuordnung bearbeiten' : 'Zeit zuordnen'}
      subtitle={`${fmtDateLong(day.date)} · ${fmtNum(day.recorded_hours, 2)} h erfasst (alle Mitarbeiter) · ${fmtNum(available, 2)} h verfügbar`}
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <Field
          label="Art"
          hint={
            form.kind === 'lv'
              ? options.length === 0
                ? 'Ausgeführte Vertragsarbeit – kein Leistungsverzeichnis hinterlegt, bitte die Tätigkeiten beschreiben.'
                : 'Ausgeführte Vertragsarbeit – Zuordnung zu einer LV-Position oder ohne LV-Position die Tätigkeiten beschreiben.'
              : 'Nicht vertragliche Arbeit – Position selbst beschreiben und die erfasste Zeit zuordnen.'
          }
        >
          <select value={form.kind} onChange={set('kind')}>
            <option value="lv">Vertragliche Arbeiten</option>
            <option value="nicht_vertraglich">Nicht vertragliche Arbeit</option>
          </select>
        </Field>

        {form.kind === 'lv' ? (
          <>
            {options.length > 0 && (
              <Field label="LV-Position" hint="Optional – leer lassen, um die Tätigkeit frei zu beschreiben">
                <select value={form.lv_item_id} onChange={set('lv_item_id')}>
                  <option value="">– ohne LV-Position (Tätigkeiten beschreiben) –</option>
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.position_no ? `${o.position_no} · ` : ''}
                      {o.label} – {o.section}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {selected && (
              <div className="dn-existing">
                <FileText size={15} />
                <span>
                  {selected.position_no ? `${selected.position_no} · ` : ''}
                  {selected.label}
                </span>
              </div>
            )}
            {options.length > 0 && !selected && (
              <Field label="Tätigkeiten" required hint="Beschreibung der ausgeführten Tätigkeiten">
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={set('description')}
                  placeholder="z. B. Pflasterarbeiten am Eingang"
                  required
                />
              </Field>
            )}
            {options.length === 0 && (
              <Field
                label="Tätigkeiten"
                required
                hint="Kein Leistungsverzeichnis hinterlegt – bitte die ausgeführten Tätigkeiten beschreiben"
              >
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={set('description')}
                  placeholder="z. B. Pflasterarbeiten am Eingang"
                  required
                />
              </Field>
            )}
          </>
        ) : (
          <Field label="Beschreibung der Arbeit" required hint="Eigene Position für die nicht vertragliche Arbeit">
            <textarea
              rows={3}
              value={form.description}
              onChange={set('description')}
              placeholder="z. B. Zusätzliche Pflasterarbeiten am Eingang"
              required
            />
          </Field>
        )}

        <div className="form-grid form-grid-2">
          <Field label="Stunden" required hint={`Noch offen: ${fmtNum(day.open_hours, 2)} h`}>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={form.hours}
              onChange={set('hours')}
              placeholder="z. B. 4"
              required
            />
          </Field>
          <div className="field">
            <span className="field-label">Rapportstunden</span>
            <label className="checkline checkline-box">
              <input
                type="checkbox"
                checked={form.is_rapport}
                onChange={(e) => setForm((f) => ({ ...f, is_rapport: e.target.checked }))}
              />
              <span>Als Rapportstunden kennzeichnen</span>
            </label>
          </div>
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Zeit zuordnen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

const GAEB_MAX_BYTES = 10 * 1024 * 1024;
const GAEB_EXTENSIONS = [
  'x81', 'x82', 'x83', 'x84', 'x85', 'x86', 'x87', 'x88', 'x89', 'xml',
  'd81', 'd82', 'd83', 'd84', 'd85', 'd86', 'd87', 'd88', 'd89',
  'p81', 'p82', 'p83', 'p84', 'p85', 'p86', 'p87', 'p88', 'p89',
];
const GAEB_ACCEPT =
  '.xml,' +
  [81, 82, 83, 84, 85, 86, 87, 88, 89].flatMap((n) => [`.x${n}`, `.d${n}`, `.p${n}`]).join(',') +
  ',text/xml,application/xml';

function LvGaebImportModal({ project, existingTitles, existingPositions, onClose, onSaved }) {
  const toast = useToast();
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [mode, setMode] = useState('append');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function onFile(e) {
    setError('');
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const ext = (f.name.split('.').pop() || '').toLowerCase();
    if (!GAEB_EXTENSIONS.includes(ext)) {
      setError('Bitte eine GAEB-Datei (.x83/.x84 …, .d83/.d84 … oder .p83/.p84 …) wählen.');
      return;
    }
    if (f.size > GAEB_MAX_BYTES) {
      setError('Die Datei ist zu groß (max. 10 MB).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setFile({ name: f.name || `lv.${ext}`, size: f.size, dataUrl: String(reader.result) });
    reader.onerror = () => setError('Die Datei konnte nicht gelesen werden.');
    reader.readAsDataURL(f);
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!file) return setError('Bitte eine GAEB-Datei auswählen.');
    setBusy(true);
    try {
      const res = await api('/lv/import', {
        method: 'POST',
        body: {
          project_id: project.id,
          filename: file.name,
          data_base64: file.dataUrl.split(',')[1] || '',
          mode,
        },
      });
      const imp = res.imported;
      toast(
        `GAEB importiert${imp.format ? ` (${imp.format})` : ''}: ${imp.titles} ${
          imp.titles === 1 ? 'Gliederungspunkt' : 'Gliederungspunkte'
        }, ${imp.items} ${imp.items === 1 ? 'Position' : 'Positionen'}.`
      );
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
      title="GAEB-Datei importieren"
      subtitle={`${project.project_number} · ${project.name}`}
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <div className="field">
          <span className="field-label">GAEB-Datei</span>
          <div className="dn-pick">
            <button type="button" className="btn btn-ghost" onClick={() => fileRef.current?.click()} disabled={busy}>
              <Upload size={16} /> Datei auswählen
            </button>
            <input ref={fileRef} hidden type="file" accept={GAEB_ACCEPT} onChange={onFile} />
          </div>
          <span className="field-hint">
            GAEB DA XML (.x83/.x84 …), GAEB 90 (.d83/.d84 …) und GAEB 2000 (.p83/.p84 …), max. 10 MB. Importiert
            Projekt-/Vergabekopf, Gliederungsebenen (Los / Titel / Untertitel), Positionen (Kurz-/Langtext, Menge, Einheit,
            Positionsart) sowie Preise (EP/GB – nur für Admin/Bauleiter sichtbar).
          </span>
          {file && (
            <div className="dn-existing">
              <FileText size={15} />
              <span>
                {file.name} · {fmtSize(file.size)}
              </span>
              <button type="button" className="link-btn" onClick={() => setFile(null)} disabled={busy}>
                Entfernen
              </button>
            </div>
          )}
        </div>

        {existingTitles > 0 && (
          <Field
            label="Vorhandenes Leistungsverzeichnis"
            hint={
              mode === 'replace'
                ? `Achtung: Alle ${existingTitles} Gliederungspunkte und ${existingPositions} Positionen dieses Projekts sowie die Kopfdaten werden gelöscht und durch die GAEB-Datei ersetzt.`
                : 'Die Titel aus der GAEB-Datei werden hinten angefügt; bestehende Titel, Positionen und Kopfdaten bleiben erhalten (fehlende Kopfdaten werden ergänzt).'
            }
          >
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="append">Anhängen (bestehende Titel bleiben erhalten)</option>
              <option value="replace">Ersetzen (bestehende Titel &amp; Positionen löschen)</option>
            </select>
          </Field>
        )}

        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !file}>
            {busy ? 'Wird importiert …' : 'LV importieren'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function DeliveryNoteViewer({ note, projectId, canDelete, canPlan = false, onCheck, onClose, onDelete }) {
  const pdf = isPdfNote(note);
  const image = !pdf && PHOTO_TYPES.includes(String(note.mime_type || ''));
  const ext = fileExtLabel(note.filename);
  const fileUrl = `/api/delivery-notes/${note.id}/file`;
  const isStock = note.kind === 'stock';
  const check = CHECK_META[note.check_status] || CHECK_META.offen;
  const result = note.check_result;
  return (
    <Modal
      title={note.title || 'Lieferschein'}
      subtitle={`${note.filename} · ${fmtSize(note.size_bytes)} · ${note.created_by_name || '–'} · ${fmtDateTime(note.created_at)}`}
      onClose={onClose}
      size={pdf ? 'xl' : image ? 'lg' : 'md'}
    >
      {pdf ? (
        <div className="dn-viewer dn-viewer-pdf-wrap">
          <iframe className="dn-viewer-pdf" src={fileUrl} title={note.title || note.filename || 'Lieferschein (PDF)'} />
        </div>
      ) : image ? (
        <div className="dn-viewer">
          <img src={fileUrl} alt={note.title || note.filename} />
        </div>
      ) : (
        <div className="dn-viewer dn-viewer-file">
          <span className="dn-viewer-file-icon" aria-hidden="true">
            <FileText size={48} />
          </span>
          <strong>{note.filename}</strong>
          <span className="cell-sub">
            {ext ? `${ext}-Datei` : 'Dokument'} · {fmtSize(note.size_bytes)} · Vorschau im Browser nicht möglich – bitte
            herunterladen.
          </span>
        </div>
      )}
      {pdf ? (
        <div className="dn-viewer-pdf-actions">
          <a className="btn btn-sm btn-ghost" href={fileUrl} target="_blank" rel="noreferrer">
            <FileText size={14} /> PDF in neuem Tab öffnen
          </a>
        </div>
      ) : !image ? (
        <div className="dn-viewer-pdf-actions">
          <a className="btn btn-sm btn-ghost" href={fileUrl} download={note.filename}>
            <Download size={14} /> Datei herunterladen
          </a>
        </div>
      ) : null}
      {note.note && <p className="dn-viewer-note">{note.note}</p>}

      {!isStock && (
        <div className="dn-check-box">
          <div className="dn-check-head">
            <span className={`badge badge-${check.tone}`}>
              <span className="badge-dot" />
              Lieferscheinprüfung: {check.label}
            </span>
            {note.bestellung_id && (
              <a
                className="btn btn-sm btn-ghost"
                href={`/api/projects/${projectId}/bestellungen/${note.bestellung_id}/pdf`}
                target="_blank"
                rel="noreferrer"
                title="Bestellung / Preisvereinbarung als PDF öffnen"
              >
                <FileText size={14} /> Bestellung {note.bestellung_nummer}
              </a>
            )}
            {canPlan && onCheck && (
              <button type="button" className="btn btn-sm btn-primary" onClick={() => onCheck(note)}>
                <ClipboardCheck size={15} /> {note.check_status === 'offen' ? 'Wareneingang prüfen' : 'Prüfung bearbeiten'}
              </button>
            )}
          </div>
          {note.check_status !== 'offen' && (
            <div className="dn-check-meta">
              {note.checked_by_name ? `${note.checked_by_name} · ${fmtDateTime(note.checked_at)}` : ''}
              {result ? (result.deviations > 0 ? ` · ${result.deviations} Abweichung(en)` : ' · keine Abweichungen') : ''}
            </div>
          )}
          {note.check_note && <p className="dn-check-note">Prüfnotiz: {note.check_note}</p>}
          {result && Array.isArray(result.items) && result.items.length > 0 && (
            <div className="table-wrap">
              <table className="table dn-check-table">
                <thead>
                  <tr>
                    <th>Pos.</th>
                    <th>Beschreibung</th>
                    <th className="num">Bestellt</th>
                    <th className="num">Geliefert</th>
                    <th className="num">EP bestellt</th>
                    <th className="num">EP geliefert</th>
                    <th>Abweichung</th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map((it) => {
                    const labels = deviationLabels(it);
                    return (
                      <tr key={it.item_id} className={it.deviation ? 'dn-check-row-dev' : ''}>
                        <td className="nowrap">{it.position_no || '–'}</td>
                        <td>{it.description || '–'}</td>
                        <td className="num nowrap">
                          {fmtNum(it.quantity_ordered, 2)} {it.unit || ''}
                        </td>
                        <td className="num nowrap">
                          <strong>
                            {fmtNum(it.quantity_delivered, 2)} {it.unit || ''}
                          </strong>
                        </td>
                        <td className="num nowrap">{fmtEuroUnit(it.price_ordered)}</td>
                        <td className="num nowrap">{fmtEuroUnit(it.price_delivered)}</td>
                        <td>
                          {labels.length > 0 ? (
                            <span className="badge badge-red">
                              <span className="badge-dot" />
                              {labels.join(' · ')}
                            </span>
                          ) : (
                            <span className="badge badge-green">
                              <span className="badge-dot" />
                              ok
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="form-actions">
        {canDelete && (
          <button type="button" className="btn btn-ghost btn-danger-text push-left" onClick={() => onDelete(note)}>
            <Trash2 size={16} /> Lieferschein löschen
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Schließen
        </button>
      </div>
    </Modal>
  );
}

// Bestellung / Preisvereinbarung aus den Angebotspreisen einer Preisanfrage der verknüpften Vorkalkulation anlegen
function BestellungCreateModal({ projectId, quellen, onClose, onSaved }) {
  const toast = useToast();
  const sourceKey = (q) => `${q.preisanfrage_id}|${q.supplier_id}`;
  const [selectedKey, setSelectedKey] = useState(() => (quellen[0] ? sourceKey(quellen[0]) : ''));
  const [note, setNote] = useState('');
  const [orderDate, setOrderDate] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const selected = quellen.find((q) => sourceKey(q) === selectedKey) || quellen[0] || null;

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (!selected) {
      setError('Keine bestellbare Preisanfrage mit Angebotspreisen vorhanden.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const res = await api(`/projects/${projectId}/bestellungen`, {
        method: 'POST',
        body: {
          preisanfrage_id: selected.preisanfrage_id,
          supplier_id: selected.supplier_id,
          note,
          ...(orderDate ? { order_date: orderDate } : {}),
        },
      });
      toast(`Bestellung ${res.bestellung.bestellnummer} wurde erstellt.`);
      onSaved(res.bestellung);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Bestellung / Preisvereinbarung anlegen"
      subtitle="Aus den Angebotspreisen einer Preisanfrage der verknüpften Vorkalkulation"
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      <form onSubmit={submit} className="form">
        <Field label="Preisanfrage / Lieferant" required hint="Nur Lieferanten mit erfassten Angebotspreisen">
          <select value={selectedKey} onChange={(e) => setSelectedKey(e.target.value)} disabled={busy}>
            {quellen.map((q) => (
              <option key={sourceKey(q)} value={sourceKey(q)}>
                {q.kalkulation_number} · {q.preisanfrage_title} · {q.supplier_name} ({q.item_count} Pos.,{' '}
                {fmtEuro(q.net_total)})
              </option>
            ))}
          </select>
        </Field>
        {selected && (
          <>
            <div className="bestell-quelle-info">
              <span>
                <strong>{selected.supplier_name}</strong>
                {selected.contact_name ? ` · ${selected.contact_name}` : ''}
                {selected.email ? ` · ${selected.email}` : ''}
              </span>
              {(selected.street || selected.zip || selected.city) && (
                <span className="cell-sub">
                  {[selected.street, [selected.zip, selected.city].filter(Boolean).join(' ')]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              )}
            </div>
            <div className="table-wrap">
              <table className="table bestell-preview-table">
                <thead>
                  <tr>
                    <th>Pos.</th>
                    <th>Bezeichnung</th>
                    <th className="num">Menge</th>
                    <th>Einheit</th>
                    <th className="num">EP netto</th>
                    <th className="num">GP netto</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.items.map((it) => (
                    <tr key={it.position_id}>
                      <td className="nowrap lv-pos">{it.position_no || '–'}</td>
                      <td>
                        <span className="cell-activity">{it.short_text || it.description || '–'}</span>
                        {it.short_text && it.description && (
                          <span className="cell-sub cell-block">{it.description}</span>
                        )}
                      </td>
                      <td className="num nowrap">{fmtNum(it.quantity, 2)}</td>
                      <td>{it.unit || '–'}</td>
                      <td className="num nowrap">{fmtEuroUnit(it.unit_price)}</td>
                      <td className="num nowrap">
                        <strong>{fmtEuro(it.total_price)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={5}>
                      <strong>Summe netto</strong>
                    </td>
                    <td className="num nowrap">
                      <strong>{fmtEuro(selected.net_total)}</strong>
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
        <div className="form-grid form-grid-2">
          <Field label="Bestelldatum" hint="ohne Angabe = heutiges Datum">
            <input
              type="date"
              value={orderDate}
              onChange={(e) => setOrderDate(e.target.value)}
              disabled={busy}
            />
          </Field>
          <Field label="Hinweis / Notiz" hint="optional – erscheint in der Bestellung">
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="z. B. Lieferung frei Baustelle, KW 2"
              disabled={busy}
            />
          </Field>
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !selected}>
            {busy ? 'Wird angelegt …' : 'Bestellung anlegen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Wareneingang prüfen: gelieferte Mengen/Preise je Bestellposition erfassen und mit der Bestellung vergleichen
function DeliveryNoteCheckModal({ note, bestellung, onClose, onSaved }) {
  const toast = useToast();
  const linked = Boolean(note.bestellung_id && bestellung);
  const [items, setItems] = useState(() => {
    const prev = Array.isArray(note.check_result?.items) ? note.check_result.items : [];
    const prevMap = new Map(prev.map((it) => [it.item_id, it]));
    return (bestellung?.items || []).map((it) => {
      const p = prevMap.get(it.id);
      return {
        item_id: it.id,
        quantity_delivered: p ? String(p.quantity_delivered) : String(it.quantity),
        price_delivered: p ? String(p.price_delivered) : String(it.unit_price),
      };
    });
  });
  const [noteText, setNoteText] = useState(note.check_note || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  const rows = useMemo(
    () =>
      (bestellung?.items || []).map((it, idx) => {
        const d = items[idx] || { quantity_delivered: '', price_delivered: '' };
        const qtyRaw = String(d.quantity_delivered ?? '').trim().replace(',', '.');
        const priceRaw = String(d.price_delivered ?? '').trim().replace(',', '.');
        const qty = qtyRaw === '' ? NaN : Number(qtyRaw);
        const price = priceRaw === '' ? NaN : Number(priceRaw);
        const qtyValid = Number.isFinite(qty) && qty >= 0;
        const priceValid = Number.isFinite(price) && price >= 0;
        const qtyDiff = qtyValid ? Math.round((qty - it.quantity) * 100) / 100 : 0;
        const priceDiff = priceValid ? Math.round((price - it.unit_price) * 10000) / 10000 : 0;
        const deviation = qtyValid && priceValid && (Math.abs(qtyDiff) > 0.004 || Math.abs(priceDiff) > 0.00004);
        return {
          ...it,
          item_id: it.id,
          idx,
          qtyInput: d.quantity_delivered ?? '',
          priceInput: d.price_delivered ?? '',
          qtyValid,
          priceValid,
          qtyDiff,
          priceDiff,
          qty_diff: qtyDiff,
          price_diff: priceDiff,
          deviation,
        };
      }),
    [bestellung, items]
  );
  const deviationCount = rows.filter((r) => r.deviation).length;
  const invalid = rows.some((r) => !r.qtyValid || !r.priceValid);

  function setItemField(idx, field, value) {
    setItems((list) => list.map((it, i) => (i === idx ? { ...it, [field]: value } : it)));
  }

  async function save(nextStatus) {
    if (busy) return;
    if (nextStatus === 'geprueft' && deviationCount > 0) {
      setError('Es gibt Abweichungen bei Menge oder Preis – bitte als „beanstandet“ speichern.');
      return;
    }
    setError('');
    setBusy(nextStatus);
    try {
      const body = {
        status: nextStatus,
        check_note: noteText,
        ...(linked
          ? {
              items: rows.map((r) => ({
                item_id: r.item_id,
                quantity_delivered: r.qtyInput,
                price_delivered: r.priceInput,
              })),
            }
          : {}),
      };
      const res = await api(`/delivery-notes/${note.id}/check`, { method: 'PUT', body });
      toast(
        nextStatus === 'geprueft'
          ? 'Lieferschein wurde als geprüft markiert.'
          : nextStatus === 'beanstandet'
            ? 'Lieferschein wurde beanstandet.'
            : 'Prüfung wurde zurückgesetzt.'
      );
      onSaved(res.note);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  }

  return (
    <Modal
      title="Wareneingang prüfen"
      subtitle={`${note.title || note.filename}${bestellung ? ` · Bestellung ${bestellung.bestellnummer} (${bestellung.supplier_name})` : ''}`}
      onClose={busy ? undefined : onClose}
      size={linked ? 'xl' : 'md'}
    >
      <div className="form">
        {linked ? (
          <>
            <p className="field-hint">
              Gelieferte Mengen und Preise mit der Bestellung vergleichen. Abweichungen werden automatisch markiert; bei
              Abweichungen bitte „Beanstanden“ wählen („Geprüft“ ist dann gesperrt).
            </p>
            <div className="table-wrap">
              <table className="table dn-check-table">
                <thead>
                  <tr>
                    <th>Pos.</th>
                    <th>Beschreibung</th>
                    <th className="num">Bestellt</th>
                    <th>Geliefert (Menge)</th>
                    <th>Geliefert (EP €)</th>
                    <th>Abweichung</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const labels = deviationLabels(r);
                    return (
                      <tr key={r.item_id} className={r.deviation ? 'dn-check-row-dev' : ''}>
                        <td className="nowrap">{r.position_no || '–'}</td>
                        <td>
                          <span className="cell-activity">{r.short_text || r.description || '–'}</span>
                          {r.short_text && r.description && (
                            <span className="cell-sub cell-block">{r.description}</span>
                          )}
                        </td>
                        <td className="num nowrap">
                          {fmtNum(r.quantity, 2)} {r.unit || ''}
                          <span className="cell-sub cell-block">{fmtEuroUnit(r.unit_price)}</span>
                        </td>
                        <td>
                          <input
                            className="dn-check-input"
                            type="text"
                            inputMode="decimal"
                            value={r.qtyInput}
                            onChange={(e) => setItemField(r.idx, 'quantity_delivered', e.target.value)}
                            aria-label={`Gelieferte Menge ${r.position_no || ''}`}
                          />
                        </td>
                        <td>
                          <input
                            className="dn-check-input"
                            type="text"
                            inputMode="decimal"
                            value={r.priceInput}
                            onChange={(e) => setItemField(r.idx, 'price_delivered', e.target.value)}
                            aria-label={`Gelieferter Preis ${r.position_no || ''}`}
                          />
                        </td>
                        <td>
                          {!r.qtyValid || !r.priceValid ? (
                            <span className="badge badge-red">
                              <span className="badge-dot" />
                              ungültig
                            </span>
                          ) : labels.length > 0 ? (
                            <span className="badge badge-red">
                              <span className="badge-dot" />
                              {labels.join(' · ')}
                            </span>
                          ) : (
                            <span className="badge badge-green">
                              <span className="badge-dot" />
                              ok
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <p className="field-hint">
            {note.bestellung_id
              ? 'Die verknüpfte Bestellung ist nicht mehr verfügbar – bitte nur den Prüfstatus setzen.'
              : 'Dieser Lieferschein ist keiner Bestellung zugeordnet. Eine Prüfung ist nur mit Notiz möglich (Zuordnung erfolgt beim Hochladen durch Admin/Bauleiter).'}
          </p>
        )}
        <Field label="Prüfnotiz / Abweichung" hint="optional – z. B. „2 Sack fehlen“, „Preisabweichung bestätigt“">
          <textarea rows={2} value={noteText} onChange={(e) => setNoteText(e.target.value)} maxLength={2000} />
        </Field>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={Boolean(busy)}>
            Abbrechen
          </button>
          <div className="spacer" />
          {note.check_status && note.check_status !== 'offen' && (
            <button type="button" className="btn btn-ghost" onClick={() => save('offen')} disabled={Boolean(busy)}>
              Prüfung zurücksetzen
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-danger-text"
            onClick={() => save('beanstandet')}
            disabled={Boolean(busy) || invalid}
          >
            {busy === 'beanstandet' ? 'Speichert …' : 'Beanstanden'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => save('geprueft')}
            disabled={Boolean(busy) || invalid || deviationCount > 0}
          >
            {busy === 'geprueft' ? 'Speichert …' : 'Geprüft'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function BauakteUploadModal({ projectId, kind, canPlan = false, bestellungen = [], initialFiles = null, onClose, onSaved }) {
  const toast = useToast();
  // Kategorie beim Öffnen vorbelegen (Lieferscheine oder eine der Datei-Kategorien)
  const [category, setCategory] = useState(() => (BAUAKTE_UPLOAD_KINDS.includes(kind) ? kind : 'bild'));
  const isLieferschein = category === 'lieferscheine';
  const isBild = category === 'bild';
  const isDoc = isDocumentFileKind(category);
  const fileRef = useRef(null);
  const cameraRef = useRef(null);
  const [form, setForm] = useState({ title: '', note: '', visibleToEmployees: true, bestellungId: '' });
  const openOrders = bestellungen.filter((b) => b.status !== 'storniert');
  // Bereits eingelesene Dateien (per Dateiauswahl, Kamera oder Drag & Drop in der Bauakte)
  const [files, setFiles] = useState(() => {
    if (!Array.isArray(initialFiles) || initialFiles.length === 0) return [];
    return initialFiles.filter((f) => fileFitsCategory(f));
  });
  const [geo, setGeo] = useState({ status: 'idle', latitude: null, longitude: null, message: '' });
  const [error, setError] = useState(() => {
    if (!Array.isArray(initialFiles) || initialFiles.length === 0) return '';
    const rejected = initialFiles.filter((f) => !fileFitsCategory(f));
    if (rejected.length === 0) return '';
    return unsupportedFilesMessage(rejected.length, rejected[0].name);
  });
  const [busy, setBusy] = useState(false);

  // Kategorie wechseln: alle Dateitypen sind in jeder Kategorie erlaubt, gewählte Dateien bleiben erhalten
  function changeCategory(next) {
    if (next === category || busy) return;
    setCategory(next);
    setError('');
    if (next !== 'bild') setGeo({ status: 'idle', latitude: null, longitude: null, message: '' });
  }

  // Aktuellen Gerätestandort über den Browser abfragen (Fallback, wenn das Foto keine EXIF-GPS-Daten enthält)
  function requestLocation() {
    if (!isBild) return;
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeo({
        status: 'error',
        latitude: null,
        longitude: null,
        message: 'Die Standortabfrage wird von diesem Browser nicht unterstützt (nur über HTTPS oder localhost möglich).',
      });
      return;
    }
    if (window.isSecureContext === false) {
      setGeo({
        status: 'error',
        latitude: null,
        longitude: null,
        message:
          'Die Standortabfrage ist über diese Adresse (HTTP) nicht möglich – Browser erlauben sie nur über HTTPS (oder localhost).',
      });
      return;
    }
    setGeo({ status: 'pending', latitude: null, longitude: null, message: '' });
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude);
        const lon = Number(pos.coords.longitude);
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
          setGeo({ status: 'error', latitude: null, longitude: null, message: 'Der Standort konnte nicht ermittelt werden.' });
          return;
        }
        setGeo({ status: 'ok', latitude: Number(lat.toFixed(6)), longitude: Number(lon.toFixed(6)), message: '' });
      },
      (err) => {
        let message = 'Der Standort konnte nicht ermittelt werden.';
        if (err?.code === 1) message = 'Standortfreigabe wurde abgelehnt – bitte im Browser erlauben.';
        else if (err?.code === 2) message = 'Standort ist derzeit nicht verfügbar.';
        else if (err?.code === 3) message = 'Die Standortabfrage hat zu lange gedauert.';
        setGeo({ status: 'error', latitude: null, longitude: null, message });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }

  async function addFiles(list, source = 'file') {
    setError('');
    if (list.length === 0) return;
    const tooBig = list.find((f) => f.size > MAX_PHOTO_BYTES);
    if (tooBig) {
      setError(`„${tooBig.name || 'Datei'}“ ist zu groß (max. 15 MB pro Datei). Bitte eine kleinere Datei wählen.`);
      return;
    }
    const fits = list.filter((f) => fileFitsCategory(f));
    const rejectedList = list.filter((f) => !fileFitsCategory(f));
    const rejected = rejectedList.length;
    if (fits.length === 0) {
      setError(unsupportedFilesMessage(rejected, rejectedList[0]?.name));
      return;
    }
    const room = MAX_BAUAKTE_FILES - files.length;
    if (room <= 0) {
      setError(`Es können höchstens ${MAX_BAUAKTE_FILES} Dateien auf einmal hochgeladen werden.`);
      return;
    }
    const accepted = fits.slice(0, room);
    try {
      const items = await Promise.all(accepted.map((f) => prepareProjectFileItem(f)));
      setFiles((prev) => [...prev, ...items]);
      // Beim Fotografieren mit dem Smartphone direkt den Gerätestandort abfragen (Fotos enthalten oft keine EXIF-GPS-Daten)
      if (isBild && source === 'camera') requestLocation();
      if (rejected > 0) setError(unsupportedFilesMessage(rejected, rejectedList[0]?.name));
      else if (fits.length > room) {
        setError(`Es wurden nur ${room} von ${fits.length} Dateien übernommen (höchstens ${MAX_BAUAKTE_FILES} pro Upload).`);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  function onFile(e, source = 'file') {
    const list = Array.from(e.target.files || []);
    e.target.value = '';
    addFiles(list, source);
  }

  function removeFile(index) {
    if (busy) return;
    setFiles((prev) => prev.filter((_, i) => i !== index));
    setError('');
    if (isBild) setGeo({ status: 'idle', latitude: null, longitude: null, message: '' });
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (files.length === 0) {
      return setError('Bitte eine Datei auswählen.');
    }
    setBusy(true);
    let uploaded = 0;
    try {
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        try {
          if (isLieferschein) {
            await api('/delivery-notes', {
              method: 'POST',
              body: {
                project_id: projectId,
                title: files.length === 1 ? form.title : '',
                note: form.note,
                ...(canPlan && form.bestellungId ? { bestellung_id: Number(form.bestellungId) } : {}),
                filename: file.name,
                data_base64: file.dataUrl.split(',')[1] || '',
              },
            });
          } else {
            await api('/project-files', {
              method: 'POST',
              body: {
                project_id: projectId,
                category,
                title: files.length === 1 ? form.title : '',
                note: form.note,
                filename: file.name,
                data_base64: file.dataUrl.split(',')[1] || '',
                ...(isBild && file.isImage && geo.status === 'ok' ? { latitude: geo.latitude, longitude: geo.longitude } : {}),
                ...(isDoc && canPlan ? { visible_to_employees: form.visibleToEmployees } : {}),
              },
            });
          }
          uploaded += 1;
        } catch (err) {
          // Bereits hochgeladene Dateien nicht erneut anbieten
          setFiles(files.slice(i));
          if (uploaded > 0) onSaved();
          const uploadedLabel =
            uploaded === 1
              ? isLieferschein
                ? 'Lieferschein wurde'
                : 'Datei wurde'
              : isLieferschein
                ? 'Lieferscheine wurden'
                : 'Dateien wurden';
          setError(
            uploaded > 0
              ? `${uploaded} ${uploadedLabel} hochgeladen. „${file.name}“ konnte nicht hochgeladen werden: ${err.message}`
              : `„${file.name}“ konnte nicht hochgeladen werden: ${err.message}`
          );
          return;
        }
      }
      if (isLieferschein) {
        toast(files.length === 1 ? 'Lieferschein wurde hochgeladen.' : `${files.length} Lieferscheine wurden hochgeladen.`);
      } else {
        toast(
          files.length === 1
            ? `Datei wurde in „${fileCategoryLabel(category)}“ hochgeladen.`
            : `${files.length} Dateien wurden in „${fileCategoryLabel(category)}“ hochgeladen.`
        );
      }
      onSaved();
      onClose();
    } finally {
      setBusy(false);
    }
  }

  const multiple = files.length > 1;
  const titlePlaceholder = isLieferschein
    ? 'z. B. Lieferschein Baustoffe'
    : isBild
      ? 'z. B. Baustelle vor Beginn'
      : category === 'plan'
        ? 'z. B. Pflasterplan Hof'
        : category === 'aufmass'
          ? 'z. B. Aufmaß Pflasterfläche Hof'
          : category === 'schriftverkehr'
            ? 'z. B. Schreiben an den Bauherrn'
            : 'z. B. Fotodokumentation Bauablauf';
  const notePlaceholder = isLieferschein
    ? 'z. B. Lieferung 25.12., 2 Paletten'
    : isDoc
      ? 'z. B. Datum, Absender oder Aktenzeichen'
      : 'z. B. Bereich Zugang, 26.12.';
  const saveLabel = busy
    ? multiple
      ? 'Werden hochgeladen …'
      : 'Wird hochgeladen …'
    : isBild && geo.status === 'pending'
      ? 'Standort wird ermittelt …'
      : multiple
        ? isLieferschein
          ? `${files.length} Lieferscheine speichern`
          : `${files.length} Dateien speichern`
        : isLieferschein
          ? 'Lieferschein speichern'
          : 'Datei speichern';

  return (
    <Modal
      title={multiple ? 'Dateien hinzufügen' : 'Datei hinzufügen'}
      subtitle={`Datei${multiple ? 'en' : ''} in der Kategorie „${fileCategoryLabel(category)}“ hinzufügen${
        isDoc && canPlan ? ' und festlegen, ob Mitarbeiter sie einsehen dürfen' : ''
      }`}
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <Field label="Kategorie" required hint="Zuordnung in der Bauakte">
          <select value={category} onChange={(e) => changeCategory(e.target.value)} disabled={busy}>
            {BAUAKTE_UPLOAD_KINDS.map((key) => (
              <option key={key} value={key}>
                {fileCategoryLabel(key)}
              </option>
            ))}
          </select>
        </Field>
        <div className="dn-pick">
          <button type="button" className="btn btn-ghost" onClick={() => fileRef.current?.click()} disabled={busy}>
            <Upload size={16} /> Datei auswählen
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => cameraRef.current?.click()} disabled={busy}>
            <Camera size={16} /> Foto aufnehmen
          </button>
          <input ref={fileRef} hidden type="file" multiple accept={PLAN_FILE_ACCEPT} onChange={(e) => onFile(e, 'file')} />
          <input
            ref={cameraRef}
            hidden
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => onFile(e, 'camera')}
          />
        </div>
        <p className="field-hint">
          PDF, Bilder (JPG, PNG, WebP), Word, Excel, PowerPoint oder DWG, max. 15 MB pro Datei. Mehrere Dateien können
          gleichzeitig ausgewählt werden. „Foto aufnehmen“ öffnet auf dem Smartphone direkt die Kamera.
          {isBild
            ? ' GPS-Daten aus Bilddateien werden übernommen; enthält das Foto keine, wird beim Fotografieren der Gerätestandort abgefragt (Standortfreigabe nötig).'
            : ''}
          {isLieferschein && multiple ? ' Jede Datei wird als eigener Lieferschein angelegt.' : ''}
          {isDoc
            ? canPlan
              ? ' Mit „Für Mitarbeiter sichtbar“ legst du fest, ob die Dateien für Mitarbeiter freigegeben sind.'
              : ' Dateien in dieser Kategorie sind für alle Mitarbeiter sichtbar.'
            : ''}
        </p>
        {files.length > 0 && (
          <div className="dn-picked-list">
            {multiple && (
              <p className="field-hint">
                {isLieferschein
                  ? `${files.length} Lieferscheine ausgewählt – jede Datei wird als eigener Lieferschein angelegt.`
                  : `${files.length} Dateien ausgewählt – jede wird unter ihrem Dateinamen abgelegt.`}
              </p>
            )}
            {files.map((f, i) => (
              <PickedFileRow key={`${f.name}-${i}`} file={f} onRemove={() => removeFile(i)} disabled={busy} />
            ))}
          </div>
        )}
        {isBild && files.some((f) => f.isImage) && (
          <div className="dn-geo-pick">
            {geo.status === 'pending' ? (
              <span className="dn-geo-status">
                <LoaderCircle size={14} className="spin" /> Standort wird ermittelt … (bitte Standortfreigabe erlauben)
              </span>
            ) : geo.status === 'ok' ? (
              <span className="dn-geo-status is-ok">
                <MapPin size={14} /> Standort: {fmtGps(geo)} – wird gespeichert, falls das Foto keine eigenen GPS-Daten
                enthält.
              </span>
            ) : (
              <span className="dn-geo-status">
                {geo.status === 'error' ? (
                  <>
                    <MapPin size={14} /> {geo.message}
                  </>
                ) : (
                  <>Enthält das Foto keine GPS-Daten, wird der aktuelle Gerätestandort gespeichert, wenn du ihn abfragst.</>
                )}
                <button type="button" className="link-btn" onClick={requestLocation} disabled={busy}>
                  {geo.status === 'error' ? 'Standort erneut abfragen' : 'Standort abfragen'}
                </button>
              </span>
            )}
          </div>
        )}
        {isLieferschein && canPlan && (
          <Field
            label="Bestellung / Preisvereinbarung"
            hint={
              (openOrders.length > 0
                ? 'optional – der Lieferschein kann anschließend gegen die Bestellung geprüft werden (Menge/Preis)'
                : 'optional – noch keine Bestellung vorhanden (entsteht in den Projektdetails unter Bestellungen / Preisvereinbarungen)') +
              (multiple ? ' – gilt für alle ausgewählten Dateien' : '')
            }
          >
            <select
              value={form.bestellungId}
              onChange={(e) => setForm((f) => ({ ...f, bestellungId: e.target.value }))}
              disabled={busy}
            >
              <option value="">Keine Zuordnung</option>
              {openOrders.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.bestellnummer} · {b.supplier_name} · {fmtDate(b.order_date)}
                </option>
              ))}
            </select>
          </Field>
        )}
        {!multiple && (
          <Field label={isLieferschein ? 'Bezeichnung / Lieferant' : 'Bezeichnung'} hint="optional">
            <input
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder={titlePlaceholder}
            />
          </Field>
        )}
        <Field label="Notiz" hint="optional">
          <input
            value={form.note}
            onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
            placeholder={notePlaceholder}
          />
        </Field>
        {isDoc && canPlan && (
          <label className="dn-check">
            <input
              type="checkbox"
              checked={form.visibleToEmployees}
              onChange={(e) => setForm((f) => ({ ...f, visibleToEmployees: e.target.checked }))}
              disabled={busy}
            />
            <span className="dn-check-text">
              <strong>Für Mitarbeiter sichtbar</strong>
              <span className="cell-sub">
                {multiple ? 'Ohne Häkchen sind die Dateien' : 'Ohne Häkchen ist die Datei'} nur für Admin und Bauleiter
                sichtbar – Mitarbeiter sehen sie weder in der Liste noch über den Direktlink.
              </span>
            </span>
          </label>
        )}
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={busy || files.length === 0 || (isBild && geo.status === 'pending')}
          >
            {saveLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ProjectFileViewer({
  file,
  canDelete,
  canManage,
  onClose,
  onDelete,
  onToggleVisibility,
  visibilityBusy,
  visibilityError,
}) {
  const isDoc = isDocumentFileKind(file.kind);
  const pdf = isPdfNote(file);
  const image = !pdf && (file.mime_type ? PHOTO_TYPES.includes(file.mime_type) : !isDoc);
  const fileUrl = `/api/project-files/${file.id}/file`;
  const noun = fileKindNoun(file.kind);
  const ext = fileExtLabel(file.filename);
  return (
    <Modal
      title={file.title || file.filename || noun}
      subtitle={`${file.category_label || fileCategoryLabel(file.kind)} · ${file.filename} · ${fmtSize(file.size_bytes)} · ${file.created_by_name || '–'} · ${fmtDateTime(file.created_at)}`}
      onClose={onClose}
      size={pdf ? 'xl' : !image ? 'md' : 'lg'}
    >
      {pdf ? (
        <div className="dn-viewer dn-viewer-pdf-wrap">
          <iframe className="dn-viewer-pdf" src={fileUrl} title={file.title || file.filename || `${noun} (PDF)`} />
        </div>
      ) : image ? (
        <div className="dn-viewer">
          <img src={fileUrl} alt={file.title || file.filename || noun} />
        </div>
      ) : (
        <div className="dn-viewer dn-viewer-file">
          <span className="dn-viewer-file-icon" aria-hidden="true">
            <FileText size={48} />
          </span>
          <strong>{file.filename}</strong>
          <span className="cell-sub">
            {ext ? `${ext}-Datei` : 'Dokument'} · {fmtSize(file.size_bytes)} · Vorschau im Browser nicht möglich – bitte
            herunterladen.
          </span>
        </div>
      )}
      {pdf ? (
        <div className="dn-viewer-pdf-actions">
          <a className="btn btn-sm btn-ghost" href={fileUrl} target="_blank" rel="noreferrer">
            <FileText size={14} /> PDF in neuem Tab öffnen
          </a>
        </div>
      ) : !image ? (
        <div className="dn-viewer-pdf-actions">
          <a className="btn btn-sm btn-ghost" href={fileUrl} download={file.filename}>
            <Download size={14} /> Datei herunterladen
          </a>
        </div>
      ) : null}
      {isDoc && (
        <div className="dn-geo dn-vis-box">
          <span className={`dn-vis ${file.visible_to_employees ? 'is-visible' : 'is-hidden'}`}>
            {file.visible_to_employees ? <Eye size={14} /> : <EyeOff size={14} />}
            {file.visible_to_employees
              ? 'Für Mitarbeiter sichtbar'
              : 'Nicht für Mitarbeiter sichtbar (nur Admin & Bauleiter)'}
          </span>
          {file.kalkulation_doc_type && (
            <span className="cell-sub">Aus der Vorkalkulation – bleibt für Mitarbeiter ausgeblendet.</span>
          )}
          {canManage && !file.kalkulation_doc_type && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => onToggleVisibility(file)}
              disabled={visibilityBusy}
            >
              {visibilityBusy ? (
                <LoaderCircle size={14} className="spin" />
              ) : file.visible_to_employees ? (
                <EyeOff size={14} />
              ) : (
                <Eye size={14} />
              )}
              {file.visible_to_employees ? 'Für Mitarbeiter ausblenden' : 'Für Mitarbeiter freigeben'}
            </button>
          )}
        </div>
      )}
      {visibilityError && <div className="alert alert-error dn-alert-gap">{visibilityError}</div>}
      {fmtGps(file) && (
        <div className="dn-geo">
          <span className="dn-geo-text">
            <MapPin size={14} /> GPS: {fmtGps(file)}
          </span>
          <a className="btn btn-sm btn-ghost" href={gpsMapUrl(file)} target="_blank" rel="noreferrer">
            <MapPin size={14} /> Auf Karte anzeigen
          </a>
        </div>
      )}
      {file.note && <p className="dn-viewer-note">{file.note}</p>}
      <div className="form-actions">
        {canDelete && (
          <button type="button" className="btn btn-ghost btn-danger-text push-left" onClick={() => onDelete(file)}>
            <Trash2 size={16} /> Datei löschen
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Schließen
        </button>
      </div>
    </Modal>
  );
}

function StockNoteViewer({ note, canDelete, onClose, onDelete }) {
  const items = note.items || [];
  return (
    <Modal
      title={note.title || `Lieferschein ${noteNumber(note.id)}`}
      subtitle={`Nr. ${noteNumber(note.id)} · ${fmtDateTime(note.created_at)} · ${note.created_by_name || '–'}`}
      onClose={onClose}
      size="lg"
    >
      {note.recipient && (
        <div className="dn-doc-block">
          <span className="dn-doc-label">Empfänger</span>
          <p className="dn-doc-recipient">{note.recipient}</p>
        </div>
      )}
      <div className="table-wrap">
        <table className="table lv-table">
          <thead>
            <tr>
              <th>Pos.</th>
              <th>Material</th>
              <th className="num">Menge</th>
              <th>Einheit</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, idx) => (
              <tr key={it.id ?? idx}>
                <td className="nowrap lv-pos">{idx + 1}</td>
                <td>{it.name}</td>
                <td className="num nowrap">
                  <strong>{fmtNum(it.quantity, 2)}</strong>
                </td>
                <td className="nowrap">{it.unit || '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {note.note && <p className="dn-viewer-note">{note.note}</p>}
      <div className="form-actions">
        {canDelete && (
          <button type="button" className="btn btn-ghost btn-danger-text push-left" onClick={() => onDelete(note)}>
            <Trash2 size={16} /> Lieferschein löschen
          </button>
        )}
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Schließen
        </button>
        <a className="btn btn-primary" href={`/api/delivery-notes/${note.id}/pdf?download=1`}>
          <Download size={16} /> PDF herunterladen
        </a>
      </div>
    </Modal>
  );
}

// Lieferschein (PDF, aus Lager) aus einer oder mehreren Materialbuchungen desselben Tages erstellen
function MaterialDeliveryNoteModal({ project, materials, material, onClose, onSaved }) {
  const toast = useToast();
  const day = berlinISODate(material.created_at);
  const candidates = useMemo(
    () =>
      materials
        .filter(
          (m) => (m.origin === 'vom_lager' || m.origin === 'zum_lager') && berlinISODate(m.created_at) === day
        )
        .sort((a, b) => a.id - b.id),
    [materials, day]
  );
  const [selectedIds, setSelectedIds] = useState(() => [material.id]);
  const [form, setForm] = useState({
    title: '',
    recipient: [project.client, project.address].filter(Boolean).join('\n'),
    note: '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function toggle(id) {
    if (busy) return;
    setSelectedIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (selectedIds.length === 0) return setError('Bitte mindestens ein Material auswählen.');
    setBusy(true);
    try {
      await api('/materials/delivery-note', {
        method: 'POST',
        body: {
          project_id: project.id,
          material_ids: selectedIds,
          title: form.title,
          recipient: form.recipient,
          note: form.note,
        },
      });
      toast(
        selectedIds.length === 1
          ? 'Lieferschein wurde erstellt und in der Bauakte gespeichert.'
          : `Lieferschein für ${selectedIds.length} Materialien wurde erstellt und in der Bauakte gespeichert.`
      );
      onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const dateLabel = day ? day.split('-').reverse().join('.') : '';
  return (
    <Modal
      title="Lieferschein erstellen"
      subtitle={`Materialien vom ${dateLabel} – mehrere Materialien werden zu einem Lieferschein (PDF) zusammengefasst`}
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <div className="field">
          <span className="field-label">Materialien (Verbucht am {dateLabel})</span>
          <div className="note-material-list">
            {candidates.map((m) => {
              const linked = Boolean(m.delivery_note_id);
              const checked = selectedIds.includes(m.id);
              const om = ORIGIN_META[m.origin] || { label: m.origin || '–', tone: 'gray' };
              return (
                <label key={m.id} className={`dn-check note-material-row ${linked ? 'is-disabled' : ''}`}>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={busy || linked}
                    onChange={() => toggle(m.id)}
                  />
                  <span className="dn-check-text">
                    <strong>{m.name}</strong>
                    <span className="cell-sub">
                      {fmtNum(m.quantity, 2)} {m.unit} · {om.label}
                      {linked ? ' · hat bereits einen Lieferschein' : ''}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
          <span className="field-hint">
            „Vom Lager“: die Menge wird beim Erstellen vom passenden Lagerartikel abgebucht. „Zum Lager“: die Menge wurde
            dem Lager bereits gutgeschrieben (keine weitere Bestandsänderung). Der Lieferschein erscheint zusätzlich in
            der Bauakte unter „Lieferscheine“.
          </span>
        </div>
        <Field label="Bezeichnung" hint="optional – ohne Angabe automatisch">
          <input
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            placeholder={selectedIds.length > 1 ? `z. B. Lieferschein ${dateLabel}` : 'z. B. Lieferschein Baustoffe'}
          />
        </Field>
        <Field label="Empfänger" hint="wird im PDF als Empfänger angezeigt">
          <textarea
            rows={2}
            value={form.recipient}
            onChange={(e) => setForm((f) => ({ ...f, recipient: e.target.value }))}
            placeholder="Name, Straße, Ort"
          />
        </Field>
        <Field label="Notiz" hint="optional">
          <input
            value={form.note}
            onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
            placeholder="z. B. Lieferung an Baustelle"
          />
        </Field>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || selectedIds.length === 0}>
            {busy
              ? 'Wird erstellt …'
              : selectedIds.length > 1
                ? `Lieferschein für ${selectedIds.length} Materialien erstellen`
                : 'Lieferschein erstellen'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ProjectDeviceModal({ project, devices, assignment, onClose, onSaved }) {
  const toast = useToast();
  const isEdit = Boolean(assignment);
  const [form, setForm] = useState(() => ({
    device_id: assignment ? String(assignment.device_id) : devices[0] ? String(devices[0].id) : '',
    booked_on: assignment?.booked_on || todayISO(),
    hours: assignment?.hours !== null && assignment?.hours !== undefined ? String(assignment.hours) : '',
    note: assignment?.note || '',
  }));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!isEdit && !form.device_id) return setError('Bitte ein Gerät auswählen.');
    if (!form.booked_on) return setError('Bitte ein Datum für „Verbucht am“ angeben.');
    let hours = null;
    if (String(form.hours).trim() !== '') {
      hours = Number(form.hours);
      if (!Number.isFinite(hours) || hours < 0) {
        return setError('Bitte eine gültige Einsatzzeit angeben (z. B. 8 für 8 Stunden).');
      }
    }
    setBusy(true);
    try {
      const base = { booked_on: form.booked_on, hours, note: form.note };
      if (isEdit) {
        await api(`/project-devices/${assignment.id}`, { method: 'PUT', body: base });
        toast('Gerät wurde aktualisiert.');
      } else {
        await api('/project-devices', {
          method: 'POST',
          body: { project_id: project.id, device_id: Number(form.device_id), ...base },
        });
        toast('Gerät wurde dem Projekt hinzugefügt.');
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
      title={isEdit ? 'Gerät bearbeiten' : 'Gerät hinzufügen'}
      subtitle={`${project.project_number} · ${project.name}`}
      onClose={busy ? undefined : onClose}
      size="md"
    >
      {devices.length === 0 ? (
        <div className="form">
          <div className="alert alert-info">
            Es sind noch keine Geräte in der Geräteliste angelegt. Lege zuerst auf der Seite „Geräte“ Geräte oder Kleingeräte an.
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Schließen
            </button>
            <Link to="/geraete" className="btn btn-primary">
              Zur Geräteliste
            </Link>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="form">
          {isEdit ? (
            <Field label="Gerät">
              <input
                value={`${assignment.device_name} (${DEVICE_KIND_MAP[assignment.kind]?.label || assignment.kind})`}
                disabled
                aria-label="Gerät"
              />
            </Field>
          ) : (
            <Field
              label="Gerät"
              required
              hint="Aus der Geräteliste des Betriebs – dasselbe Gerät kann mehrfach (z. B. an anderen Tagen) verbucht werden"
            >
              <select value={form.device_id} onChange={(e) => setForm((f) => ({ ...f, device_id: e.target.value }))} required autoFocus>
                <option value="">Gerät wählen …</option>
                {devices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} · {DEVICE_KIND_MAP[d.kind]?.label || d.kind}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <div className="form-grid form-grid-2">
            <Field label="Verbucht am" required hint="Datum der Zuordnung / Buchung">
              <input type="date" value={form.booked_on} onChange={set('booked_on')} required />
            </Field>
            <Field label="Einsatzzeit" hint="Std. auf der Baustelle, z. B. 8">
              <input type="number" min="0" step="0.25" value={form.hours} onChange={set('hours')} placeholder="z. B. 8" />
            </Field>
          </div>
          <Field label="Notiz" hint="optional">
            <input
              value={form.note}
              onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
              placeholder="z. B. für Pflasterarbeiten, Abholung Hof"
            />
          </Field>
          {error && <div className="alert alert-error">{error}</div>}
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Abbrechen
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Speichern …' : isEdit ? 'Änderungen speichern' : 'Gerät hinzufügen'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

// Kategorie-Symbol in der Bauakte
function bauakteCategoryIcon(key, size = 15) {
  if (key === 'lieferscheine') return <Truck size={size} />;
  if (key === 'bild') return <ImageIcon size={size} />;
  if (key === 'aufmass') return <Ruler size={size} />;
  if (key === 'plan') return <FolderOpen size={size} />;
  if (key === 'schriftverkehr') return <Mail size={size} />;
  return <BookOpen size={size} />;
}

// Bauakte (Projektseite): fasst Lieferscheine, Bilder, Aufmaße, Pläne und Dateien sowie Schriftverkehr und
// Dokumentation als Kategorien für die hochgeladenen Dateien in einem Bereich zusammen.
function BauakteCard({
  notes,
  projectFiles,
  canPlan,
  canDeleteNote,
  initialCategory = 'alle',
  onOpenNote,
  onOpenFile,
  onAddFile,
  onDeleteNote,
}) {
  const toast = useToast();
  const [category, setCategory] = useState(initialCategory);
  // Drag & Drop: Dateien aus dem Datei-Explorer in die Bauakte ziehen und ablegen
  const [dragActive, setDragActive] = useState(false);
  const [dropBusy, setDropBusy] = useState(false);
  const dragDepth = useRef(0);
  const filesFor = (key) => projectFiles.filter((f) => f.kind === key);
  const countFor = (key) => (key === 'lieferscheine' ? notes.length : filesFor(key).length);
  const total = notes.length + projectFiles.length;
  const beanstandetCount = notes.filter((n) => n.kind !== 'stock' && n.check_status === 'beanstandet').length;
  const geprueftCount = notes.filter((n) => n.kind !== 'stock' && n.check_status === 'geprueft').length;
  const visibleCategories =
    category === 'alle'
      ? BAUAKTE_CATEGORIES.filter((c) => countFor(c.key) > 0)
      : BAUAKTE_CATEGORIES.filter((c) => c.key === category);
  // Vorbelegte Kategorie beim Öffnen von „+ Datei hinzufügen“ (Lieferscheine oder aktive Datei-Kategorie)
  const defaultUploadKind = category !== 'alle' ? category : 'bild';
  const dropTargetLabel =
    category === 'lieferscheine'
      ? 'als Lieferschein'
      : category !== 'alle'
        ? `in „${fileCategoryLabel(category)}“`
        : 'Kategorie im Dialog wählbar';

  function hasDraggedFiles(e) {
    const types = e.dataTransfer?.types;
    return Boolean(types && Array.from(types).includes('Files'));
  }

  function onDragEnter(e) {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragActive(true);
  }

  function onDragOver(e) {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }

  function onDragLeave(e) {
    if (!hasDraggedFiles(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragActive(false);
  }

  async function onDrop(e) {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length === 0) return;
    if (dropped.length > MAX_BAUAKTE_FILES) {
      toast(`Bitte höchstens ${MAX_BAUAKTE_FILES} Dateien auf einmal ablegen.`, 'error');
      return;
    }
    const tooBig = dropped.find((f) => f.size > MAX_PHOTO_BYTES);
    if (tooBig) {
      toast(`„${tooBig.name || 'Datei'}“ ist zu groß (max. 15 MB pro Datei).`, 'error');
      return;
    }
    setDropBusy(true);
    try {
      // In allen Kategorien (auch Lieferscheine) gelten dieselben erlaubten Dateitypen
      const fitting = dropped.filter((f) => fileFitsCategory(f));
      const rejected = dropped.length - fitting.length;
      if (rejected > 0) {
        toast(
          `${rejected === 1 ? '1 Datei wird' : `${rejected} Dateien werden`} nicht unterstützt (erlaubt: ${BAUAKTE_TYPES_LABEL}) und ${rejected === 1 ? 'wurde' : 'wurden'} ignoriert.`,
          'error'
        );
      }
      if (fitting.length === 0) return;
      const target = category !== 'alle' ? category : guessBauakteCategory(fitting);
      const items = await Promise.all(fitting.map((f) => prepareProjectFileItem(f)));
      onAddFile(target, items);
    } catch (err) {
      toast(err.message || 'Die Dateien konnten nicht gelesen werden.', 'error');
    } finally {
      setDropBusy(false);
    }
  }

  function groupActions(key) {
    return (
      <button type="button" className="btn btn-sm btn-ghost" onClick={() => onAddFile(key)}>
        <Plus size={15} /> Datei hinzufügen
      </button>
    );
  }

  function renderLieferscheine() {
    if (notes.length === 0) {
      return (
        <p className="bauakte-empty">
          Noch keine Lieferscheine in dieser Kategorie. Wähle „+ Datei hinzufügen“ und lade eine Datei (PDF, Bild,
          Word, Excel, PowerPoint oder DWG) hoch.
        </p>
      );
    }
    return (
      <div className="dn-grid">
        {notes.map((n) => {
          const isStock = n.kind === 'stock';
          // Selbst erstellte Lieferscheine sind als PDF hinterlegt; ältere werden ebenfalls als PDF ausgeliefert
          const pdf = isStock || isPdfNote(n);
          const image = !pdf && PHOTO_TYPES.includes(String(n.mime_type || ''));
          const ext = isStock ? '' : fileExtLabel(n.filename);
          const tile = (
            <>
              {pdf || !image ? (
                <span className="dn-thumb dn-thumb-doc dn-thumb-pdf">
                  <FileText size={42} />
                  <span className="dn-thumb-tag">{pdf ? 'PDF' : ext || 'DATEI'}</span>
                </span>
              ) : (
                <span className="dn-thumb">
                  <img src={`/api/delivery-notes/${n.id}/image`} alt={n.title || n.filename} loading="lazy" />
                </span>
              )}
              <span className="dn-tile-body">
                <strong>{n.title || (isStock ? `Lieferschein ${noteNumber(n.id)}` : n.filename)}</strong>
                {isStock && (
                  <span className="cell-sub">
                    Nr. {noteNumber(n.id)} · {n.items.length} {n.items.length === 1 ? 'Position' : 'Positionen'} · aus Lager
                  </span>
                )}
                {pdf && (
                  <span className="cell-sub">
                    PDF{n.size_bytes != null ? ` · ${fmtSize(n.size_bytes)}` : ''}
                  </span>
                )}
                {!pdf && !image && !isStock && (
                  <span className="cell-sub">
                    {ext ? `${ext}-Datei` : 'Dokument'} · {fmtSize(n.size_bytes)}
                  </span>
                )}
                {n.bestellung_nummer && <span className="cell-sub">Bestellung {n.bestellung_nummer}</span>}
                {!isStock && n.check_status && n.check_status !== 'offen' && (
                  <span className={`badge badge-${CHECK_META[n.check_status]?.tone || 'gray'} dn-tile-check`}>
                    <span className="badge-dot" />
                    {CHECK_META[n.check_status]?.label || n.check_status}
                  </span>
                )}
                <span className="cell-sub">
                  {fmtDateTime(n.created_at)}
                  {n.created_by_name ? ` · ${n.created_by_name}` : ''}
                </span>
              </span>
            </>
          );
          if (isStock) {
            return (
              <div key={n.id} className="dn-tile-wrap">
                <a
                  className="dn-tile"
                  href={`/api/delivery-notes/${n.id}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                  title="PDF-Lieferschein direkt öffnen"
                >
                  {tile}
                </a>
                {canDeleteNote?.(n) && (
                  <button
                    type="button"
                    className="icon-btn icon-btn-danger dn-tile-delete"
                    title="Lieferschein löschen"
                    aria-label="Lieferschein löschen"
                    onClick={() => onDeleteNote?.(n)}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            );
          }
          return (
            <button
              key={n.id}
              type="button"
              className="dn-tile"
              onClick={() => onOpenNote(n)}
              title={pdf ? 'PDF-Lieferschein ansehen' : image ? 'Lieferschein ansehen' : 'Lieferschein öffnen'}
            >
              {tile}
            </button>
          );
        })}
      </div>
    );
  }

  function renderFiles(kind) {
    const files = filesFor(kind);
    if (files.length === 0) {
      let text;
      if (kind === 'bild') text = 'Noch keine Bilder in dieser Kategorie.';
      else if (kind === 'aufmass') text = 'Noch keine Aufmaße in dieser Kategorie.';
      else if (kind === 'plan') text = 'Noch keine Pläne und Dateien in dieser Kategorie.';
      else text = `Noch keine Dateien in der Kategorie „${fileCategoryLabel(kind)}“.`;
      return <p className="bauakte-empty">{text}</p>;
    }
    return (
      <div className="dn-grid">
        {files.map((f) => {
          const pdf = isPdfNote(f);
          const image = !pdf && PHOTO_TYPES.includes(String(f.mime_type || ''));
          const ext = fileExtLabel(f.filename);
          const gps = kind === 'bild' ? fmtGps(f) : null;
          const isDoc = isDocumentFileKind(kind);
          return (
            <button
              key={f.id}
              type="button"
              className="dn-tile"
              onClick={() => onOpenFile(f)}
              title={image ? 'Bild ansehen' : pdf ? 'PDF ansehen' : 'Datei ansehen'}
            >
              {image ? (
                <span className="dn-thumb">
                  <img src={`/api/project-files/${f.id}/file`} alt={f.title || f.filename} loading="lazy" />
                </span>
              ) : (
                <span className="dn-thumb dn-thumb-doc dn-thumb-pdf">
                  <FileText size={42} />
                  <span className="dn-thumb-tag">{pdf ? 'PDF' : ext || 'DATEI'}</span>
                </span>
              )}
              <span className="dn-tile-body">
                <strong>{f.title || f.filename}</strong>
                {gps && (
                  <span className="cell-sub dn-gps" title={`GPS-Standort: ${gps}`}>
                    <MapPin size={12} /> {gps}
                  </span>
                )}
                <span className="cell-sub">
                  {pdf ? 'PDF' : image ? 'Bild' : ext ? `${ext}-Datei` : 'Dokument'} · {fmtSize(f.size_bytes)}
                </span>
                <span className="cell-sub">
                  {fmtDateTime(f.created_at)}
                  {f.created_by_name ? ` · ${f.created_by_name}` : ''}
                </span>
                {isDoc && canPlan && (
                  <span className={`dn-vis ${f.visible_to_employees ? 'is-visible' : 'is-hidden'}`}>
                    {f.visible_to_employees ? <Eye size={12} /> : <EyeOff size={12} />}
                    {f.visible_to_employees ? 'Für Mitarbeiter sichtbar' : 'Nur Admin & Bauleiter'}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <CollapsibleCard
      section="bauakte"
      icon={<FolderArchive size={18} />}
      title="Bauakte"
      initialOpen={initialCategory !== 'alle'}
      summary={
        <>
          {total} {total === 1 ? 'Dokument' : 'Dokumente'} in {BAUAKTE_CATEGORIES.length} Kategorien
          {beanstandetCount > 0 ? ` · ${beanstandetCount} Lieferschein${beanstandetCount === 1 ? '' : 'e'} beanstandet` : ''}
          {geprueftCount > 0 ? ` · ${geprueftCount} Lieferschein${geprueftCount === 1 ? '' : 'e'} geprüft` : ''}
        </>
      }
      actions={
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => onAddFile(defaultUploadKind)}>
          <Plus size={15} /> Datei hinzufügen
        </button>
      }
    >
      <div
        className={`bauakte-dropzone ${dragActive ? 'is-drag' : ''}`}
        data-dropzone="bauakte"
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        <div className="bauakte-tabs" role="tablist" aria-label="Bauakte-Kategorien">
          <button
            type="button"
            role="tab"
            aria-selected={category === 'alle'}
            className={`bauakte-tab ${category === 'alle' ? 'is-active' : ''}`}
            onClick={() => setCategory('alle')}
          >
            <FolderArchive size={15} /> Alle <span className="bauakte-count">{total}</span>
          </button>
          {BAUAKTE_CATEGORIES.map((c) => (
            <button
              key={c.key}
              type="button"
              role="tab"
              aria-selected={category === c.key}
              className={`bauakte-tab ${category === c.key ? 'is-active' : ''}`}
              onClick={() => setCategory(c.key)}
            >
              {bauakteCategoryIcon(c.key)} {c.label} <span className="bauakte-count">{countFor(c.key)}</span>
            </button>
          ))}
        </div>

        {category === 'alle' && total === 0 ? (
          <EmptyState
            icon={FolderArchive}
            title="Noch keine Dokumente in der Bauakte"
            text="Lege Lieferscheine, Bilder, Aufmaße, Pläne und Dateien oder Dokumente für Schriftverkehr und Dokumentation ab – jede Datei wird dabei einer Kategorie zugeordnet. Du kannst Dateien auch per Drag & Drop hierher ziehen."
            action={
              <button type="button" className="btn btn-primary" onClick={() => onAddFile(defaultUploadKind)}>
                <Plus size={16} /> Datei hinzufügen
              </button>
            }
          />
        ) : (
          <div className="bauakte-groups">
            {visibleCategories.map((c) => (
              <section key={c.key} className="bauakte-group" data-category={c.key}>
                <div className="bauakte-group-head">
                  <span className="bauakte-group-title">
                    {bauakteCategoryIcon(c.key, 16)} {c.label}
                    <span className="bauakte-count">{countFor(c.key)}</span>
                  </span>
                  <div className="card-head-actions">{groupActions(c.key)}</div>
                </div>
                {c.key === 'lieferscheine' ? renderLieferscheine() : renderFiles(c.key)}
              </section>
            ))}
          </div>
        )}

        <p className="bauakte-drop-hint">
          <Upload size={14} /> Dateien aus dem Datei-Explorer per Drag &amp; Drop hierher ziehen und ablegen.
        </p>

        {dragActive && (
          <div className="bauakte-drop-overlay" aria-hidden="true">
            <span className="bauakte-drop-icon">
              <Upload size={26} />
            </span>
            <strong>{dropBusy ? 'Dateien werden gelesen …' : 'Dateien hier ablegen'}</strong>
            <span>{dropBusy ? 'Einen Moment bitte …' : dropTargetLabel}</span>
          </div>
        )}
      </div>
    </CollapsibleCard>

  );
}

export default function ProjectDetail() {
  // Deep-Links aus der unteren Navigationsleiste: ?section=bautagebuch bzw. ?section=fotos
  const [searchParams] = useSearchParams();
  const section = searchParams.get('section') || '';
  return <ProjectDetailInner key={section} initialSection={section} />;
}

function ProjectDetailInner({ initialSection = '' }) {
  const { id } = useParams();
  const { user, canPlan } = useAuth();
  const toast = useToast();

  const [project, setProject] = useState(null);
  const [entries, setEntries] = useState([]);
  const [btDays, setBtDays] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [devices, setDevices] = useState([]);
  const [projectDevices, setProjectDevices] = useState([]);
  const [notes, setNotes] = useState([]);
  const [projectFiles, setProjectFiles] = useState([]);
  const [lvTitles, setLvTitles] = useState([]);
  const [lvHeader, setLvHeader] = useState(() => emptyLvHeader());
  const [lexwareHandovers, setLexwareHandovers] = useState([]);
  const [lexwareModalOpen, setLexwareModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const [titleModal, setTitleModal] = useState(null);
  const [itemModal, setItemModal] = useState(null);
  const [headerModalOpen, setHeaderModalOpen] = useState(false);
  const [gaebOpen, setGaebOpen] = useState(false);
  const [lvCopyOpen, setLvCopyOpen] = useState(false);
  const [lvVorlageOpen, setLvVorlageOpen] = useState(false);
  const [lvVerlaufOpen, setLvVerlaufOpen] = useState(false);
  const [btModal, setBtModal] = useState(null);
  const [btRejectDay, setBtRejectDay] = useState(null);
  const [btReview, setBtReview] = useState(null);
  const [btReviewBusy, setBtReviewBusy] = useState(false);
  const [btReviewError, setBtReviewError] = useState('');
  const [btDeleting, setBtDeleting] = useState(null);
  const [btDeleteBusy, setBtDeleteBusy] = useState(false);
  const [btDeleteError, setBtDeleteError] = useState('');
  // Material, für das über die Spalte „Lieferschein“ ein Lieferschein erstellt wird
  const [noteCreateFor, setNoteCreateFor] = useState(null);
  const [fileUpload, setFileUpload] = useState(null);
  const [fileViewer, setFileViewer] = useState(null);
  const [deletingFile, setDeletingFile] = useState(null);
  const [fileDeleteBusy, setFileDeleteBusy] = useState(false);
  const [fileDeleteError, setFileDeleteError] = useState('');
  const [fileVisBusy, setFileVisBusy] = useState(false);
  const [fileVisError, setFileVisError] = useState('');
  const [deviceModal, setDeviceModal] = useState(null);
  // Material hinzufügen (material: null) oder bearbeiten (material: Eintrag)
  const [materialModal, setMaterialModal] = useState(null);
  const [deletingMaterial, setDeletingMaterial] = useState(null);
  const [materialDeleteBusy, setMaterialDeleteBusy] = useState(false);
  const [materialDeleteError, setMaterialDeleteError] = useState('');
  const [viewer, setViewer] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [deletingDevice, setDeletingDevice] = useState(null);
  const [deviceDeleteBusy, setDeviceDeleteBusy] = useState(false);
  const [deviceDeleteError, setDeviceDeleteError] = useState('');
  const [rapportBusy, setRapportBusy] = useState(() => new Set());
  // Baustellen-Cockpit (nur Admin/Bauleiter): Soll/Ist-Stunden, Kosten, Deckungsbeitrag
  const [cockpit, setCockpit] = useState(null);
  const [cockpitLoading, setCockpitLoading] = useState(true);
  const [cockpitLoadError, setCockpitLoadError] = useState('');
  const [cockpitPdfBusy, setCockpitPdfBusy] = useState('');
  const [cockpitPdfError, setCockpitPdfError] = useState('');
  // Direkt in der Zeile editierbare Preise (Material- und Geräteliste, nur Admin/Bauleiter)
  const [priceBusy, setPriceBusy] = useState('');
  // Bestellungen / Preisvereinbarungen des Projekts + Lieferscheinprüfung (nur Admin/Bauleiter)
  const [bestellungen, setBestellungen] = useState([]);
  const [bestellQuellen, setBestellQuellen] = useState([]);
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [orderActionBusy, setOrderActionBusy] = useState('');
  const [checkNote, setCheckNote] = useState(null);

  useEffect(() => {
    if (!canPlan) return undefined;
    let alive = true;
    api(`/projects/${id}/cockpit`)
      .then((res) => {
        if (!alive) return;
        setCockpit(res);
        setCockpitLoadError('');
      })
      .catch((err) => {
        if (!alive) return;
        setCockpit(null);
        setCockpitLoadError(err.message);
      })
      .finally(() => {
        if (alive) setCockpitLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [id, canPlan, reloadKey]);

  useEffect(() => {
    if (!canPlan) return undefined;
    let alive = true;
    api(`/projects/${id}/bestellungen`)
      .then((res) => {
        if (!alive) return;
        setBestellungen(res.bestellungen || []);
        setBestellQuellen(res.quellen || []);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [id, canPlan, reloadKey]);

  useEffect(() => {
    let alive = true;
    Promise.all([
      api(`/projects/${id}`),
      // Zeitenliste nur für Admin/Bauleiter (Mitarbeiter sehen sie in den Projektdetails nicht)
      canPlan ? api(`/time-entries${qs({ project_id: id })}`) : Promise.resolve({ entries: [] }),
      api(`/materials${qs({ project_id: id })}`),
      api(`/lv${qs({ project_id: id })}`),
      api(`/delivery-notes${qs({ project_id: id })}`),
      api('/devices'),
      api(`/project-devices${qs({ project_id: id })}`),
      api(`/bautagebuch${qs({ project_id: id })}`),
      api(`/project-files${qs({ project_id: id })}`),
      // Letzte LV-Übergaben an Lexware Office (nur Admin/Bauleiter)
      canPlan ? api(`/lexware/handovers${qs({ project_id: id, limit: 3 })}`) : Promise.resolve({ handovers: [] }),
    ])
      .then(([p, t, m, l, dn, dev, pd, bt, pf, lh]) => {
        if (!alive) return;
        setProject(p.project);
        setEntries(t.entries);
        setBtDays(bt.days || []);
        setMaterials(m.materials);
        setLvTitles(l.titles || []);
        setLvHeader(l.header || emptyLvHeader());
        setLexwareHandovers(lh.handovers || []);
        setNotes(dn.notes);
        setDevices(dev.devices);
        setProjectDevices(pd.items);
        setProjectFiles(pf.files || []);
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
  }, [id, canPlan, reloadKey]);

  function reload() {
    setReloadKey((k) => k + 1);
  }

  function retry() {
    setLoading(true);
    reload();
  }

  const entrySummary = useMemo(() => {
    const s = { count: entries.length, total: 0, open: 0 };
    for (const e of entries) {
      if (e.status === 'abgelehnt') continue;
      s.total = Math.round((s.total + e.hours) * 100) / 100;
      if (e.status !== 'genehmigt') s.open = Math.round((s.open + e.hours) * 100) / 100;
    }
    return s;
  }, [entries]);

  const lvCounts = useMemo(() => countLv(lvTitles), [lvTitles]);
  const lvTitleCount = lvCounts.titles;
  const lvPositionCount = lvCounts.items;
  const lvHasPrices = useMemo(() => lvTreeHasPrices(lvTitles), [lvTitles]);
  const lvTotal = useMemo(() => lvTreeTotal(lvTitles), [lvTitles]);
  const lvHoursTotal = useMemo(() => lvTreeHours(lvTitles), [lvTitles]);

  // Im Bautagebuch auf LV-Positionen gebuchte Ist-Stunden (für die Spalte Soll/Ist im Leistungsverzeichnis)
  const lvActualHours = useMemo(() => {
    const map = new Map();
    for (const day of btDays) {
      for (const a of day.allocations || []) {
        if (!a.lv_item_id) continue;
        const h = Number(a.hours) || 0;
        map.set(a.lv_item_id, Math.round(((map.get(a.lv_item_id) || 0) + h) * 100) / 100);
      }
    }
    return map;
  }, [btDays]);

  const bestellSumme = useMemo(
    () =>
      Math.round(
        bestellungen
          .filter((b) => b.status !== 'storniert')
          .reduce((s, b) => s + (Number(b.net_total) || 0), 0) * 100
      ) / 100,
    [bestellungen]
  );
  const aktiveBestellungen = bestellungen.filter((b) => b.status !== 'storniert').length;

  // Zeitvorgabeliste / Bedarfsliste als PDF herunterladen (nur Admin/Bauleiter)
  async function downloadProjectPdf(kind) {
    const label = kind === 'zeitvorgabe' ? 'Zeitvorgabeliste' : 'Bedarfsliste';
    setCockpitPdfBusy(kind);
    setCockpitPdfError('');
    try {
      const res = await fetch(`/api/projects/${id}/${kind}-pdf`, { credentials: 'include' });
      if (!res.ok) {
        let msg = `${label} konnte nicht erstellt werden (${res.status}).`;
        try {
          const d = await res.json();
          if (d?.error) msg = d.error;
        } catch {
          // keine JSON-Fehlermeldung
        }
        throw new Error(msg);
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const m = /filename="([^"]+)"/.exec(cd);
      const filename = m ? m[1] : `${label}.pdf`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast(`${label} wurde erstellt und heruntergeladen.`);
    } catch (err) {
      setCockpitPdfError(err.message);
    } finally {
      setCockpitPdfBusy('');
    }
  }

  const btTotals = useMemo(() => {
    const t = { recorded: 0, allocated: 0, open: 0, over: 0, rapport: 0 };
    for (const day of btDays) {
      t.recorded += Number(day.recorded_hours) || 0;
      t.allocated += Number(day.allocated_hours) || 0;
      t.open += Number(day.open_hours) || 0;
      t.over += Number(day.over_hours) || 0;
      t.rapport += Number(day.rapport_hours) || 0;
    }
    const r = (n) => Math.round(n * 100) / 100;
    return { recorded: r(t.recorded), allocated: r(t.allocated), open: r(t.open), over: r(t.over), rapport: r(t.rapport) };
  }, [btDays]);

  function canDeleteNote(n) {
    return canPlan || (user && n.created_by === user.id);
  }

  function canDeleteProjectFile(f) {
    return canPlan || (user && f.created_by === user.id);
  }

  async function confirmDeleteFile() {
    if (!deletingFile) return;
    setFileDeleteBusy(true);
    setFileDeleteError('');
    try {
      await api(`/project-files/${deletingFile.id}`, { method: 'DELETE' });
      toast('Datei wurde gelöscht.');
      setDeletingFile(null);
      reload();
    } catch (err) {
      setFileDeleteError(err.message);
    } finally {
      setFileDeleteBusy(false);
    }
  }

  // Freigabe einer „Pläne und Dateien“-Datei für Mitarbeiter umschalten (nur Admin/Bauleiter)
  async function toggleFileVisibility(f) {
    setFileVisBusy(true);
    setFileVisError('');
    try {
      const res = await api(`/project-files/${f.id}/visibility`, {
        method: 'PATCH',
        body: { visible_to_employees: !f.visible_to_employees },
      });
      setFileViewer((prev) => (prev && prev.id === f.id ? res.file : prev));
      toast(
        res.file.visible_to_employees
          ? 'Datei ist jetzt für Mitarbeiter sichtbar.'
          : 'Datei ist für Mitarbeiter ausgeblendet.'
      );
      reload();
    } catch (err) {
      setFileVisError(err.message);
    } finally {
      setFileVisBusy(false);
    }
  }

  async function confirmBtReview() {
    if (!btReview) return;
    setBtReviewBusy(true);
    setBtReviewError('');
    try {
      await api('/bautagebuch/review', {
        method: 'POST',
        body: { project_id: project.id, date: btReview.day.date, decision: btReview.decision },
      });
      if (btReview.decision === 'genehmigt') toast('Bautagebuch-Tag wurde genehmigt.');
      else if (btReview.day.review_status === 'genehmigt') toast('Genehmigung wurde zurückgenommen.');
      else toast('Ablehnung wurde zurückgesetzt.');
      setBtReview(null);
      reload();
    } catch (err) {
      setBtReviewError(err.message);
    } finally {
      setBtReviewBusy(false);
    }
  }

  async function confirmDeleteBt() {
    if (!btDeleting) return;
    setBtDeleteBusy(true);
    setBtDeleteError('');
    try {
      await api(`/bautagebuch/${btDeleting.allocation.id}`, { method: 'DELETE' });
      toast('Zuordnung wurde gelöscht.');
      setBtDeleting(null);
      reload();
    } catch (err) {
      setBtDeleteError(err.message);
    } finally {
      setBtDeleteBusy(false);
    }
  }

  function setRapportPending(key, pending) {
    setRapportBusy((prev) => {
      const next = new Set(prev);
      if (pending) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  // Rapport-Kennzeichnung für Material / Geräte (alle Rollen, wie im Bautagebuch)
  async function toggleMaterialRapport(material, value) {
    const key = `material-${material.id}`;
    setRapportPending(key, true);
    try {
      const res = await api(`/materials/${material.id}/rapport`, { method: 'PUT', body: { rapport: value } });
      setMaterials((list) => list.map((m) => (m.id === material.id ? res.material : m)));
      toast(
        value
          ? `„${material.name}“ ist als Rapportleistung gekennzeichnet.`
          : `Rapport-Kennzeichnung für „${material.name}“ aufgehoben.`
      );
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setRapportPending(key, false);
    }
  }

  async function toggleDeviceRapport(assignment, value) {
    const key = `device-${assignment.id}`;
    setRapportPending(key, true);
    try {
      const res = await api(`/project-devices/${assignment.id}/rapport`, { method: 'PUT', body: { rapport: value } });
      setProjectDevices((list) => list.map((d) => (d.id === assignment.id ? res.item : d)));
      toast(
        value
          ? `„${assignment.device_name}“ ist als Rapportleistung gekennzeichnet.`
          : `Rapport-Kennzeichnung für „${assignment.device_name}“ aufgehoben.`
      );
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setRapportPending(key, false);
    }
  }

  // Preis je Einheit eines Materials direkt in der Zeile speichern (leer = Preis entfernen)
  async function saveMaterialPrice(material, price) {
    const key = `material-${material.id}`;
    setPriceBusy(key);
    try {
      const res = await api(`/materials/${material.id}/price`, { method: 'PUT', body: { price } });
      setMaterials((list) => list.map((m) => (m.id === material.id ? res.material : m)));
      reload();
      toast(
        price === null
          ? `Preis für „${material.name}“ wurde entfernt.`
          : `Preis für „${material.name}“ gespeichert: ${fmtEuroUnit(price)}`
      );
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setPriceBusy('');
    }
  }

  // Preis / Zeitwert (€/h) eines Geräts direkt in der Zeile speichern – gilt für die Geräteliste des Betriebs
  async function saveDevicePrice(assignment, hourlyRate) {
    const key = `device-${assignment.id}`;
    setPriceBusy(key);
    try {
      const res = await api(`/devices/${assignment.device_id}/hourly-rate`, {
        method: 'PUT',
        body: { hourly_rate: hourlyRate },
      });
      const updated = res.device;
      setDevices((list) => list.map((dev) => (dev.id === updated.id ? updated : dev)));
      setProjectDevices((list) =>
        list.map((d) => (d.device_id === updated.id ? { ...d, hourly_rate: updated.hourly_rate } : d))
      );
      reload();
      toast(
        hourlyRate === null
          ? `Preis/Zeitwert für „${assignment.device_name}“ wurde entfernt.`
          : `Preis/Zeitwert für „${assignment.device_name}“ gespeichert: ${fmtEuroUnit(hourlyRate)}/h`
      );
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setPriceBusy('');
    }
  }

  // Nach der Lieferscheinprüfung: Lieferscheinliste, offene Detailansicht und Cockpit aktualisieren
  function handleNoteChecked(updated) {
    setNotes((list) => list.map((n) => (n.id === updated.id ? updated : n)));
    setViewer((prev) => (prev && prev.id === updated.id ? updated : prev));
    reload();
  }

  // Bestellung stornieren / reaktivieren bzw. löschen (Projektdetails)
  async function toggleBestellungStatus(bestellung) {
    if (orderActionBusy) return;
    setOrderActionBusy(`status-${bestellung.id}`);
    try {
      const next = bestellung.status === 'storniert' ? 'bestellt' : 'storniert';
      const res = await api(`/projects/${id}/bestellungen/${bestellung.id}/status`, {
        method: 'PUT',
        body: { status: next },
      });
      setBestellungen((list) => list.map((b) => (b.id === bestellung.id ? res.bestellung : b)));
      toast(
        next === 'storniert'
          ? `Bestellung ${bestellung.bestellnummer} wurde storniert.`
          : `Bestellung ${bestellung.bestellnummer} ist wieder aktiv.`
      );
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setOrderActionBusy('');
    }
  }

  async function deleteBestellung(bestellung) {
    if (orderActionBusy) return;
    if (!window.confirm(`Bestellung ${bestellung.bestellnummer} wirklich löschen?`)) return;
    setOrderActionBusy(`delete-${bestellung.id}`);
    try {
      await api(`/projects/${id}/bestellungen/${bestellung.id}`, { method: 'DELETE' });
      setBestellungen((list) => list.filter((b) => b.id !== bestellung.id));
      setCheckNote((prev) => (prev && prev.bestellung_id === bestellung.id ? null : prev));
      reload();
      toast(`Bestellung ${bestellung.bestellnummer} wurde gelöscht.`);
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setOrderActionBusy('');
    }
  }

  async function confirmDeleteDevice() {
    if (!deletingDevice) return;
    setDeviceDeleteBusy(true);
    setDeviceDeleteError('');
    try {
      await api(`/project-devices/${deletingDevice.id}`, { method: 'DELETE' });
      toast(`Gerät „${deletingDevice.device_name}“ wurde aus dem Projekt entfernt.`);
      setDeletingDevice(null);
      reload();
    } catch (err) {
      setDeviceDeleteError(err.message);
    } finally {
      setDeviceDeleteBusy(false);
    }
  }

  async function confirmDeleteMaterial() {
    if (!deletingMaterial) return;
    setMaterialDeleteBusy(true);
    setMaterialDeleteError('');
    try {
      await api(`/materials/${deletingMaterial.id}`, { method: 'DELETE' });
      toast(`Material „${deletingMaterial.name}“ wurde gelöscht.`);
      setDeletingMaterial(null);
      reload();
    } catch (err) {
      setMaterialDeleteError(err.message);
    } finally {
      setMaterialDeleteBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setDeleteError('');
    try {
      if (deleteTarget.kind === 'title') {
        await api(`/lv/titles/${deleteTarget.title.id}`, { method: 'DELETE' });
        toast('Titel wurde gelöscht.');
      } else if (deleteTarget.kind === 'item') {
        await api(`/lv/items/${deleteTarget.item.id}`, { method: 'DELETE' });
        toast('Position wurde gelöscht.');
      } else {
        await api(`/delivery-notes/${deleteTarget.note.id}`, { method: 'DELETE' });
        toast('Lieferschein wurde gelöscht.');
      }
      setDeleteTarget(null);
      reload();
    } catch (err) {
      setDeleteError(err.message);
    } finally {
      setDeleteBusy(false);
    }
  }

  if (loading) return <Loading label="Projekt wird geladen …" />;

  if (error || !project) {
    return (
      <div className="page">
        <div className="alert alert-error alert-row">
          <span>Projekt konnte nicht geladen werden: {error || 'Nicht gefunden.'}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
        <div className="detail-top">
          <Link to="/projekte" className="btn btn-ghost">
            <ArrowLeft size={16} /> Zurück zu Projekten
          </Link>
        </div>
      </div>
    );
  }

  const pct = projectProgress(project);
  const over = pct !== null && pct > 100;
  const smallDeviceCount = projectDevices.filter((d) => d.kind === 'kleingeraet').length;
  const materialRapportCount = materials.filter((m) => m.rapport).length;
  const deviceRapportCount = projectDevices.filter((d) => d.rapport).length;
  // Tage mit Rapport-Material („Verbucht am“ in deutscher Zeit) bzw. Rapport-Geräten (booked_on) – wie im Backend/PDF
  const rapportMaterialDates = new Set(
    materials.filter((m) => m.rapport).map((m) => berlinISODate(m.created_at))
  );
  const rapportDeviceDates = new Set(projectDevices.filter((d) => d.rapport).map((d) => d.booked_on));

  return (
    <div className="page project-detail">
      <div className="detail-top">
        <Link to="/projekte" className="btn btn-ghost btn-sm">
          <ArrowLeft size={16} /> Alle Projekte
        </Link>
      </div>

      <div className="card project-hero" style={{ '--c': project.color }}>
        <div className="project-hero-main">
          <div className="project-top">
            <span className="project-number">{project.project_number}</span>
            <StatusBadge status={project.status} />
          </div>
          <h2>{project.name}</h2>
          <div className="project-facts">
            {project.client && (
              <span>
                <Building2 size={15} /> {project.client}
              </span>
            )}
            {project.address && (
              <span>
                <MapPin size={15} /> {project.address}
              </span>
            )}
            <span>
              <Calendar size={15} />
              {project.start_date || project.end_date
                ? `${project.start_date ? fmtDate(project.start_date) : 'offen'} – ${project.end_date ? fmtDate(project.end_date) : 'offen'}`
                : 'Kein Zeitraum'}
            </span>
          </div>
          {project.description && <p className="project-desc-full">{project.description}</p>}
        </div>
        <div className="project-hero-side">
          <div className="detail-stats">
            <div className="detail-stat">
              <span>Geplant</span>
              <strong>{fmtNum(project.planned_hours, 1)} Std.</strong>
            </div>
            <div className="detail-stat">
              <span>Erfasst</span>
              <strong>{fmtNum(project.logged_hours, 1)} Std.</strong>
            </div>
            <div className="detail-stat">
              <span>Fortschritt</span>
              <strong className={over ? 'over-note' : ''}>{pct === null ? '–' : `${pct} %`}</strong>
            </div>
          </div>
          <div className="progress-bar">
            <div
              className={`progress-fill ${over ? 'is-over' : ''}`}
              style={{ width: `${Math.min(100, pct ?? 0)}%`, background: over ? undefined : project.color }}
            />
          </div>
          <div className="progress-sub">
            <span>
              {fmtNum(project.logged_hours, 1)} von {fmtNum(project.planned_hours, 0)} Std. erfasst
            </span>
            {over && <span className="over-note">über Plan</span>}
          </div>
        </div>
      </div>

      <ProjectWeather key={project.id} projectId={project.id} />

      {canPlan && (
        <CollapsibleCard
          section="cockpit"
          icon={<Gauge size={18} />}
          title="Baustellen-Cockpit"
          summary={cockpitSummary(cockpit)}
          actions={
            <>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={!cockpit || cockpitPdfBusy === 'zeitvorgabe'}
                onClick={() => downloadProjectPdf('zeitvorgabe')}
                title="Zeitvorgabeliste (LV-Positionen mit Zeitansatz und Soll-Stunden) als PDF herunterladen"
              >
                {cockpitPdfBusy === 'zeitvorgabe' ? (
                  <LoaderCircle size={15} className="spin" />
                ) : (
                  <Download size={15} />
                )}{' '}
                Zeitvorgabeliste
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                disabled={!cockpit || !cockpit.kalkulation || cockpitPdfBusy === 'bedarfsliste'}
                onClick={() => downloadProjectPdf('bedarfsliste')}
                title={
                  cockpit?.kalkulation
                    ? 'Bedarfsliste (Material, Pflanzen, Geräte usw. aus der Vorkalkulation) als PDF herunterladen'
                    : 'Erfordert eine mit dem Projekt verknüpfte Vorkalkulation'
                }
              >
                {cockpitPdfBusy === 'bedarfsliste' ? <LoaderCircle size={15} className="spin" /> : <Download size={15} />}{' '}
                Bedarfsliste
              </button>
            </>
          }
        >
          <ProjectCockpit
            cockpit={cockpit}
            loading={cockpitLoading}
            error={cockpitLoadError}
            pdfError={cockpitPdfError}
            onRetry={reload}
          />
        </CollapsibleCard>
      )}

      {/* Zeitenliste des Projekts: nur für Admin/Bauleiter sichtbar */}
      {canPlan && (
      <CollapsibleCard
        section="zeiten"
        icon={<Clock size={18} />}
        title="Zeitenliste"
        summary={
          <>
            {entrySummary.count} {entrySummary.count === 1 ? 'Eintrag' : 'Einträge'} aus der Zeiterfassung ·{' '}
            {fmtNum(entrySummary.total, 2)} Std. erfasst
            {entrySummary.open > 0 ? ` · davon ${fmtNum(entrySummary.open, 2)} Std. offen` : ''}
          </>
        }
      >
        {entries.length === 0 ? (
          <EmptyState
            icon={Clock}
            title="Noch keine Zeiten erfasst"
            text="Sobald Mitarbeiter Zeiten auf dieses Projekt buchen, erscheinen sie hier."
          />
        ) : (
          <div className="table-wrap">
            <table className="table table-times">
              <thead>
                <tr>
                  <th>Datum</th>
                  <th>Mitarbeiter</th>
                  <th>Zeit</th>
                  <th className="num">Stunden</th>
                  <th>Tätigkeit</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id} className={e.status === 'abgelehnt' ? 'row-rejected' : ''}>
                    <td className="nowrap">
                      <span className="cell-date">{fmtDateShort(e.date)}</span>
                    </td>
                    <td>
                      <span className="cell-user">
                        <Avatar name={e.user_name} color={e.user_color} size={28} />
                        {e.user_name}
                      </span>
                    </td>
                    <td className="nowrap">
                      {e.start_time && e.end_time ? (
                        <>
                          <span className="cell-time">
                            {e.start_time}–{e.end_time}
                          </span>
                          {e.break_minutes > 0 && <span className="cell-sub"> · {e.break_minutes} Min. Pause</span>}
                        </>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td className="num nowrap">
                      <strong>{fmtNum(e.hours, 2)} h</strong>
                    </td>
                    <td>
                      <span className="cell-activity">{e.activity || '–'}</span>
                      {e.note && <span className="cell-sub cell-block">{e.note}</span>}
                    </td>
                    <td>
                      <StatusBadge status={e.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CollapsibleCard>
      )}

      <CollapsibleCard
        section="bautagebuch"
        icon={<BookOpen size={18} />}
        title="Bautagebuch"
        initialOpen={initialSection === 'bautagebuch'}
        summary={
          <>
            {btDays.length} {btDays.length === 1 ? 'Tag' : 'Tage'} · {fmtNum(btTotals.recorded, 2)} h erfasst ·{' '}
            {fmtNum(btTotals.allocated, 2)} h verteilt
            {btTotals.open > 0 ? ` · ${fmtNum(btTotals.open, 2)} h offen` : ''}
            {btTotals.over > 0 ? ` · ${fmtNum(btTotals.over, 2)} h überverteilt` : ''}
            {btTotals.rapport > 0 ? ` · ${fmtNum(btTotals.rapport, 2)} h Rapportstunden` : ''}
          </>
        }
      >
        {btDays.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title="Noch keine Zeiten für das Bautagebuch"
            text="Sobald Mitarbeiter Zeiten auf dieses Projekt erfassen, können die Stunden hier den Positionen des Leistungsverzeichnisses, nicht vertraglichen Arbeiten oder Rapportstunden zugeordnet werden."
          />
        ) : (
          <div className="bt-days">
            {btDays.map((day) => (
              <BautagebuchDay
                key={day.date}
                projectId={project.id}
                day={day}
                hasRapport={
                  day.rapport_hours > 0 || rapportMaterialDates.has(day.date) || rapportDeviceDates.has(day.date)
                }
                canPlan={canPlan}
                onAssign={() => setBtModal({ day, allocation: null })}
                onEdit={(allocation) => setBtModal({ day, allocation })}
                onDelete={(allocation) => {
                  setBtDeleteError('');
                  setBtDeleting({ day, allocation });
                }}
                onNotesSaved={reload}
                onReview={(kind, d) => {
                  if (kind === 'reject') {
                    setBtRejectDay(d);
                    return;
                  }
                  setBtReviewError('');
                  setBtReview({ day: d, decision: kind === 'approve' ? 'genehmigt' : 'offen', kind });
                }}
              />
            ))}
          </div>
        )}
      </CollapsibleCard>

      <CollapsibleCard
        section="material"
        icon={<Package size={18} />}
        title="Materialliste"
        summary={
          <>
            {materials.length} {materials.length === 1 ? 'Materialposition' : 'Materialpositionen'} für dieses Projekt
            {materialRapportCount > 0 ? ` · davon ${materialRapportCount} Rapport` : ''}
          </>
        }
        actions={
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setMaterialModal({ material: null })}>
            <Plus size={15} /> Material hinzufügen
          </button>
        }
      >
        {materials.length === 0 ? (
          <EmptyState
            icon={Package}
            title="Noch kein Material erfasst"
            text="Füge Material für dieses Projekt hinzu – z. B. vom Lager, zum Lager oder von einem Lieferanten. Dasselbe Material kann mehrfach (z. B. an verschiedenen Tagen) verbucht werden. Für Materialien „Vom Lager“ oder „Zum Lager“ kannst du anschließend in der Spalte „Lieferschein“ einen Lieferschein erstellen."
            action={
              <button type="button" className="btn btn-primary" onClick={() => setMaterialModal({ material: null })}>
                <Plus size={16} /> Material hinzufügen
              </button>
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Material</th>
                  <th>Art</th>
                  <th className="num">Menge</th>
                  <th>Einheit</th>
                  {canPlan && (
                    <th className="num" title="Preis netto je Einheit – direkt in der Zeile bearbeitbar">
                      Preis / Einheit
                    </th>
                  )}
                  <th>Verbucht am</th>
                  <th>Rapport</th>
                  <th>Notiz</th>
                  <th>Lieferschein</th>
                  <th className="actions-col">Aktionen</th>
                </tr>
              </thead>
              <tbody>
                {materials.map((m) => {
                  const om = ORIGIN_META[m.origin] || { label: m.origin || '–', tone: 'gray' };
                  return (
                    <tr key={m.id}>
                      <td>
                        <span className="cell-activity">{m.name}</span>
                      </td>
                      <td>
                        <span className={`badge badge-${om.tone}`}>
                          <span className="badge-dot" />
                          {om.label}
                        </span>
                      </td>
                      <td className="num nowrap">
                        <strong>{fmtNum(m.quantity, 2)}</strong>
                      </td>
                      <td>{m.unit}</td>
                      {canPlan && (
                        <td className="num nowrap">
                          <InlinePriceInput
                            value={m.price}
                            busy={priceBusy === `material-${m.id}`}
                            label={`Preis je Einheit für ${m.name}`}
                            title="Preis netto je Einheit direkt bearbeiten – Enter oder Klick außerhalb speichert, Esc bricht ab"
                            onCommit={(price) => saveMaterialPrice(m, price)}
                          />
                        </td>
                      )}
                      <td className="nowrap">{fmtTimestampDate(m.created_at)}</td>
                      <td className="nowrap">
                        <RapportSwitch
                          checked={Boolean(m.rapport)}
                          busy={rapportBusy.has(`material-${m.id}`)}
                          onChange={(value) => toggleMaterialRapport(m, value)}
                          label={`Rapportleistung für Material ${m.name}`}
                        />
                      </td>
                      <td>{m.note ? m.note : <span className="muted">–</span>}</td>
                      <td className="nowrap">
                        {m.delivery_note_id ? (
                          <a
                            className="btn btn-sm btn-ghost"
                            href={deliveryNoteHref(m)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <FileText size={14} /> {deliveryNoteLinkLabel(m.delivery_note_kind)}
                          </a>
                        ) : m.origin === 'vom_lager' || m.origin === 'zum_lager' ? (
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            title="Lieferschein für dieses Material (und weitere Materialien desselben Tages) erstellen"
                            onClick={() => setNoteCreateFor(m)}
                          >
                            <Plus size={14} /> Lieferschein erstellen
                          </button>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                      <td className="actions-col">
                        <div className="row-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            title="Material bearbeiten"
                            onClick={() => setMaterialModal({ material: m })}
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-danger"
                            title="Material löschen"
                            onClick={() => {
                              setMaterialDeleteError('');
                              setDeletingMaterial(m);
                            }}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CollapsibleCard>

      <CollapsibleCard
        section="geraete"
        icon={<Wrench size={18} />}
        title="Geräteliste"
        summary={
          <>
            {projectDevices.length} {projectDevices.length === 1 ? 'Gerät' : 'Geräte'} für dieses Projekt
            {smallDeviceCount > 0
              ? ` · davon ${smallDeviceCount} ${smallDeviceCount === 1 ? 'Kleingerät' : 'Kleingeräte'}`
              : ''}
            {deviceRapportCount > 0 ? ` · davon ${deviceRapportCount} Rapport` : ''}
          </>
        }
        actions={
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setDeviceModal({ assignment: null })}>
            <Plus size={15} /> Gerät hinzufügen
          </button>
        }
      >
        {projectDevices.length === 0 ? (
          <EmptyState
            icon={Wrench}
            title="Noch keine Geräte"
            text="Füge dem Projekt Geräte aus der Geräteliste hinzu – hier auf der Projektseite oder über die Einsatzplanung. Dasselbe Gerät kann mehrfach (z. B. an verschiedenen Tagen) verbucht werden."
            action={
              <button type="button" className="btn btn-primary" onClick={() => setDeviceModal({ assignment: null })}>
                <Plus size={16} /> Gerät hinzufügen
              </button>
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Gerät</th>
                  <th>Art</th>
                  <th>Verbucht am</th>
                  <th className="num">Einsatzzeit</th>
                  {canPlan && (
                    <th className="num" title="Preis/Zeitwert des Geräts (€/h) – direkt in der Zeile bearbeitbar">
                      Preis / Zeitwert
                    </th>
                  )}
                  <th>Rapport</th>
                  <th>Notiz</th>
                  <th className="actions-col">Aktionen</th>
                </tr>
              </thead>
              <tbody>
                {projectDevices.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <span className="cell-activity">{d.device_name}</span>
                    </td>
                    <td>
                      <DeviceKindBadge kind={d.kind} />
                    </td>
                    <td className="nowrap">{fmtDate(d.booked_on)}</td>
                    <td className="num nowrap">
                      {d.hours !== null && d.hours !== undefined ? (
                        <strong>{fmtNum(d.hours, 2)} h</strong>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    {canPlan && (
                      <td className="num nowrap">
                        {d.kind === 'geraet' ? (
                          <InlinePriceInput
                            value={d.hourly_rate}
                            busy={priceBusy === `device-${d.id}`}
                            suffix="€/h"
                            max={100000}
                            label={`Preis/Zeitwert für ${d.device_name}`}
                            title="Preis/Zeitwert (€/h) direkt bearbeiten – gilt für die Geräteliste des Betriebs; Enter oder Klick außerhalb speichert, Esc bricht ab"
                            onCommit={(rate) => saveDevicePrice(d, rate)}
                          />
                        ) : (
                          <span className="muted" title="Kleingeräte werden pauschal erfasst – kein Preis/Zeitwert">
                            pauschal
                          </span>
                        )}
                      </td>
                    )}
                    <td className="nowrap">
                      <RapportSwitch
                        checked={Boolean(d.rapport)}
                        busy={rapportBusy.has(`device-${d.id}`)}
                        onChange={(value) => toggleDeviceRapport(d, value)}
                        label={`Rapportleistung für Gerät ${d.device_name}`}
                      />
                    </td>
                    <td>{d.note ? d.note : <span className="muted">–</span>}</td>
                    <td className="actions-col">
                      <div className="row-actions">
                        <button
                          type="button"
                          className="icon-btn"
                          title="Gerät bearbeiten"
                          onClick={() => setDeviceModal({ assignment: d })}
                        >
                          <Pencil size={16} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn icon-btn-danger"
                          title="Gerät entfernen"
                          onClick={() => {
                            setDeviceDeleteError('');
                            setDeletingDevice(d);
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
      </CollapsibleCard>

      {canPlan && (
        <CollapsibleCard
          section="bestellungen"
          icon={<ShoppingCart size={18} />}
          title="Bestellungen / Preisvereinbarungen"
          summary={
            <>
              {bestellungen.length} {bestellungen.length === 1 ? 'Bestellung' : 'Bestellungen'}
              {aktiveBestellungen > 0 ? ` · ${aktiveBestellungen} aktiv` : ''}
              {bestellSumme > 0 ? (
                <>
                  {' '}
                  · Netto <strong>{fmtEuro(bestellSumme)}</strong>
                </>
              ) : null}
            </>
          }
          actions={
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setOrderModalOpen(true)}
              disabled={bestellQuellen.length === 0}
              title={
                bestellQuellen.length === 0
                  ? 'Keine Angebotspreise in den Preisanfragen der verknüpften Vorkalkulation vorhanden'
                  : 'Bestellung / Preisvereinbarung aus den Angebotspreisen einer Preisanfrage anlegen'
              }
            >
              <Plus size={15} /> Bestellung anlegen
            </button>
          }
        >
          {bestellungen.length === 0 ? (
            <EmptyState
              icon={ShoppingCart}
              title="Noch keine Bestellungen"
              text={
                bestellQuellen.length === 0
                  ? 'Für die verknüpfte Vorkalkulation sind noch keine Angebotspreise in Preisanfragen erfasst. Sobald Angebots-EP im Preisspiegel hinterlegt sind, lassen sich hier Bestellungen / Preisvereinbarungen anlegen.'
                  : 'Lege aus den Angebotspreisen einer Preisanfrage der verknüpften Vorkalkulation eine Bestellung / Preisvereinbarung an – mit Bestellnummer, PDF und Status.'
              }
              action={
                bestellQuellen.length > 0 ? (
                  <button type="button" className="btn btn-primary" onClick={() => setOrderModalOpen(true)}>
                    <Plus size={16} /> Bestellung anlegen
                  </button>
                ) : null
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="table bestell-table">
                <thead>
                  <tr>
                    <th>Bestellnr.</th>
                    <th>Lieferant</th>
                    <th>Datum</th>
                    <th className="num">Positionen</th>
                    <th className="num">Netto</th>
                    <th>Status</th>
                    <th className="actions-col">Aktionen</th>
                  </tr>
                </thead>
                <tbody>
                  {bestellungen.map((b) => (
                    <tr key={b.id}>
                      <td className="nowrap">
                        <strong>{b.bestellnummer}</strong>
                      </td>
                      <td>
                        <span className="cell-activity">{b.supplier_name}</span>
                        {b.supplier_contact && <span className="cell-sub cell-block">{b.supplier_contact}</span>}
                      </td>
                      <td className="nowrap">{fmtDate(b.order_date)}</td>
                      <td className="num nowrap">{b.item_count}</td>
                      <td className="num nowrap">
                        <strong>{fmtEuro(b.net_total)}</strong>
                      </td>
                      <td>
                        <span className={`badge badge-${b.status === 'storniert' ? 'red' : 'green'}`}>
                          <span className="badge-dot" />
                          {b.status === 'storniert' ? 'Storniert' : 'Bestellt'}
                        </span>
                      </td>
                      <td className="actions-col">
                        <div className="row-actions">
                          <a
                            className="btn btn-sm btn-ghost"
                            href={`/api/projects/${project.id}/bestellungen/${b.id}/pdf`}
                            target="_blank"
                            rel="noreferrer"
                            title={`Bestellung ${b.bestellnummer} als PDF`}
                          >
                            <FileText size={14} /> PDF
                          </a>
                          <button
                            type="button"
                            className="btn btn-sm btn-ghost"
                            disabled={Boolean(orderActionBusy)}
                            onClick={() => toggleBestellungStatus(b)}
                          >
                            {b.status === 'storniert' ? 'Reaktivieren' : 'Stornieren'}
                          </button>
                          <button
                            type="button"
                            className="icon-btn icon-btn-danger"
                            title="Bestellung löschen"
                            disabled={Boolean(orderActionBusy)}
                            onClick={() => deleteBestellung(b)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CollapsibleCard>
      )}

      <BauakteCard
        notes={notes}
        projectFiles={projectFiles}
        canPlan={canPlan}
        canDeleteNote={canDeleteNote}
        initialCategory={initialSection === 'fotos' ? 'bild' : 'alle'}
        onOpenNote={(n) => setViewer(n)}
        onDeleteNote={(n) => {
          setDeleteError('');
          setDeleteTarget({ kind: 'note', note: n });
        }}
        onOpenFile={(f) => {
          setFileVisError('');
          setFileViewer(f);
        }}
        onAddFile={(kind, files = null) => setFileUpload({ kind, files })}
      />

      {canPlan && (
        <CollapsibleCard
          section="aufmass"
          icon={<Ruler size={18} />}
          title="Aufmaß / Mengennachweis"
          summary="Aufmaßblätter erfassen · Zeilen mit LV-Positionen verknüpfen · Mengen abgleichen"
          initialOpen={initialSection === 'aufmass'}
        >
          <ProjektAufmass projectId={project.id} />
        </CollapsibleCard>
      )}

      {canPlan && (
        <CollapsibleCard
          section="nachtraege"
          icon={<FileText size={18} />}
          title="Nachträge"
          summary="Nachträge mit Begründung und Status (Entwurf, eingereicht, beauftragt, abgelehnt)"
          initialOpen={initialSection === 'nachtraege'}
        >
          <ProjektNachtraege projectId={project.id} />
        </CollapsibleCard>
      )}

      <CollapsibleCard
        section="lv"
        icon={<ListChecks size={18} />}
        title="Leistungsverzeichnis"
        summary={
          <>
            {lvTitleCount} {lvTitleCount === 1 ? 'Gliederungspunkt' : 'Gliederungspunkte'} · {lvPositionCount}{' '}
            {lvPositionCount === 1 ? 'Position' : 'Positionen'}
            {lvHoursTotal > 0 && (
              <>
                {' '}
                · {fmtNum(lvHoursTotal, 2)} h
              </>
            )}
            {canPlan && lvHasPrices && (
              <>
                {' '}
                · Summe <strong>{fmtEuro(lvTotal)}</strong>
              </>
            )}
          </>
        }
        actions={
          canPlan ? (
            <>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => setLexwareModalOpen(true)}
                disabled={lvPositionCount === 0}
                title={
                  lvPositionCount === 0
                    ? 'Zuerst LV-Positionen anlegen – danach als Rechnungsentwurf an Lexware Office übergeben'
                    : 'LV-Positionen als Rechnungsentwurf an Lexware Office übergeben (finalisiert wird in Lexware Office)'
                }
              >
                <ExternalLink size={15} /> Rechnung in Lexware Office
              </button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setGaebOpen(true)}>
                <Upload size={15} /> GAEB importieren
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setLvCopyOpen(true)}
                title="LV aus einem anderen Projekt, einer Vorlage oder einzelne Positionen übernehmen"
              >
                <Copy size={15} /> LV kopieren / übernehmen
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setLvVorlageOpen(true)}
                disabled={lvPositionCount === 0}
                title={
                  lvPositionCount === 0
                    ? 'Zuerst LV-Positionen anlegen – danach als Vorlage speichern'
                    : 'Aktuelles LV als Vorlage für andere Projekte speichern'
                }
              >
                <Save size={15} /> Als Vorlage
              </button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setLvVerlaufOpen(true)}>
                <History size={15} /> Verlauf
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setTitleModal({ title: null, parentId: '' })}
              >
                <Plus size={15} /> Titel hinzufügen
              </button>
            </>
          ) : null
        }
      >

        <div className="lv-header-box">
          <div className="lv-header-top">
            <span className="lv-header-title">
              <Building2 size={15} /> Projekt- &amp; Vergabekopf
            </span>
            {canPlan && (
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setHeaderModalOpen(true)}>
                <Pencil size={14} /> Kopfdaten bearbeiten
              </button>
            )}
          </div>
          <dl className="lv-header-grid">
            <div>
              <dt>Bauvorhaben</dt>
              <dd>{lvHeader.project_name || '–'}</dd>
            </div>
            <div>
              <dt>Auftraggeber</dt>
              <dd>{lvHeader.client || '–'}</dd>
            </div>
            <div>
              <dt>Bieter / Auftragnehmer</dt>
              <dd>{lvHeader.bidder || '–'}</dd>
            </div>
            <div>
              <dt>Vergabenummer</dt>
              <dd>{lvHeader.tender_number || '–'}</dd>
            </div>
            <div>
              <dt>Phase</dt>
              <dd>{phaseLabel(lvHeader.phase)}</dd>
            </div>
            <div>
              <dt>Währung / USt.</dt>
              <dd>
                {lvHeader.currency || 'EUR'}
                {lvHeader.tax_rate !== null && lvHeader.tax_rate !== undefined
                  ? ` · ${fmtNum(lvHeader.tax_rate, 2)} % USt.`
                  : ''}
              </dd>
            </div>
          </dl>
        </div>

        {canPlan && lexwareHandovers.length > 0 && (
          <div className="lv-lexware-handovers">
            <div className="lv-lexware-handovers-head">
              <span className="lv-lexware-handovers-title">
                <ExternalLink size={14} /> Übergaben an Lexware Office
              </span>
              <span className="cell-sub">Rechnungsentwürfe – Finalisierung und Nummerierung in Lexware Office</span>
            </div>
            <ul>
              {lexwareHandovers.map((h) => (
                <li key={h.id}>
                  <span>
                    <strong>{fmtEuro(h.net_total)} netto</strong> · {h.item_count} {h.item_count === 1 ? 'Position' : 'Positionen'} ·{' '}
                    {fmtDate(h.issue_date)}
                    {h.created_by_name ? ` · ${h.created_by_name}` : ''}
                  </span>
                  {h.edit_url && (
                    <a className="btn btn-sm btn-ghost" href={h.edit_url} target="_blank" rel="noreferrer">
                      Entwurf öffnen <ExternalLink size={13} />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {lvTitleCount === 0 ? (
          <EmptyState
            icon={ListChecks}
            title="Noch kein Leistungsverzeichnis"
            text={
              canPlan
                ? 'Importiere eine GAEB-Datei (.x83/.x84 …, .d83 …, .p83 …) oder lege Gliederungsebenen (Los / Titel / Untertitel) und Positionen mit Mengen und Einheiten manuell an.'
                : 'Für dieses Projekt wurde noch kein Leistungsverzeichnis angelegt.'
            }
            action={
              canPlan ? (
                <div className="empty-actions">
                  <button type="button" className="btn btn-ghost" onClick={() => setGaebOpen(true)}>
                    <Upload size={16} /> GAEB importieren
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setTitleModal({ title: null, parentId: '' })}
                  >
                    <Plus size={16} /> Titel hinzufügen
                  </button>
                </div>
              ) : null
            }
          />
        ) : (
          <div className="lv-list">
            {lvTitles.map((t) => (
              <LvTitleNode
                key={t.id}
                node={t}
                depth={0}
                canPlan={canPlan}
                actualHoursByItem={lvActualHours}
                onAddItem={(node) => setItemModal({ title: node, item: null })}
                onAddChild={(node) => setTitleModal({ title: null, parentId: node.id })}
                onEditTitle={(node) => setTitleModal({ title: node })}
                onDeleteTitle={(node) => {
                  setDeleteError('');
                  setDeleteTarget({ kind: 'title', title: node });
                }}
                onEditItem={(node, it) => setItemModal({ title: node, item: it })}
                onDeleteItem={(node, it) => {
                  setDeleteError('');
                  setDeleteTarget({ kind: 'item', title: node, item: it });
                }}
              />
            ))}
          </div>
        )}
      </CollapsibleCard>

      {titleModal && (
        <LvTitleModal
          projectId={project.id}
          title={titleModal.title}
          defaultParentId={titleModal.parentId || ''}
          titles={lvTitles}
          onClose={() => setTitleModal(null)}
          onSaved={reload}
        />
      )}

      {itemModal && (
        <LvItemModal title={itemModal.title} item={itemModal.item} onClose={() => setItemModal(null)} onSaved={reload} />
      )}

      {headerModalOpen && (
        <LvHeaderModal
          projectId={project.id}
          header={lvHeader}
          onClose={() => setHeaderModalOpen(false)}
          onSaved={reload}
        />
      )}

      {gaebOpen && (
        <LvGaebImportModal
          project={project}
          existingTitles={lvTitleCount}
          existingPositions={lvPositionCount}
          onClose={() => setGaebOpen(false)}
          onSaved={reload}
        />
      )}

      {lvCopyOpen && (
        <LvCopyModal
          projectId={project.id}
          onClose={() => setLvCopyOpen(false)}
          onSaved={(res) => {
            if (res?.titles) setLvTitles(res.titles);
            if (res?.header) setLvHeader(res.header);
            reload();
          }}
        />
      )}

      {lvVorlageOpen && (
        <LvVorlageModal projectId={project.id} onClose={() => setLvVorlageOpen(false)} onSaved={reload} />
      )}

      {lvVerlaufOpen && (
        <VerlaufModal
          title="Verlauf des Leistungsverzeichnisses"
          subtitle={`${project.project_number ? `${project.project_number} · ` : ''}${project.name}`}
          path={`/lv/historie?project_id=${project.id}`}
          onClose={() => setLvVerlaufOpen(false)}
        />
      )}

      {lexwareModalOpen && (
        <LexwareInvoiceModal
          project={project}
          lvHeader={lvHeader}
          lvTitles={lvTitles}
          onClose={() => setLexwareModalOpen(false)}
          onCreated={reload}
        />
      )}

      {btModal && (
        <BautagebuchModal
          projectId={project.id}
          day={btModal.day}
          allocation={btModal.allocation}
          lvTitles={lvTitles}
          onClose={() => setBtModal(null)}
          onSaved={reload}
        />
      )}

      {btRejectDay && (
        <BautagebuchRejectModal
          projectId={project.id}
          day={btRejectDay}
          onClose={() => setBtRejectDay(null)}
          onSaved={reload}
        />
      )}

      {btReview && (
        <ConfirmDialog
          title={
            btReview.kind === 'approve'
              ? 'Bautagebuch-Tag genehmigen?'
              : btReview.day.review_status === 'genehmigt'
                ? 'Genehmigung zurücknehmen?'
                : 'Ablehnung zurücksetzen?'
          }
          confirmLabel={
            btReview.kind === 'approve'
              ? 'Genehmigen'
              : btReview.day.review_status === 'genehmigt'
                ? 'Genehmigung zurücknehmen'
                : 'Zurücksetzen'
          }
          busy={btReviewBusy}
          error={btReviewError}
          onCancel={() => setBtReview(null)}
          onConfirm={confirmBtReview}
        >
          {btReview.kind === 'approve' ? (
            <>
              <p>
                Soll der Bautagebuch-Tag <strong>{fmtDateLong(btReview.day.date)}</strong> geprüft und genehmigt werden?
              </p>
              {btReview.day.open_hours > 0 && (
                <p className="muted">
                  Achtung: Es sind noch {fmtNum(btReview.day.open_hours, 2)} h keinem Eintrag zugeordnet.
                </p>
              )}
              <p className="muted">
                Nach der Genehmigung ist der Tag gesperrt – Änderungen an Zuordnungen und Eintragungen sind erst nach
                dem Zurücknehmen der Genehmigung wieder möglich. Das Bautagebuch-PDF steht ab der Genehmigung zur
                Verfügung.
              </p>
            </>
          ) : btReview.day.review_status === 'genehmigt' ? (
            <>
              <p>
                Soll die Genehmigung für den Bautagebuch-Tag <strong>{fmtDateLong(btReview.day.date)}</strong>{' '}
                zurückgenommen werden?
              </p>
              <p className="muted">Der Tag gilt danach wieder als ungeprüft und ist wieder bearbeitbar.</p>
            </>
          ) : (
            <>
              <p>
                Soll die Ablehnung für den Bautagebuch-Tag <strong>{fmtDateLong(btReview.day.date)}</strong>{' '}
                zurückgesetzt werden?
              </p>
              <p className="muted">Der Tag gilt danach wieder als ungeprüft.</p>
            </>
          )}
        </ConfirmDialog>
      )}

      {btDeleting && (
        <ConfirmDialog
          title="Zuordnung löschen?"
          confirmLabel="Zuordnung löschen"
          busy={btDeleteBusy}
          error={btDeleteError}
          onCancel={() => setBtDeleting(null)}
          onConfirm={confirmDeleteBt}
        >
          <p>
            Soll die Zuordnung{' '}
            <strong>{allocationText(btDeleting.allocation)}</strong> über{' '}
            <strong>{fmtNum(btDeleting.allocation.hours, 2)} h</strong> am {fmtDateShort(btDeleting.day.date)} wirklich
            gelöscht werden?
          </p>
          <p className="muted">Die Stunden stehen danach wieder als „offen“ zur Verteilung zur Verfügung.</p>
        </ConfirmDialog>
      )}

      {noteCreateFor && (
        <MaterialDeliveryNoteModal
          project={project}
          materials={materials}
          material={noteCreateFor}
          onClose={() => setNoteCreateFor(null)}
          onSaved={reload}
        />
      )}

      {deviceModal && (
        <ProjectDeviceModal
          project={project}
          devices={devices}
          assignment={deviceModal.assignment}
          onClose={() => setDeviceModal(null)}
          onSaved={reload}
        />
      )}

      {materialModal && (
        <MaterialFormModal
          material={materialModal.material}
          projects={[project]}
          defaultProjectId={project.id}
          canPrice={canPlan}
          onClose={() => setMaterialModal(null)}
          onSaved={reload}
        />
      )}

      {deletingMaterial && (
        <ConfirmDialog
          title="Material löschen?"
          confirmLabel="Material löschen"
          busy={materialDeleteBusy}
          error={materialDeleteError}
          onCancel={() => setDeletingMaterial(null)}
          onConfirm={confirmDeleteMaterial}
        >
          <p>
            Soll das Material <strong>„{deletingMaterial.name}“</strong> ({fmtNum(deletingMaterial.quantity, 2)}{' '}
            {deletingMaterial.unit}) wirklich gelöscht werden?
          </p>
          <p className="muted">
            {deletingMaterial.origin === 'zum_lager'
              ? 'Die dem Lager gutgeschriebene Menge wird wieder abgezogen (nie unter 0).'
              : 'Der Eintrag wird dauerhaft entfernt.'}{' '}
            Ein verknüpfter Lieferschein bleibt in der Bauakte erhalten.
          </p>
        </ConfirmDialog>
      )}

      {deletingDevice && (
        <ConfirmDialog
          title="Gerät entfernen?"
          confirmLabel="Gerät entfernen"
          busy={deviceDeleteBusy}
          error={deviceDeleteError}
          onCancel={() => setDeletingDevice(null)}
          onConfirm={confirmDeleteDevice}
        >
          <p>
            Soll die Buchung von <strong>„{deletingDevice.device_name}“</strong> (Verbucht am{' '}
            {fmtDate(deletingDevice.booked_on)}) aus der Geräteliste von <strong>{project.name}</strong> entfernt werden?
          </p>
          <p className="muted">
            Weitere Buchungen desselben Geräts, Einsätze in der Einsatzplanung und das Gerät in der Firmen-Geräteliste
            bleiben bestehen.
          </p>
        </ConfirmDialog>
      )}

      {fileUpload && (
        <BauakteUploadModal
          projectId={project.id}
          kind={fileUpload.kind}
          canPlan={canPlan}
          bestellungen={bestellungen}
          initialFiles={fileUpload.files || null}
          onClose={() => setFileUpload(null)}
          onSaved={reload}
        />
      )}

      {fileViewer && (
        <ProjectFileViewer
          file={fileViewer}
          canDelete={canDeleteProjectFile(fileViewer)}
          canManage={canPlan}
          onClose={() => {
            setFileViewer(null);
            setFileVisError('');
          }}
          onDelete={(f) => {
            setFileDeleteError('');
            setDeletingFile(f);
            setFileViewer(null);
            setFileVisError('');
          }}
          onToggleVisibility={toggleFileVisibility}
          visibilityBusy={fileVisBusy}
          visibilityError={fileVisError}
        />
      )}

      {deletingFile && (
        <ConfirmDialog
          title="Datei löschen?"
          confirmLabel="Datei löschen"
          busy={fileDeleteBusy}
          error={fileDeleteError}
          onCancel={() => setDeletingFile(null)}
          onConfirm={confirmDeleteFile}
        >
          <p>
            Soll <strong>„{deletingFile.title || deletingFile.filename}“</strong> wirklich gelöscht werden?
          </p>
          <p className="muted">Die Datei wird dauerhaft entfernt.</p>
        </ConfirmDialog>
      )}

      {viewer &&
        (viewer.kind === 'stock' ? (
          <StockNoteViewer
            note={viewer}
            canDelete={canDeleteNote(viewer)}
            onClose={() => setViewer(null)}
            onDelete={(n) => {
              setDeleteError('');
              setDeleteTarget({ kind: 'note', note: n });
              setViewer(null);
            }}
          />
        ) : (
          <DeliveryNoteViewer
            note={viewer}
            projectId={project.id}
            canDelete={canDeleteNote(viewer)}
            canPlan={canPlan}
            onCheck={(n) => setCheckNote(n)}
            onClose={() => setViewer(null)}
            onDelete={(n) => {
              setDeleteError('');
              setDeleteTarget({ kind: 'note', note: n });
              setViewer(null);
            }}
          />
        ))}

      {orderModalOpen && canPlan && (
        <BestellungCreateModal
          projectId={project.id}
          quellen={bestellQuellen}
          onClose={() => setOrderModalOpen(false)}
          onSaved={() => reload()}
        />
      )}

      {checkNote && (
        <DeliveryNoteCheckModal
          note={checkNote}
          bestellung={bestellungen.find((b) => b.id === checkNote.bestellung_id) || null}
          onClose={() => setCheckNote(null)}
          onSaved={handleNoteChecked}
        />
      )}

      {deleteTarget && (
        <ConfirmDialog
          title={
            deleteTarget.kind === 'title'
              ? 'Titel löschen?'
              : deleteTarget.kind === 'item'
                ? 'Position löschen?'
                : 'Lieferschein löschen?'
          }
          confirmLabel={
            deleteTarget.kind === 'title'
              ? 'Titel löschen'
              : deleteTarget.kind === 'item'
                ? 'Position löschen'
                : 'Lieferschein löschen'
          }
          busy={deleteBusy}
          error={deleteError}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDelete}
        >
          {deleteTarget.kind === 'title' ? (
            (() => {
              const c = countLv([deleteTarget.title]);
              const subCount = c.titles - 1;
              return (
                <>
                  <p>
                    Soll der Titel <strong>„{deleteTarget.title.name}“</strong>
                    {subCount > 0 ? ` mit seinen ${subCount} ${subCount === 1 ? 'Untertitel' : 'Untertiteln'}` : ''} und{' '}
                    {c.items} {c.items === 1 ? 'Position' : 'Positionen'} wirklich gelöscht werden?
                  </p>
                  <p className="muted">Das kann nicht rückgängig gemacht werden.</p>
                </>
              );
            })()
          ) : deleteTarget.kind === 'item' ? (
            <p>
              Soll die Position <strong>„{deleteTarget.item.description}“</strong> wirklich gelöscht werden?
            </p>
          ) : (
            <>
              <p>
                Soll der Lieferschein <strong>„{deleteTarget.note.title || deleteTarget.note.filename}“</strong> wirklich gelöscht werden?
              </p>
              <p className="muted">
                {deleteTarget.note.kind === 'stock'
                  ? 'Der Lieferschein wird dauerhaft entfernt; die Mengen gehen zurück ins Lagermaterial.'
                  : 'Das Bild wird dauerhaft entfernt.'}
              </p>
            </>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
