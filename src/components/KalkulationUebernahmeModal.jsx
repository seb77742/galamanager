import { useEffect, useState } from 'react';
import { ArrowDownToLine, FolderOpen } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../hooks/useToast.js';
import { Field, Loading, Modal } from './ui.jsx';

export function PickTree({ nodes, titleIds, positionIds, onToggleTitle, onTogglePosition, depth = 0 }) {
  return (
    <ul className="lv-pick-list" style={depth ? { marginLeft: 18 } : undefined}>
      {(nodes || []).map((node) => {
        const titleActive = titleIds.includes(node.id);
        return (
          <li key={`t-${node.id}`} className="lv-pick-node">
            <label className="checkline lv-pick-title">
              <input type="checkbox" checked={titleActive} onChange={() => onToggleTitle(node.id)} />
              <span>
                <strong>{[node.title_no, node.name].filter(Boolean).join(' ')}</strong>
              </span>
            </label>
            {(node.items || []).length > 0 && (
              <ul className="lv-pick-list" style={{ marginLeft: 26 }}>
                {node.items.map((it) => {
                  const posActive = positionIds.includes(it.id);
                  return (
                    <li key={`p-${it.id}`}>
                      <label className="checkline lv-pick-item">
                        <input
                          type="checkbox"
                          checked={posActive}
                          disabled={titleActive}
                          onChange={() => onTogglePosition(it.id)}
                        />
                        <span>
                          <span className="lv-pick-no">{it.position_no || '–'}</span>{' '}
                          {it.short_text || it.description}
                          {it.quantity !== undefined && it.quantity !== null && (
                            <span className="cell-sub cell-block">
                              {String(it.quantity).replace('.', ',')} {it.unit || ''}
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
            {node.children?.length > 0 && (
              <PickTree
                nodes={node.children}
                titleIds={titleIds}
                positionIds={positionIds}
                onToggleTitle={onToggleTitle}
                onTogglePosition={onTogglePosition}
                depth={depth + 1}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

// Positionen/Titel aus einer anderen Vorkalkulation oder einem Projekt-LV in die Kalkulation übernehmen (anhängen)
export default function KalkulationUebernahmeModal({ kalkulation, onClose, onImported }) {
  const toast = useToast();
  const [sourceType, setSourceType] = useState('kalkulation');
  const [sources, setSources] = useState({ kalkulationen: [], projekte: [] });
  const [loadingSources, setLoadingSources] = useState(true);
  const [sourceId, setSourceId] = useState('');
  const [tree, setTree] = useState([]);
  const [loadingTree, setLoadingTree] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [titleIds, setTitleIds] = useState([]);
  const [positionIds, setPositionIds] = useState([]);

  useEffect(() => {
    let alive = true;
    Promise.all([api('/kalkulation'), api('/projects')])
      .then(([k, p]) => {
        if (!alive) return;
        const kalkulationen = (k.kalkulationen || []).filter((x) => x.id !== kalkulation.id);
        const projekte = p.projects || [];
        setSources({ kalkulationen, projekte });
        setError('');
      })
      .catch((err) => {
        if (alive) setError(err.message);
      })
      .finally(() => {
        if (alive) setLoadingSources(false);
      });
    return () => {
      alive = false;
    };
  }, [kalkulation.id]);

  useEffect(() => {
    if (!sourceId) {
      setTree([]);
      setTitleIds([]);
      setPositionIds([]);
      return;
    }
    let alive = true;
    setLoadingTree(true);
    setTree([]);
    setTitleIds([]);
    setPositionIds([]);
    const request =
      sourceType === 'kalkulation'
        ? api(`/kalkulation/${sourceId}`).then((d) => d.kalkulation?.titles || [])
        : api(`/lv?project_id=${sourceId}`).then((d) => d.titles || []);
    request
      .then((titles) => {
        if (alive) setTree(titles);
      })
      .catch((err) => {
        if (alive) setError(err.message);
      })
      .finally(() => {
        if (alive) setLoadingTree(false);
      });
    return () => {
      alive = false;
    };
  }, [sourceType, sourceId]);

  function changeSourceType(next) {
    setSourceType(next);
    setSourceId('');
    setError('');
  }

  function toggleTitle(id) {
    setTitleIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  function togglePosition(id) {
    setPositionIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!sourceId) return setError('Bitte eine Quelle auswählen.');
    setBusy(true);
    try {
      const body =
        sourceType === 'kalkulation'
          ? { source_kalkulation_id: Number(sourceId), title_ids: titleIds, position_ids: positionIds }
          : { source_project_id: Number(sourceId), title_ids: titleIds, position_ids: positionIds };
      const res = await api(`/kalkulation/${kalkulation.id}/import-positions`, { method: 'POST', body });
      const imported = res.imported || {};
      toast(
        `Übernommen: ${imported.titles || 0} ${imported.titles === 1 ? 'Titel' : 'Titel'}, ${imported.positions || 0} ${
          imported.positions === 1 ? 'Position' : 'Positionen'
        }.`
      );
      onImported?.(res);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const options =
    sourceType === 'kalkulation'
      ? sources.kalkulationen.map((k) => ({
          value: String(k.id),
          label: `${k.kalkulation_number} · ${k.title}${k.client_name ? ` (${k.client_name})` : ''}`,
        }))
      : sources.projekte.map((p) => ({
          value: String(p.id),
          label: `${p.project_number || `Projekt ${p.id}`} · ${p.name}`,
        }));

  const selectedCount = titleIds.length + positionIds.length;

  return (
    <Modal
      title="Positionen aus anderem LV übernehmen"
      subtitle={`In die Vorkalkulation „${kalkulation.title}“ (${kalkulation.kalkulation_number}) übernehmen – wird angehängt`}
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      {loadingSources ? (
        <Loading label="Quellen werden geladen …" />
      ) : (
        <form onSubmit={submit} className="form">
          <div className="form-grid form-grid-2">
            <Field label="Quelle" required>
              <select value={sourceType} onChange={(e) => changeSourceType(e.target.value)}>
                <option value="kalkulation">Andere Vorkalkulation</option>
                <option value="projekt">Projekt-Leistungsverzeichnis</option>
              </select>
            </Field>
            <Field label={sourceType === 'kalkulation' ? 'Vorkalkulation' : 'Projekt'} required>
              <select value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
                <option value="">Bitte wählen …</option>
                {options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          {sourceId && (
            <div className="lv-pick-box">
              <div className="lv-pick-box-head">
                <strong>
                  <FolderOpen size={15} /> Titel und Positionen auswählen
                </strong>
                <span className="cell-sub">
                  {selectedCount === 0
                    ? 'Keine Auswahl = gesamtes LV wird übernommen'
                    : `${titleIds.length} Titel, ${positionIds.length} Positionen ausgewählt`}
                </span>
              </div>
              {loadingTree ? (
                <Loading label="Leistungsverzeichnis wird geladen …" />
              ) : tree.length === 0 ? (
                <p className="muted">Die Quelle enthält kein Leistungsverzeichnis.</p>
              ) : (
                <PickTree
                  nodes={tree}
                  titleIds={titleIds}
                  positionIds={positionIds}
                  onToggleTitle={toggleTitle}
                  onTogglePosition={togglePosition}
                />
              )}
            </div>
          )}

          {error && <div className="alert alert-error">{error}</div>}
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Abbrechen
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy || !sourceId || loadingTree}>
              {busy ? (
                'Übernehmen …'
              ) : (
                <>
                  <ArrowDownToLine size={16} /> Übernehmen
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
