import { useEffect, useState } from 'react';
import { ArrowDownToLine, FolderOpen, Save } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../hooks/useToast.js';
import { Field, Loading, Modal } from './ui.jsx';
import { PickTree } from './KalkulationUebernahmeModal.jsx';

// LV kopieren / Positionen aus einem anderen Projekt-LV übernehmen (ganz oder als Auswahl)
export function LvCopyModal({ projectId, onClose, onSaved }) {
  const toast = useToast();
  const [projects, setProjects] = useState([]);
  const [loadingSources, setLoadingSources] = useState(true);
  const [sourceProjectId, setSourceProjectId] = useState('');
  const [tree, setTree] = useState([]);
  const [loadingTree, setLoadingTree] = useState(false);
  const [titleIds, setTitleIds] = useState([]);
  const [positionIds, setPositionIds] = useState([]);
  const [copyMode, setCopyMode] = useState('append');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    api('/projects')
      .then((p) => {
        if (!alive) return;
        setProjects((p.projects || []).filter((x) => x.id !== Number(projectId)));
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
  }, [projectId]);

  useEffect(() => {
    setTitleIds([]);
    setPositionIds([]);
    if (!sourceProjectId) {
      setTree([]);
      return undefined;
    }
    let alive = true;
    setLoadingTree(true);
    api(`/lv?project_id=${sourceProjectId}`)
      .then((d) => {
        if (alive) setTree(d.titles || []);
      })
      .catch((err) => {
        if (alive) {
          setError(err.message);
          setTree([]);
        }
      })
      .finally(() => {
        if (alive) setLoadingTree(false);
      });
    return () => {
      alive = false;
    };
  }, [sourceProjectId]);

  function toggleTitle(id) {
    setTitleIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  function togglePosition(id) {
    setPositionIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!sourceProjectId) return setError('Bitte ein Quellprojekt auswählen.');
    setBusy(true);
    try {
      const res = await api('/lv/copy', {
        method: 'POST',
        body: {
          project_id: Number(projectId),
          source_project_id: Number(sourceProjectId),
          mode: copyMode,
          title_ids: titleIds,
          item_ids: positionIds,
        },
      });
      const imported = res.imported || {};
      toast(
        `Übernommen: ${imported.titles || 0} Titel, ${imported.items || 0} Positionen (${copyMode === 'replace' ? 'ersetzt' : 'angehängt'}).`
      );
      onSaved?.(res);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const selectedCount = titleIds.length + positionIds.length;

  return (
    <Modal
      title="LV kopieren / übernehmen"
      subtitle="Leistungsverzeichnis aus einem anderen Projekt übernehmen – ganz oder als Auswahl"
      onClose={busy ? undefined : onClose}
      size="lg"
    >
      {loadingSources ? (
        <Loading label="Projekte werden geladen …" />
      ) : (
        <form onSubmit={submit} className="form">
          <div className="form-grid form-grid-2">
            <Field label="Quellprojekt" required className="span-2">
              <select value={sourceProjectId} onChange={(e) => setSourceProjectId(e.target.value)}>
                <option value="">Bitte wählen …</option>
                {projects.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.project_number || `Projekt ${p.id}`} · {p.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <Field
            label="Übernahme"
            hint={
              copyMode === 'replace'
                ? 'Achtung: Das bestehende Leistungsverzeichnis des Projekts (Titel und Positionen) wird vollständig ersetzt.'
                : 'Die Auswahl wird als neue Titel/Positionen an das bestehende Leistungsverzeichnis angehängt.'
            }
          >
            <select value={copyMode} onChange={(e) => setCopyMode(e.target.value)}>
              <option value="append">Anhängen (bestehendes LV bleibt erhalten)</option>
              <option value="replace">Bestehendes LV ersetzen</option>
            </select>
          </Field>

          {sourceProjectId ? (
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
                <p className="muted">Das Quellprojekt enthält kein Leistungsverzeichnis.</p>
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
          ) : null}

          {error && <div className="alert alert-error">{error}</div>}
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
              Abbrechen
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy || loadingTree || !sourceProjectId}>
              {busy ? (
                'Übernehmen …'
              ) : (
                <>
                  {copyMode === 'replace' ? <Save size={16} /> : <ArrowDownToLine size={16} />}{' '}
                  {copyMode === 'replace' ? 'LV ersetzen' : 'Übernehmen'}
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
