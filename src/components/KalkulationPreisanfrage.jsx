import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Download,
  FileText,
  Mail,
  Plus,
  RefreshCw,
  Send,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { fmtDate, fmtEuro, fmtEuroUnit, fmtNum } from '../lib/format.js';
import { useToast } from '../hooks/useToast.js';
import { EmptyState, Field, Loading, Modal } from './ui.jsx';

const STATUS_LABELS = {
  offen: 'offen',
  angefragt: 'angefragt',
  angebot: 'Angebot erhalten',
};

function bidderDisplayName(kalk) {
  const raw = String(kalk?.bidder || 'Sebastian Abel').trim();
  return raw.split(',')[0].trim() || 'Sebastian Abel';
}

function toDateDe(value) {
  if (!value) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : '';
}

function defaultSubject(kalk, pf) {
  if (pf.subject && String(pf.subject).trim()) return String(pf.subject).trim();
  const project = pf.project_name || kalk.project_name || kalk.title || '';
  const tender = pf.tender_number || kalk.tender_number || '';
  return `Preisanfrage${project ? ` – ${project}` : ''}${tender ? ` (${tender})` : ''}`;
}

// E-Mail-Text ohne Positionsliste (Positionen stehen in den Anhängen PDF und GAEB)
function buildEmailBody(kalk, pf, contactName = '') {
  const message = (pf.message || '').trim();
  const due = pf.due_date ? toDateDe(pf.due_date) : '';
  if (message) {
    return [
      `Guten Tag${contactName ? ` ${contactName}` : ''},`,
      '',
      message,
      ...(due ? ['', `Antwortfrist: ${due}`] : []),
      '',
      'Mit freundlichen Grüßen',
      bidderDisplayName(kalk),
    ].join('\n');
  }
  const project = pf.project_name || kalk.project_name || kalk.title || '';
  return [
    `Guten Tag${contactName ? ` ${contactName}` : ''},`,
    '',
    `für das Projekt „${project}“ bitten wir Sie um Ihre Preisangabe (netto je Einheit) für die angefragten Positionen.`,
    `Bitte tragen Sie Einheitspreis und Gesamtpreis ein und senden Sie uns Ihre Rückmeldung${
      due ? ` bis zum ${due}` : ''
    }.`,
    '',
    'Für Rückfragen stehen wir Ihnen gerne zur Verfügung.',
    ...(due ? ['', `Antwortfrist: ${due}`] : []),
    '',
    'Mit freundlichen Grüßen',
    bidderDisplayName(kalk),
  ].join('\n');
}

function supplierOfferTotal(item, supplier) {
  let sum = 0;
  let any = false;
  for (const p of item.positions || []) {
    const off = (supplier.offers || {})[String(p.id)] || (supplier.offers || {})[p.id];
    if (!off || off.unit_price === null || off.unit_price === undefined || off.unit_price === '') continue;
    const price = Number(off.unit_price);
    if (!Number.isFinite(price)) continue;
    const qty =
      off.offered_quantity !== null && off.offered_quantity !== undefined && off.offered_quantity !== ''
        ? Number(off.offered_quantity)
        : Number(p.quantity) || 0;
    if (!Number.isFinite(qty)) continue;
    sum += price * qty;
    any = true;
  }
  return any ? sum : null;
}

function inquiryOfferComparison(item) {
  const offers = (item.suppliers || [])
    .map((s) => ({ name: s.supplier_name, total: supplierOfferTotal(item, s) }))
    .filter((o) => o.total !== null)
    .sort((a, b) => a.total - b.total);
  return { offers, best: offers[0] || null, worst: offers.length > 1 ? offers[offers.length - 1] : null };
}

function initOfferDraft(pf) {  const draft = {};
  for (const s of pf.suppliers || []) {
    draft[s.id] = {};
    for (const p of pf.positions || []) {
      const o = (s.offers || {})[String(p.id)] || (s.offers || {})[p.id] || {};
      draft[s.id][p.id] = {
        unit_price: o.unit_price !== null && o.unit_price !== undefined ? String(o.unit_price) : '',
        offered_quantity:
          o.offered_quantity !== null && o.offered_quantity !== undefined ? String(o.offered_quantity) : '',
        note: o.note || '',
      };
    }
  }
  return draft;
}

function initStatusDraft(pf) {
  return Object.fromEntries((pf.suppliers || []).map((s) => [s.id, s.status || 'offen']));
}

function initMetaDraft(pf) {
  return {
    title: pf.title || '',
    subject: pf.subject || '',
    message: pf.message || '',
    due_date: pf.due_date || '',
  };
}

