// GAEB-DA-XML-Export für das Leistungsverzeichnis einer Vorkalkulation
// Formate: x84 = Angebotsabgabe (mit Preisen EP/GP), x83 = Angebotsaufforderung (ohne Preise)

import { DEFAULT_BIDDER, isoDateOnly } from './kalkulationCalc.js';

const stripControls = (text) =>
  Array.from(String(text ?? ''))
    .map((ch) => {
      const code = ch.charCodeAt(0);
      return code < 32 && code !== 9 && code !== 10 && code !== 13 ? ' ' : ch;
    })
    .join('');

const esc = (value) =>
  stripControls(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

function fmtGaebNumber(value, digits) {
  const n = Number(value) || 0;
  const s = n.toFixed(digits);
  return s.replace(/\.?0+$/, '') || '0';
}

// RNoPart für einen Gliederungspunkt bestimmen (OZ aus title_no, sonst laufende Nummer)
function titlePart(node, parentParts, index) {
  const raw = String(node.title_no || '').trim();
  if (raw) {
    const segs = raw.split('.').filter(Boolean);
    if (!parentParts.length) return segs.length === 1 ? segs[0] : raw;
    if (segs.length > parentParts.length && parentParts.every((p, i) => segs[i] === p)) {
      return segs[parentParts.length];
    }
    return segs[segs.length - 1] || raw;
  }
  return String(index + 1).padStart(2, '0');
}

// RNoPart/RNoIndex für eine Position aus der OZ ableiten
function positionParts(position, parentParts, index) {
  const raw = String(position.position_no || '').trim();
  if (!raw) return { rno: String(index + 1).padStart(4, '0'), rindex: null };
  const segs = raw.split('.').filter(Boolean);
  if (parentParts.length && segs.length > parentParts.length && parentParts.every((p, i) => segs[i] === p)) {
    const rest = segs.slice(parentParts.length);
    return { rno: rest[0], rindex: rest.length > 1 ? rest.slice(1).join('.') : null };
  }
  return { rno: raw, rindex: null };
}

function renderItem(position, parentParts, index, indent, withPrices) {
  const { rno, rindex } = positionParts(position, parentParts, index);
  const attrs = `RNoPart="${esc(rno)}"${rindex ? ` RNoIndex="${esc(rindex)}"` : ''}`;
  const lines = [];
  lines.push(`${indent}<Item ${attrs}>`);

  const short = String(position.short_text || '').trim();
  const descLines = String(position.description || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (short || descLines.length) {
    const complete = [];
    if (short) complete.push(`<OutlineText><p>${esc(short)}</p></OutlineText>`);
    if (descLines.length) {
      complete.push(`<DetailTxt>${descLines.map((l) => `<p>${esc(l)}</p>`).join('')}</DetailTxt>`);
    }
    lines.push(`${indent}  <Description><CompleteText>${complete.join('')}</CompleteText></Description>`);
  }

  lines.push(`${indent}  <Qty>${fmtGaebNumber(position.quantity, 2)}</Qty>`);
  lines.push(`${indent}  <QU>${esc(position.unit || '')}</QU>`);
  if (withPrices) {
    lines.push(`${indent}  <UP>${fmtGaebNumber(position.unit_price, 4)}</UP>`);
    lines.push(`${indent}  <IT>${fmtGaebNumber(position.total_price, 2)}</IT>`);
  }
  if (position.position_type === 'bedarf') lines.push(`${indent}  <Provis>WithoutTotal</Provis>`);
  else if (position.position_type === 'wahl') lines.push(`${indent}  <ALNSerNo>1</ALNSerNo>`);
  lines.push(`${indent}</Item>`);
  return lines;
}

function renderTitle(node, parentParts, index, indent, withPrices) {
  const rno = titlePart(node, parentParts, index);
  const parts = [...parentParts, rno];
  const items = Array.isArray(node.items) ? node.items : [];
  const children = Array.isArray(node.children) ? node.children : [];
  const lines = [];
  lines.push(`${indent}<BoQCtgy RNoPart="${esc(rno)}">`);
  lines.push(`${indent}  <LblTx><p>${esc(node.name || 'Titel')}</p></LblTx>`);
  lines.push(`${indent}  <BoQBody>`);
  if (items.length) {
    lines.push(`${indent}    <Itemlist>`);
    items.forEach((it, i) => lines.push(...renderItem(it, parts, i, `${indent}      `, withPrices)));
    lines.push(`${indent}    </Itemlist>`);
  }
  children.forEach((child, i) => lines.push(...renderTitle(child, parts, i, `${indent}    `, withPrices)));
  lines.push(`${indent}  </BoQBody>`);
  lines.push(`${indent}</BoQCtgy>`);
  return lines;
}

export function kalkulationGaebFilename(kalkulation, format) {
  const number = String(kalkulation?.kalkulation_number || 'LV').replace(/[^A-Za-z0-9_-]/g, '_');
  return `LV_${number}.${format === 'x83' ? 'x83' : 'x84'}`;
}

/**
 * Erzeugt GAEB DA XML 3.3 für das LV einer Vorkalkulation.
 * @returns {string} XML-Text
 */
export function buildGaebXml({ kalkulation, titles, format = 'x84' }) {
  const dp = format === 'x83' ? '83' : '84';
  const withPrices = format !== 'x83';
  const ns = `http://www.gaeb.de/GAEB_DA_XML/DA${dp}/3.3`;
  const now = new Date();
  const dateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(now);
  const timeStr = new Intl.DateTimeFormat('de-DE', {
    timeZone: 'Europe/Berlin',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(now);
  const client = String(kalkulation.client_name || '').trim();
  const bidder = String(kalkulation.bidder || DEFAULT_BIDDER).trim();
  const tender = String(kalkulation.tender_number || '').trim();
  const projectName = String(kalkulation.project_name || '').trim();
  const serviceName = String(kalkulation.service_name || '').trim();
  const tenderDate = isoDateOnly(kalkulation.tender_date);
  const currency = String(kalkulation.currency || 'EUR').trim() || 'EUR';
  const vat = Number(kalkulation.vat_rate) || 0;

  const lines = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push(`<GAEB xmlns="${ns}" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">`);
  lines.push('  <GAEBInfo>');
  lines.push('    <Version>3.3</Version>');
  lines.push(`    <Date>${dateStr}</Date>`);
  lines.push(`    <Time>${timeStr}</Time>`);
  lines.push('    <ProgSystem>Galamanager</ProgSystem>');
  lines.push('    <ProgName>Galamanager</ProgName>');
  lines.push(`    <DPType>${dp}</DPType>`);
  lines.push('  </GAEBInfo>');
  lines.push('  <PrjInfo>');
  lines.push(`    <NamePrj>${esc(kalkulation.title || projectName || '')}</NamePrj>`);
  if (projectName) lines.push(`    <LblPrj>${esc(projectName)}</LblPrj>`);
  lines.push('  </PrjInfo>');
  lines.push('  <Award>');
  lines.push('    <AwardInfo>');
  lines.push(`      <DP>${dp}</DP>`);
  if (tender) lines.push(`      <TenderNo>${esc(tender)}</TenderNo>`);
  if (tenderDate) lines.push(`      <BidDate>${tenderDate}</BidDate>`);
  lines.push(`      <Cur>${esc(currency)}</Cur>`);
  lines.push('    </AwardInfo>');
  lines.push('    <OWN>');
  lines.push('      <Address>');
  lines.push(`        <Name1>${esc(client || '–')}</Name1>`);
  lines.push('      </Address>');
  if (tender) lines.push(`      <AwardNo>${esc(tender)}</AwardNo>`);
  lines.push('    </OWN>');
  lines.push('    <CTR>');
  lines.push('      <Address>');
  lines.push(`        <Name1>${esc(bidder)}</Name1>`);
  lines.push('      </Address>');
  lines.push('    </CTR>');
  lines.push('    <BoQ>');
  lines.push('      <BoQInfo>');
  lines.push(`        <LblBoQ>${esc(serviceName || 'Leistungsverzeichnis')}</LblBoQ>`);
  if (tenderDate) lines.push(`        <Date>${tenderDate}</Date>`);
  lines.push(`        <Totals><VAT>${fmtGaebNumber(vat, 2)}</VAT></Totals>`);
  lines.push('      </BoQInfo>');
  lines.push('      <BoQBody>');
  (titles || []).forEach((node, i) => lines.push(...renderTitle(node, [], i, '        ', withPrices)));
  lines.push('      </BoQBody>');
  lines.push('    </BoQ>');
  lines.push('  </Award>');
  lines.push('</GAEB>');
  return `${lines.join('\n')}\n`;
}
