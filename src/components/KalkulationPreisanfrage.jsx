import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Download,
  ExternalLink,
  FileText,
  Mail,
  Plus,
  RefreshCw,
  Send,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { fmtDate, fmtEuroUnit, fmtNum } from '../lib/format.js';
import { useToast } from '../hooks/useToast.js';
import { EmptyState, Field, Loading, Modal } from './ui.jsx';

const STATUS_LABELS = {
  offen: 'offen',
  angefragt: 'angefragt',
  angebot: 'Angebot erhalten',
};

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
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [lieferanten, setLieferanten] = useState([]);

  const [mode, setMode] = useState('list');
  const [pf, setPf] = useState(null);
  const [metaDraft, setMetaDraft] = useState({ title: '', subject: '', message: '', due_date: '' });
  const [statusDraft, setStatusDraft] = useState({});
  const [offerDraft, setOfferDraft] = useState({});
  const [busy, setBusy] = useState('');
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
    Promise.all([api(`/kalkulation/${kalk.id}/preisanfragen`), api('/addresses?type=lieferant')])
      .then(([pfRes, addrRes]) => {
        if (!alive) return;
        setPreisanfragen(pfRes.preisanfragen || []);
        setSmtpConfigured(Boolean(pfRes.smtp_configured));
        setLieferanten((addrRes.addresses || []).filter((a) => a.type === 'lieferant'));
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

  async function savePreisspiegel() {
    if (!pf) return;
    setFormError('');
    setNotice('');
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
      toast('Preisanfrage wurde gespeichert.');
      setPreisanfragen((list) => list.map((x) => (x.id === res.preisanfrage.id ? res.preisanfrage : x)));
      openDetail(res.preisanfrage);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function sendByServer() {
    if (!pf) return;
    setFormError('');
    setNotice('');
    setBusy('send');
    try {
      const res = await api(`/kalkulation/preisanfragen/${pf.id}/send`, { method: 'POST', body: {} });
      const failed = (res.results || []).filter((r) => !r.ok);
      if (failed.length > 0) {
        const first = failed[0];
        const sup = pf.suppliers.find((s) => s.id === first.supplier_id);
        setNotice(
          `Versand teilweise fehlgeschlagen (${failed.length}): ${sup?.supplier_name || 'Lieferant'} – ${first.error || 'Fehler'}`
        );
        toast('Mindestens eine E-Mail konnte nicht versendet werden.');
      } else {
        toast('Preisanfragen wurden per E-Mail versendet.');
      }
      applyServerPf(res.preisanfrage);
    } catch (err) {
      setFormError(err.message);
    } finally {
      setBusy('');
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
      // Aktuelle Betreff-/Nachrichten-/Fristangaben zuerst speichern, damit sie im EML-Entwurf stehen
      const metaRes = await api(`/kalkulation/preisanfragen/${pf.id}`, {
        method: 'PUT',
        body: {
          title: metaDraft.title,
          subject: metaDraft.subject,
          message: metaDraft.message,
          due_date: metaDraft.due_date,
        },
      });
      if (metaRes?.preisanfrage) {
        setPf(metaRes.preisanfrage);
        setPreisanfragen((list) => list.map((x) => (x.id === metaRes.preisanfrage.id ? metaRes.preisanfrage : x)));
      }
      // Je Lieferant einen E-Mail-Entwurf (.eml) mit Preisanfrage-PDF und GAEB-Datei (.x83) herunterladen
      for (let i = 0; i < recipients.length; i++) {
        const s = recipients[i];
        const res = await fetch(`/api/kalkulation/preisanfragen/${pf.id}/eml?supplier_id=${s.id}`, {
          credentials: 'include',
        });
        if (!res.ok) {
          let msg = `E-Mail-Entwurf konnte nicht erstellt werden (${res.status}).`;
          try {
            const d = await res.json();
            if (d?.error) msg = d.error;
          } catch {
            // keine JSON-Antwort
          }
          throw new Error(msg);
        }
        const blob = await res.blob();
        let filename = `Preisanfrage_${pf.id}_${String(s.supplier_name || 'Lieferant')
          .replace(/[^A-Za-z0-9_-]+/g, '_')
          .slice(0, 40)}.eml`;
        const cd = res.headers.get('Content-Disposition') || '';
        const match = /filename="([^"]+)"/.exec(cd);
        if (match) filename = match[1];
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        if (recipients.length > 1) await new Promise((r) => setTimeout(r, 350));
      }
      const markRes = await api(`/kalkulation/preisanfragen/${pf.id}/send`, {
        method: 'POST',
        body: { mark_only: true, supplier_ids: recipients.map((s) => s.id) },
      });
      applyServerPf(markRes.preisanfrage);
      setNotice(
        recipients.length > 1
          ? `${recipients.length} E-Mail-Entwürfe (.eml) mit Preisanfrage-PDF und GAEB-Datei wurden heruntergeladen – bitte im E-Mail-Programm öffnen und senden.`
          : 'E-Mail-Entwurf (.eml) mit Preisanfrage-PDF und GAEB-Datei wurde heruntergeladen – bitte im E-Mail-Programm öffnen und senden.'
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
                    return (
                      <tr key={item.id}>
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
                            <a
                              className="btn btn-sm btn-ghost"
                              href={`/api/kalkulation/preisanfragen/${item.id}/preisspiegel-pdf`}
                              target="_blank"
                              rel="noreferrer"
                              title="Preisspiegel als PDF herunterladen"
                            >
                              <Download size={14} /> Preisspiegel-PDF
                            </a>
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
              <span className="cell-sub">
                {smtpConfigured
                  ? 'Serverversand ist konfiguriert. Jeder Lieferant erhält eine eigene E-Mail mit Preisanfrage-PDF und GAEB-Datei (.x83) im Anhang.'
                  : 'Serverversand ist nicht konfiguriert – „E-Mail-Programm öffnen“ lädt je Lieferant einen E-Mail-Entwurf (.eml) mit Preisanfrage-PDF und GAEB-Datei (.x83) herunter; im E-Mail-Programm öffnen und senden.'}
              </span>
            </div>
            <div className="row-actions">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={sendByServer}
                disabled={Boolean(busy) || !smtpConfigured}
                title={!smtpConfigured ? 'SMTP_HOST in der Installation hinterlegen' : 'Preisanfrage per E-Mail senden'}
              >
                <Send size={14} /> {busy === 'send' ? 'Wird gesendet …' : 'Per E-Mail senden'}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={openMailClient}
                disabled={Boolean(busy)}
                title="E-Mail-Entwurf (.eml) mit Preisanfrage-PDF und GAEB-Datei herunterladen und im E-Mail-Programm öffnen"
              >
                <ExternalLink size={14} /> {busy === 'mail' ? 'Wird vorbereitet …' : 'E-Mail-Programm öffnen'}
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
                        <a
                          className="btn btn-sm btn-ghost"
                          href={`/api/kalkulation/preisanfragen/${pf.id}/eml?supplier_id=${s.id}`}
                          title={`E-Mail-Entwurf (.eml) mit PDF- und GAEB-Anhang für ${s.supplier_name}`}
                        >
                          <Mail size={14} /> EML
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pf-matrix-head">
            <div>
              <strong>Preisspiegel</strong>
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