export default function KalkulationPreisanfrage({ kalk, onClose }) {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [preisanfragen, setPreisanfragen] = useState([]);
  const [bestellungen, setBestellungen] = useState([]);
  const [selectedPfIds, setSelectedPfIds] = useState([]);
  const [lieferanten, setLieferanten] = useState([]);

  const [mode, setMode] = useState('list');
  const [pf, setPf] = useState(null);
  const [metaDraft, setMetaDraft] = useState({ title: '', subject: '', message: '', due_date: '' });
  const [statusDraft, setStatusDraft] = useState({});
  const [offerDraft, setOfferDraft] = useState({});
  const [busy, setBusy] = useState('');
  const [orderBusy, setOrderBusy] = useState('');
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');

  const [createForm, setCreateForm] = useState({
    title: '',
    subject: '',
    message: '',
    due_date: '',
    positionIds: [],
    supplierIds: [],
  });

  useEffect(() => {
    let alive = true;
    Promise.all([
      api(`/kalkulation/${kalk.id}/preisanfragen`),
      api('/addresses?type=lieferant'),
      api(`/kalkulation/${kalk.id}/bestellungen`),
    ])
      .then(([pfRes, addrRes, orderRes]) => {
        if (!alive) return;
        setPreisanfragen(pfRes.preisanfragen || []);
        setLieferanten((addrRes.addresses || []).filter((a) => a.type === 'lieferant'));
        setBestellungen(orderRes.bestellungen || []);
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
  }, [kalk.id, reloadKey]);

  const kalkPositions = kalk.positions || [];
  const suppliersWithEmail = useMemo(() => lieferanten.filter((l) => l.email && l.email.trim()), [lieferanten]);
  const selectedExisting = useMemo(
    () => selectedPfIds.filter((id) => preisanfragen.some((p) => p.id === id)),
    [selectedPfIds, preisanfragen]
  );
  const allSelected = preisanfragen.length > 0 && selectedExisting.length === preisanfragen.length;
  const pfBestellungen = useMemo(
    () => (pf ? bestellungen.filter((b) => b.preisanfrage_id === pf.id) : []),
    [bestellungen, pf]
  );

  function togglePfSelection(id) {
    setSelectedPfIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  function toggleAllPfSelection() {
    setSelectedPfIds(allSelected ? [] : preisanfragen.map((p) => p.id));
  }

  function openComparisonPdf() {
    if (selectedExisting.length === 0) {
      toast('Bitte mindestens eine Preisanfrage für den Preisspiegel auswählen.');
      return;
    }
    const ids = preisanfragen.filter((p) => selectedExisting.includes(p.id)).map((p) => p.id);
    window.open(`/api/kalkulation/${kalk.id}/preisspiegel-pdf?ids=${ids.join(',')}`, '_blank', 'noopener');
  }

  function reloadList() {
    setReloadKey((k) => k + 1);
  }

  function openDetail(nextPf, { keepDrafts = false } = {}) {
    setPf(nextPf);
    if (!keepDrafts) {
      setMetaDraft(initMetaDraft(nextPf));
      setOfferDraft(initOfferDraft(nextPf));
      setStatusDraft(initStatusDraft(nextPf));
    }
    setMode('detail');
    setFormError('');
    setNotice('');
  }

  function updateDraftMeta(key, value) {
    setMetaDraft((m) => ({ ...m, [key]: value }));
  }

  function updateOffer(supplierId, positionId, field, value) {
    setOfferDraft((d) => ({
      ...d,
      [supplierId]: {
        ...(d[supplierId] || {}),
        [positionId]: {
          ...((d[supplierId] || {})[positionId] || { unit_price: '', offered_quantity: '', note: '' }),
          [field]: value,
        },
      },
    }));
    if (field === 'unit_price' && String(value).trim() !== '') {
      setStatusDraft((s) => (s[supplierId] === 'angebot' ? s : { ...s, [supplierId]: 'angebot' }));
    }
  }

  function startCreate() {
    const defaultTitle = pf?.title ? pf.title : '';
    setCreateForm({
      title: defaultTitle,
      subject: '',
      message: '',
      due_date: '',
      positionIds: [],
      supplierIds: [],
    });
    setFormError('');
    setNotice('');
    setMode('create');
  }

  function toggleListValue(list, value) {
    return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
  }

  async function submitCreate(e) {
    e.preventDefault();
    setFormError('');
    if (createForm.positionIds.length === 0) return setFormError('Bitte mindestens eine Position auswählen.');
    if (createForm.supplierIds.length === 0) return setFormError('Bitte mindestens einen Lieferanten auswählen.');
    setBusy('create');
    try {
      const res = await api(`/kalkulation/${kalk.id}/preisanfragen`, {
        method: 'POST',
        body: {
          title: createForm.title,
          subject: createForm.subject,
          message: createForm.message,
          due_date: createForm.due_date,
          position_ids: createForm.positionIds,
          supplier_ids: createForm.supplierIds,
        },
      });
      toast('Preisanfrage wurde angelegt.');
      setPreisanfragen((list) => [res.preisanfrage, ...list]);
      openDetail(res.preisanfrage);
      reloadList();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function savePreisspiegel(opts = {}) {
    if (!pf) return null;
    const silent = Boolean(opts && opts.silent === true);
    setFormError('');
    if (!silent) setNotice('');
    setBusy('save');
    try {
      const res = await api(`/kalkulation/preisanfragen/${pf.id}`, {
        method: 'PUT',
        body: {
          ...metaDraft,
          suppliers: pf.suppliers.map((s) => ({
            id: s.id,
            status: statusDraft[s.id] || 'offen',
            offers: pf.positions.map((p) => {
              const o = (offerDraft[s.id] || {})[p.id] || {};
              return {
                position_id: p.id,
                unit_price: o.unit_price ?? '',
                offered_quantity: o.offered_quantity ?? '',
                note: o.note ?? '',
              };
            }),
          })),
        },
      });
      if (!silent) toast('Preisanfrage wurde gespeichert.');
      setPreisanfragen((list) => list.map((x) => (x.id === res.preisanfrage.id ? res.preisanfrage : x)));
      openDetail(res.preisanfrage);
      return res.preisanfrage;
    } catch (err) {
      setFormError(err.message);
      return null;
    } finally {
      setBusy('');
    }
  }

  // Bestellung / Preisvereinbarung aus den Angebotspreisen eines Lieferanten anlegen (speichert zuerst den Preisspiegel)
  async function createBestellung(supplier) {
    if (!pf || orderBusy || busy) return;
    setFormError('');
    setNotice('');
    const saved = await savePreisspiegel({ silent: true });
    if (!saved) return;
    setOrderBusy(`new-${supplier.id}`);
    try {
      const res = await api(`/kalkulation/${kalk.id}/bestellungen`, {
        method: 'POST',
        body: { preisanfrage_id: saved.id, supplier_id: supplier.id },
      });
      setBestellungen((list) => [res.bestellung, ...list]);
      toast(`Bestellung ${res.bestellung.bestellnummer} für „${supplier.supplier_name}“ wurde erstellt.`);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setOrderBusy('');
    }
  }

  async function toggleBestellungStatus(bestellung) {
    if (orderBusy) return;
    setOrderBusy(`status-${bestellung.id}`);
    setFormError('');
    try {
      const next = bestellung.status === 'storniert' ? 'bestellt' : 'storniert';
      const res = await api(`/kalkulation/bestellungen/${bestellung.id}/status`, {
        method: 'PUT',
        body: { status: next },
      });
      setBestellungen((list) =>
        list.map((b) =>
          b.id === bestellung.id ? { ...b, status: res.bestellung.status, updated_at: res.bestellung.updated_at } : b
        )
      );
      toast(
        next === 'storniert'
          ? `Bestellung ${bestellung.bestellnummer} wurde storniert.`
          : `Bestellung ${bestellung.bestellnummer} ist wieder aktiv.`
      );
    } catch (err) {
      setFormError(err.message);
    } finally {
      setOrderBusy('');
    }
  }

  async function deleteBestellung(bestellung) {
    if (orderBusy) return;
    if (!window.confirm(`Bestellung ${bestellung.bestellnummer} wirklich löschen?`)) return;
    setOrderBusy(`delete-${bestellung.id}`);
    setFormError('');
    try {
      await api(`/kalkulation/bestellungen/${bestellung.id}`, { method: 'DELETE' });
      setBestellungen((list) => list.filter((b) => b.id !== bestellung.id));
      toast(`Bestellung ${bestellung.bestellnummer} wurde gelöscht.`);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setOrderBusy('');
    }
  }

  function applyServerPf(serverPf) {
    if (!serverPf) return;
    setPf(serverPf);
    setPreisanfragen((list) => list.map((x) => (x.id === serverPf.id ? serverPf : x)));
    setStatusDraft(initStatusDraft(serverPf));
  }

  async function openMailClient() {
    if (!pf) return;
    setFormError('');
    setNotice('');
    setBusy('mail');
    try {
      const recipients = pf.suppliers.filter((s) => (s.email || '').trim());
      if (recipients.length === 0) {
        throw new Error('Für die Lieferanten sind keine E-Mail-Adressen hinterlegt.');
      }
      // Aktuelle Betreff-/Nachrichten-/Fristangaben zuerst speichern, damit mailto und PDFs sie verwenden
      const metaRes = await api(`/kalkulation/preisanfragen/${pf.id}`, {
        method: 'PUT',
        body: {
          title: metaDraft.title,
          subject: metaDraft.subject,
          message: metaDraft.message,
          due_date: metaDraft.due_date,
        },
      });
      const savedPf = metaRes?.preisanfrage || pf;
      if (metaRes?.preisanfrage) {
        setPf(metaRes.preisanfrage);
        setPreisanfragen((list) => list.map((x) => (x.id === metaRes.preisanfrage.id ? metaRes.preisanfrage : x)));
      }

      // E-Mail-Programm direkt öffnen (mailto) – Text ohne Positionsliste
      const subject = metaDraft.subject.trim() || defaultSubject(kalk, savedPf);
      const body = buildEmailBody(kalk, savedPf, recipients[0].contact_name || '');
      const query = [
        recipients.length > 1 ? `bcc=${encodeURIComponent(recipients.slice(1).map((s) => s.email.trim()).join(','))}` : '',
        `subject=${encodeURIComponent(subject)}`,
        `body=${encodeURIComponent(body)}`,
      ]
        .filter(Boolean)
        .join('&');
      const mailtoUrl = `mailto:${encodeURIComponent(recipients[0].email.trim())}?${query}`;
      const mailLink = document.createElement('a');
      mailLink.href = mailtoUrl;
      mailLink.style.display = 'none';
      document.body.appendChild(mailLink);
      mailLink.click();
      mailLink.remove();

      // PDF (je Lieferant) und GAEB-Datei (.x83) zum Anhängen herunterladen –
      // mailto kann Anhänge technisch nicht automatisch setzen.
      const triggerDownload = (url) => {
        const a = document.createElement('a');
        a.href = url;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        a.remove();
      };
      for (let i = 0; i < recipients.length; i++) {
        const s = recipients[i];
        triggerDownload(`/api/kalkulation/preisanfragen/${pf.id}/preisanfrage-pdf?supplier_id=${s.id}`);
        if (recipients.length > 1) await new Promise((r) => setTimeout(r, 300));
      }
      await new Promise((r) => setTimeout(r, 200));
      triggerDownload(`/api/kalkulation/preisanfragen/${pf.id}/gaeb`);

      const markRes = await api(`/kalkulation/preisanfragen/${pf.id}/send`, {
        method: 'POST',
        body: { mark_only: true, supplier_ids: recipients.map((s) => s.id) },
      });
      applyServerPf(markRes.preisanfrage);
      setNotice(
        recipients.length > 1
          ? `E-Mail-Programm geöffnet – ${recipients.length} Preisanfrage-PDFs und die GAEB-Datei (.x83) wurden zum Anhängen heruntergeladen.`
          : 'E-Mail-Programm geöffnet – Preisanfrage-PDF und GAEB-Datei (.x83) wurden zum Anhängen heruntergeladen.'
      );
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function deletePreisanfrage(id) {
    if (!window.confirm('Preisanfrage wirklich löschen? Die erfassten Angebotspreise gehen verloren.')) return;
    setBusy('delete');
    try {
      await api(`/kalkulation/preisanfragen/${id}`, { method: 'DELETE' });
      toast('Preisanfrage wurde gelöscht.');
      setPreisanfragen((list) => list.filter((x) => x.id !== id));
      setSelectedPfIds((ids) => ids.filter((x) => x !== id));
      if (pf?.id === id) {
        setPf(null);
        setMode('list');
      }
      reloadList();
    } catch (err) {
      toast(err.message);
    } finally {
      setBusy('');
    }
  }

  // Preisspiegel-Auswertung (günstigster Preis fett, teuerster kursiv) und Summen je Lieferant
  const computed = useMemo(() => {
    if (!pf) return { rows: [], totals: {}, anyOffer: {} };
    const rows = pf.positions.map((p) => {
      const vals = pf.suppliers.map((s) => {
        const raw = (offerDraft[s.id] || {})[p.id]?.unit_price;
        if (raw === undefined || raw === null || String(raw).trim() === '') return null;
        const n = Number(String(raw).replace(',', '.'));
        return Number.isFinite(n) ? n : null;
      });
      const valid = vals.filter((v) => v !== null);
      const min = valid.length >= 2 ? Math.min(...valid) : null;
      const max = valid.length >= 2 ? Math.max(...valid) : null;
      return { vals, min, max };
    });
    const totals = {};
    const anyOffer = {};
    for (const s of pf.suppliers) {
      let sum = 0;
      let any = false;
      for (const p of pf.positions) {
        const o = (offerDraft[s.id] || {})[p.id] || {};
        const raw = o.unit_price;
        if (raw === undefined || raw === null || String(raw).trim() === '') continue;
        const price = Number(String(raw).replace(',', '.'));
        if (!Number.isFinite(price)) continue;
        const rawQty = o.offered_quantity;
        const qty =
          rawQty !== undefined && rawQty !== null && String(rawQty).trim() !== ''
            ? Number(String(rawQty).replace(',', '.'))
            : Number(p.quantity) || 0;
        if (!Number.isFinite(qty)) continue;
        sum += price * qty;
        any = true;
      }
      totals[s.id] = any ? sum : null;
      anyOffer[s.id] = any;
    }
    return { rows, totals, anyOffer };
  }, [pf, offerDraft]);

  if (loading) {
    return (
      <Modal title="Preisanfragen & Preisspiegel" onClose={onClose} size="xl">
        <Loading label="Preisanfragen werden geladen …" />
      </Modal>
    );
  }

  const modalTitle =
    mode === 'create'
      ? 'Neue Preisanfrage'
      : mode === 'detail'
        ? pf?.title || 'Preisanfrage'
        : 'Preisanfragen & Preisspiegel';

  return (
    <Modal
      title={modalTitle}
      subtitle={
        mode === 'detail'
          ? 'LV-Positionen bei Lieferanten anfragen, Angebotspreise erfassen und im Preisspiegel vergleichen'
          : 'Ausgewählte LV-Positionen als Preisanfrage an Lieferanten senden und Preisspiegel erstellen'
      }
      onClose={busy ? undefined : onClose}
      size="xl"
    >
      {error && (
        <div className="alert alert-error alert-row">
          <span>Preisanfragen konnten nicht geladen werden: {error}</span>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => {
              setLoading(true);
              reloadList();
            }}
          >
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}

      {mode === 'list' && (
        <div className="pf-view">
          <div className="pf-toolbar">
            <span className="cell-sub">
              {preisanfragen.length} {preisanfragen.length === 1 ? 'Preisanfrage' : 'Preisanfragen'} zu dieser
              Vorkalkulation
            </span>
            <div className="spacer" />
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={openComparisonPdf}
              disabled={selectedExisting.length === 0}
              title={
                selectedExisting.length === 0
                  ? 'Bitte in der Tabelle eine oder mehrere Preisanfragen auswählen'
                  : `Preisspiegel-Vergleich für ${selectedExisting.length} ausgewählte Preisanfrage(n) als PDF`
              }
            >
              <Download size={15} /> Preisspiegel-PDF
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={startCreate}>
              <Plus size={15} /> Neue Preisanfrage
            </button>
          </div>
          {preisanfragen.length === 0 ? (
            <EmptyState
              icon={Mail}
              title="Noch keine Preisanfrage"
              text="Wähle LV-Positionen und Lieferanten aus den Adressen aus, versende die Preisanfrage per E-Mail und erfasse die Rückmeldungen im Preisspiegel."
              action={
                <button type="button" className="btn btn-primary" onClick={startCreate}>
                  <Plus size={16} /> Preisanfrage anlegen
                </button>
              }
            />
          ) : (
            <div className="table-wrap">
              <table className="table pf-list-table">
                <thead>
                  <tr>
                    <th className="pf-select-col">
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={toggleAllPfSelection}
                        aria-label="Alle Preisanfragen auswählen"
                        title="Alle Preisanfragen auswählen / abwählen"
                      />
                    </th>
                    <th>Preisanfrage</th>
                    <th>Positionen</th>
                    <th>Lieferanten</th>
                    <th>Status</th>
                    <th className="num">Angebote (netto)</th>
                    <th>Erstellt</th>
                    <th className="actions-col">Aktionen</th>
                  </tr>
                </thead>
                <tbody>
                  {preisanfragen.map((item) => {
                    const angebote = (item.suppliers || []).filter((s) => s.status === 'angebot').length;
                    const angefragt = (item.suppliers || []).filter((s) => s.status === 'angefragt').length;
                    const comparison = inquiryOfferComparison(item);
                    const checked = selectedExisting.includes(item.id);
                    return (
                      <tr key={item.id} className={checked ? 'is-selected' : ''}>
                        <td className="pf-select-col">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => togglePfSelection(item.id)}
                            aria-label={`Preisanfrage ${item.title} für Preisspiegel auswählen`}
                          />
                        </td>
                        <td>
                          <strong>{item.title}</strong>
                          {item.due_date && <span className="cell-sub cell-block">Frist {fmtDate(item.due_date)}</span>}
                        </td>
                        <td>{(item.positions || []).length}</td>
                        <td>{(item.suppliers || []).length}</td>
                        <td>
                          {angefragt > 0 && <span className="badge badge-blue"><span className="badge-dot" />{angefragt} angefragt</span>}{' '}
                          {angebote > 0 && <span className="badge badge-green"><span className="badge-dot" />{angebote} Angebot(e)</span>}{' '}
                          {angefragt === 0 && angebote === 0 && <span className="badge badge-gray"><span className="badge-dot" />offen</span>}
                        </td>
                        <td className="num pf-compare-cell">
                          {comparison.best ? (
                            <>
                              <strong className="pf-best-price">{fmtEuroUnit(comparison.best.total)}</strong>
                              <span className="cell-sub cell-block">{comparison.best.name}</span>
                              {comparison.worst && (
                                <span className="cell-sub cell-block">
                                  {comparison.offers.length} Angebote · höchstes {fmtEuroUnit(comparison.worst.total)} ({comparison.worst.name})
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="muted">–</span>
                          )}
                        </td>
                        <td className="nowrap">{fmtDate(String(item.created_at || '').slice(0, 10))}</td>
                        <td className="actions-col">
                          <div className="row-actions">
                            <button type="button" className="btn btn-sm btn-ghost" onClick={() => openDetail(item)}>
                              Öffnen
                            </button>
                            <button
                              type="button"
                              className="icon-btn icon-btn-danger"
                              title="Preisanfrage löschen"
                              disabled={busy === 'delete'}
                              onClick={() => deletePreisanfrage(item.id)}
                            >
                              <Trash2 size={15} />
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
        </div>
      )}

      {mode === 'create' && (
        <form className="pf-view pf-create" onSubmit={submitCreate}>
          <div className="form-grid form-grid-2">
            <Field label="Bezeichnung" hint="z. B. Preisanfrage Material Pflasterarbeiten">
              <input
                value={createForm.title}
                onChange={(e) => setCreateForm((f) => ({ ...f, title: e.target.value }))}
                placeholder={`Preisanfrage ${kalk.kalkulation_number || ''}`}
              />
            </Field>
            <Field label="Antwortfrist" hint="optional">
              <input
                type="date"
                value={createForm.due_date}
                onChange={(e) => setCreateForm((f) => ({ ...f, due_date: e.target.value }))}
              />
            </Field>
            <Field label="Betreff" hint="optional – wird sonst automatisch gebildet" className="span-2">
              <input
                value={createForm.subject}
                onChange={(e) => setCreateForm((f) => ({ ...f, subject: e.target.value }))}
                placeholder={`Preisanfrage – ${kalk.project_name || kalk.title || ''}`}
              />
            </Field>
            <Field label="Nachricht" hint="optional – erscheint in der E-Mail und im PDF" className="span-2">
              <textarea
                rows={4}
                value={createForm.message}
                onChange={(e) => setCreateForm((f) => ({ ...f, message: e.target.value }))}
                placeholder="Guten Tag, …"
              />
            </Field>
          </div>

          <div className="pf-pick-grid">
            <div className="pf-pick-card">
              <div className="pf-pick-head">
                <strong>Positionen auswählen</strong>
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() =>
                      setCreateForm((f) => ({ ...f, positionIds: kalkPositions.map((p) => p.id) }))
                    }
                  >
                    Alle
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => setCreateForm((f) => ({ ...f, positionIds: [] }))}
                  >
                    Keine
                  </button>
                </div>
              </div>
              {kalkPositions.length === 0 ? (
                <p className="field-hint">Diese Vorkalkulation enthält noch keine LV-Positionen.</p>
              ) : (
                <div className="pf-check-list">
                  {kalkPositions.map((p) => (
                    <label key={p.id} className={`pf-check-row ${createForm.positionIds.includes(p.id) ? 'is-checked' : ''}`}>
                      <input
                        type="checkbox"
                        checked={createForm.positionIds.includes(p.id)}
                        onChange={() =>
                          setCreateForm((f) => ({
                            ...f,
                            positionIds: toggleListValue(f.positionIds, p.id),
                          }))
                        }
                      />
                      <span className="pf-check-pos">{p.position_no || '–'}</span>
                      <span className="pf-check-main">
                        <strong>{(p.short_text || p.description || '–').split('\n')[0]}</strong>
                        <span className="cell-sub">
                          {fmtNum(p.quantity, 2)} {p.unit || ''}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="pf-pick-card">
              <div className="pf-pick-head">
                <strong>Lieferanten auswählen</strong>
                <div className="row-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() =>
                      setCreateForm((f) => ({ ...f, supplierIds: suppliersWithEmail.map((l) => l.id) }))
                    }
                  >
                    Alle mit E-Mail
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => setCreateForm((f) => ({ ...f, supplierIds: [] }))}
                  >
                    Keine
                  </button>
                </div>
              </div>
              {lieferanten.length === 0 ? (
                <p className="field-hint">
                  Noch keine Lieferanten in den Adressen.{' '}
                  <Link to="/adressen" className="inline-link" onClick={onClose}>
                    Adressen pflegen
                  </Link>
                </p>
              ) : (
                <div className="pf-check-list">
                  {lieferanten.map((l) => {
                    const hasEmail = Boolean(l.email && l.email.trim());
                    return (
                      <label
                        key={l.id}
                        className={`pf-check-row ${createForm.supplierIds.includes(l.id) ? 'is-checked' : ''} ${!hasEmail ? 'is-disabled' : ''}`}
                        title={hasEmail ? undefined : 'Keine E-Mail-Adresse in den Adressen hinterlegt'}
                      >
                        <input
                          type="checkbox"
                          disabled={!hasEmail}
                          checked={createForm.supplierIds.includes(l.id)}
                          onChange={() =>
                            setCreateForm((f) => ({
                              ...f,
                              supplierIds: toggleListValue(f.supplierIds, l.id),
                            }))
                          }
                        />
                        <span className="pf-check-main">
                          <strong>{l.name}</strong>
                          <span className="cell-sub">
                            {hasEmail ? l.email : 'keine E-Mail-Adresse hinterlegt'}
                            {l.contact_name ? ` · ${l.contact_name}` : ''}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {formError && <div className="alert alert-error">{formError}</div>}
          <div className="pf-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setMode('list')} disabled={busy === 'create'}>
              <ArrowLeft size={15} /> Abbrechen
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy === 'create'}>
              {busy === 'create' ? 'Wird gespeichert …' : 'Preisanfrage speichern'}
            </button>
          </div>
        </form>
      )}

      {mode === 'detail' && pf && (
        <div className="pf-view">
          <div className="pf-toolbar">
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setMode('list')} disabled={Boolean(busy)}>
              <ArrowLeft size={15} /> Zur Übersicht
            </button>
            <div className="spacer" />
            <a
              className="btn btn-sm btn-ghost"
              href={`/api/kalkulation/preisanfragen/${pf.id}/preisanfrage-pdf${pf.suppliers[0] ? `?supplier_id=${pf.suppliers[0].id}` : ''}`}
              target="_blank"
              rel="noreferrer"
            >
              <FileText size={15} /> Preisanfrage-PDF
            </a>
            <a
              className="btn btn-sm btn-ghost"
              href={`/api/kalkulation/preisanfragen/${pf.id}/gaeb`}
              title="GAEB-Datei (.x83) mit den angefragten Positionen herunterladen"
            >
              <Download size={15} /> GAEB (.x83)
            </a>
          </div>

          <details className="pf-meta-details">
            <summary>Betreff, Anschreiben &amp; Frist bearbeiten</summary>
            <div className="form-grid form-grid-2 pf-meta-grid">
              <Field label="Bezeichnung">
                <input value={metaDraft.title} onChange={(e) => updateDraftMeta('title', e.target.value)} />
              </Field>
              <Field label="Antwortfrist">
                <input type="date" value={metaDraft.due_date} onChange={(e) => updateDraftMeta('due_date', e.target.value)} />
              </Field>
              <Field label="Betreff" className="span-2">
                <input value={metaDraft.subject} onChange={(e) => updateDraftMeta('subject', e.target.value)} />
              </Field>
              <Field label="Nachricht" className="span-2">
                <textarea rows={3} value={metaDraft.message} onChange={(e) => updateDraftMeta('message', e.target.value)} />
              </Field>
            </div>
          </details>

          <div className="pf-send-box">
            <div className="pf-send-info">
              <strong>Versand an Lieferanten</strong>
            </div>
            <div className="row-actions">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={openMailClient}
                disabled={Boolean(busy)}
                title="E-Mail-Entwurf (.eml) mit Preisanfrage-PDF und GAEB-Datei herunterladen und im E-Mail-Programm öffnen"
              >
                <Send size={14} /> {busy === 'mail' ? 'Wird vorbereitet …' : 'Per E-Mail senden'}
              </button>
            </div>
          </div>

          {notice && <div className="alert alert-info">{notice}</div>}
          {formError && <div className="alert alert-error">{formError}</div>}

          <div className="table-wrap">
            <table className="table pf-supplier-table">
              <thead>
                <tr>
                  <th>Lieferant</th>
                  <th>Status</th>
                  <th>Versendet am</th>
                  <th>Preisanfrage</th>
                </tr>
              </thead>
              <tbody>
                {pf.suppliers.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.supplier_name}</strong>
                      <span className="cell-sub cell-block">
                        {s.email || '–'}
                        {s.contact_name ? ` · ${s.contact_name}` : ''}
                      </span>
                    </td>
                    <td>
                      <select
                        className="pf-status-select"
                        value={statusDraft[s.id] || 'offen'}
                        onChange={(e) => setStatusDraft((st) => ({ ...st, [s.id]: e.target.value }))}
                        aria-label={`Status ${s.supplier_name}`}
                      >
                        {Object.entries(STATUS_LABELS).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="nowrap">{s.sent_at ? fmtDate(String(s.sent_at).slice(0, 10)) : '–'}</td>
                    <td className="nowrap">
                      <div className="pf-supplier-links">
                        <a
                          className="btn btn-sm btn-ghost"
                          href={`/api/kalkulation/preisanfragen/${pf.id}/preisanfrage-pdf?supplier_id=${s.id}`}
                          target="_blank"
                          rel="noreferrer"
                          title={`Preisanfrage-PDF für ${s.supplier_name}`}
                        >
                          <FileText size={14} /> PDF
                        </a>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          disabled={Boolean(busy) || Boolean(orderBusy)}
                          onClick={() => createBestellung(s)}
                          title={`Bestellung / Preisvereinbarung aus den erfassten Angebotspreisen von ${s.supplier_name} anlegen`}
                        >
                          <ShoppingCart size={14} /> {orderBusy === `new-${s.id}` ? 'Wird erstellt …' : 'Bestellen'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pf-orders">
            <div className="pf-matrix-head">
              <div>
                <strong>Bestellungen / Preisvereinbarungen</strong>
                <span className="cell-sub">
                  Aus den erfassten Angebotspreisen eines Lieferanten – mit Bestellnummer, PDF und Status (Stornieren setzt die
                  Bestellung außer Kraft).
                </span>
              </div>
            </div>
            {pfBestellungen.length === 0 ? (
              <p className="muted pf-orders-empty">
                Noch keine Bestellung angelegt. Über „Bestellen“ beim Lieferanten wird eine Bestellung mit den Angebotspreisen aus
                der Preisanfrage erstellt.
              </p>
            ) : (
              <div className="table-wrap">
                <table className="table pf-orders-table">
                  <thead>
                    <tr>
                      <th>Bestellnr.</th>
                      <th>Lieferant</th>
                      <th>Datum</th>
                      <th className="num">Netto</th>
                      <th>Status</th>
                      <th className="actions-col">Aktionen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pfBestellungen.map((b) => (
                      <tr key={b.id}>
                        <td>
                          <strong>{b.bestellnummer}</strong>
                          <span className="cell-sub cell-block">
                            {b.item_count} {b.item_count === 1 ? 'Position' : 'Positionen'}
                          </span>
                        </td>
                        <td>{b.supplier_name}</td>
                        <td className="nowrap">{fmtDate(b.order_date)}</td>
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
                              href={`/api/kalkulation/bestellungen/${b.id}/pdf`}
                              target="_blank"
                              rel="noreferrer"
                              title={`Bestellung ${b.bestellnummer} als PDF`}
                            >
                              <FileText size={14} /> PDF
                            </a>
                            <button
                              type="button"
                              className="btn btn-sm btn-ghost"
                              disabled={Boolean(orderBusy)}
                              onClick={() => toggleBestellungStatus(b)}
                            >
                              {b.status === 'storniert' ? 'Reaktivieren' : 'Stornieren'}
                            </button>
                            <button
                              type="button"
                              className="icon-btn icon-btn-danger"
                              title="Bestellung löschen"
                              disabled={Boolean(orderBusy)}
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
          </div>

          <div className="pf-matrix-head">
            <div>
              <strong>Preisanfrage</strong>
              <span className="cell-sub">
                Einheitspreise (EP netto) je Lieferant und Position erfassen – günstigster Preis wird fett, teuerster kursiv
                dargestellt. „Menge“ ist optional für abweichende Angebotsmengen.
              </span>
            </div>
            <button type="button" className="btn btn-primary btn-sm" onClick={savePreisspiegel} disabled={Boolean(busy)}>
              {busy === 'save' ? 'Speichert …' : 'Preisanfrage speichern'}
            </button>
          </div>

          <div className="table-wrap pf-matrix-wrap">
            <table className="table pf-matrix">
              <thead>
                <tr>
                  <th>Pos.</th>
                  <th>Kurztext</th>
                  <th className="num">Menge / ME</th>
                  {pf.suppliers.map((s) => (
                    <th key={s.id} className="pf-matrix-sup">
                      <span>{s.supplier_name}</span>
                      <span className={`badge badge-${s.status === 'angebot' ? 'green' : s.status === 'angefragt' ? 'blue' : 'gray'} pf-status-badge`}>
                        <span className="badge-dot" />
                        {STATUS_LABELS[statusDraft[s.id] || s.status] || statusDraft[s.id] || s.status}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {pf.positions.map((p, rowIndex) => {
                  const row = computed.rows[rowIndex] || { vals: [], min: null, max: null };
                  return (
                    <tr key={p.id}>
                      <td className="nowrap lv-pos">{p.position_no || '–'}</td>
                      <td>
                        <span className="pf-pos-name">{(p.short_text || p.description || '–').split('\n')[0]}</span>
                      </td>
                      <td className="num nowrap">
                        {fmtNum(p.quantity, 2)} {p.unit || ''}
                      </td>
                      {pf.suppliers.map((s, si) => {
                        const cell = (offerDraft[s.id] || {})[p.id] || {};
                        const price = row.vals[si];
                        const isBest = price !== null && row.min !== null && row.max !== null && row.min !== row.max && price === row.min;
                        const isWorst = price !== null && row.min !== null && row.max !== null && row.min !== row.max && price === row.max;
                        return (
                          <td key={s.id} className={`pf-cell ${isBest ? 'is-best' : isWorst ? 'is-worst' : ''}`}>
                            <label className="pf-cell-label">
                              <span className="pf-cell-prefix">EP €</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={cell.unit_price ?? ''}
                                onChange={(e) => updateOffer(s.id, p.id, 'unit_price', e.target.value)}
                                placeholder="–"
                                aria-label={`EP netto ${s.supplier_name} Pos. ${p.position_no || ''}`}
                              />
                            </label>
                            <label className="pf-cell-label pf-cell-qty">
                              <span className="pf-cell-prefix">Menge</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={cell.offered_quantity ?? ''}
                                onChange={(e) => updateOffer(s.id, p.id, 'offered_quantity', e.target.value)}
                                placeholder={fmtNum(p.quantity, 2)}
                                aria-label={`Angebotsmenge ${s.supplier_name} Pos. ${p.position_no || ''}`}
                              />
                            </label>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>
                    <strong>Summe netto (EP × Menge)</strong>
                  </td>
                  {pf.suppliers.map((s) => (
                    <td key={s.id} className="num nowrap pf-total-cell">
                      {computed.totals[s.id] !== null && computed.totals[s.id] !== undefined ? (
                        <strong>{fmtEuroUnit(computed.totals[s.id])}</strong>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="pf-actions pf-actions-bottom">
            <button
              type="button"
              className="btn btn-ghost btn-sm pf-delete-btn"
              onClick={() => deletePreisanfrage(pf.id)}
              disabled={Boolean(busy)}
            >
              <Trash2 size={14} /> Preisanfrage löschen
            </button>
            <div className="spacer" />
            <button type="button" className="btn btn-primary" onClick={savePreisspiegel} disabled={Boolean(busy)}>
              {busy === 'save' ? 'Speichert …' : 'Preisanfrage speichern'}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
