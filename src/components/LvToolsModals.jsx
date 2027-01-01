import { useEffect, useState } from 'react';
import { ArrowDownToLine, FolderOpen, Save, Trash2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../hooks/useToast.js';
import { Field, Loading, Modal } from './ui.jsx';
import { PickTree } from './KalkulationUebernahmeModal.jsx';

// Aktuelles Projekt-LV als wiederverwendbare Vorlage speichern
export function LvVorlageModal({ projectId, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', note: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError('Bitte einen Namen für die Vorlage angeben.');
    setBusy(true);
    try {
      const res = await api('/lv/templates', {
        method: 'POST',
        body: { project_id: projectId, name: form.name.trim(), note: form.note.trim() },
      });
      toast(
        `Vorlage „${res.template?.name || form.name.trim()}“ gespeichert (${res.template?.title_count || 0} Titel, ${
          res.template?.item_count || 0
        } Positionen).`
      );
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="LV als Vorlage speichern"
      subtitle="Titel und Positionen des aktuellen Leistungsverzeichnisses (inkl. Mengen, Stunden und Preisen) als Vorlage sichern"
      onClose={busy ? undefined : onClose}
      size="md"
    >
      <form onSubmit={submit} className="form">
        <Field label="Name der Vorlage" required>
          <input
            value={form.name}
            onChange={set('name')}
            placeholder="z. B. Vorgarten Pflaster standard"
            required
            autoFocus
          />
        </Field>
        <Field label="Notiz" hint="optional – z. B. Einsatzbereich, Besonderheiten">
          <textarea
            rows={3}
            value={form.note}
            onChange={set('note')}
            placeholder="z. B. für Einfamilienhäuser, Pflasterfläche ca. 60 m²"
          />
        </Field>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : 'Vorlage speichern'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// LV kopieren / aus Vorlage laden / Positionen aus anderem Projekt-LV übernehmen
export function LvCopyModal({ projectId, onClose, onSaved }) {
  const toast = useToast();
  const [sourceType, setSourceType] = useState('projekt');
  const [projects, setProjects] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [loadingSources, setLoadingSources] = useState(true);
  const [sourceProjectId, setSourceProjectId] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [tree, setTree] = useState([]);
  const [loadingTree, setLoadingTree] = useState(false);
  const [titleIds, setTitleIds] = useState([]);
  const [positionIds, setPositionIds] = useState([]);
  const [copyMode, setCopyMode] = useState('append');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([api('/projects'), api('/lv/templates')])
      .then(([p, t]) => {
        if (!alive) return;
        setProjects((p.projects || []).filter((x) => x.id !== Number(projectId)));
        setTemplates(t.templates || []);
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
    if (sourceType === 'vorlage') {
      const tpl = templates.find((t) => String(t.id) === String(templateId));
      setTree(tpl?.titles || []);
      return undefined;
    }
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
  }, [sourceType, sourceProjectId, templateId, templates]);

  function changeSourceType(next) {
    setSourceType(next);
    setError('');
    setTitleIds([]);
    setPositionIds([]);
  }

  function toggleTitle(id) {
    setTitleIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  function togglePosition(id) {
    setPositionIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  async function deleteTemplate(tpl) {
    if (!window.confirm(`Vorlage „${tpl.name}“ wirklich löschen?`)) return;
    try {
      await api(`/lv/templates/${tpl.id}`, { method: 'DELETE' });
      setTemplates((list) => list.filter((t) => t.id !== tpl.id));
      if (String(templateId) === String(tpl.id)) setTemplateId('');
      toast('Vorlage wurde gelöscht.');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    const sourceId = sourceType === 'projekt' ? sourceProjectId : templateId;
    if (!sourceId) return setError(sourceType === 'projekt' ? 'Bitte ein Quellprojekt auswählen.' : 'Bitte eine Vorlage auswählen.');
    setBusy(true);
    try {
      const body = {
        project_id: Number(projectId),
        mode: copyMode,
        title_ids: titleIds,
        item_ids: positionIds,
        ...(sourceType === 'projekt' ? { source_project_id: Number(sourceProjectId) } : { template_id: Number(templateId) }),
      };
      const res = await api('/lv/copy', { method: 'POST', body });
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

  const selectedTree = tree;
  const selectedCount = titleIds.length + positionIds.length;

  return (
    <Modal
      title="LV kopieren / übernehmen"
      subtitle="Leistungsverzeichnis aus einem anderen Projekt oder einer Vorlage übernehmen – ganz oder als Auswahl"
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
                <option value="projekt">LV aus anderem Projekt</option>
                <option value="vorlage">Gespeicherte Vorlage</option>
              </select>
            </Field>
            {sourceType === 'projekt' ? (
              <Field label="Quellprojekt" required>
                <select value={sourceProjectId} onChange={(e) => setSourceProjectId(e.target.value)}>
                  <option value="">Bitte wählen …</option>
                  {projects.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.project_number || `Projekt ${p.id}`} · {p.name}
                    </option>
                  ))}
                </select>
              </Field>
            ) : (
              <Field label="Vorlage" required>
                <select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                  <option value="">Bitte wählen …</option>
                  {templates.map((t) => (
                    <option key={t.id} value={String(t.id)}>
                      {t.name} · {t.title_count} Titel, {t.item_count} Positionen
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </div>

          {sourceType === 'vorlage' && templates.length === 0 && (
            <div className="alert alert-info">
              Noch keine Vorlagen gespeichert. Speichere zuerst das LV eines Projekts über „LV als Vorlage speichern“.
            </div>
          )}
          {sourceType === 'vorlage' && templateId && (
            <div className="lv-template-meta">
              {(() => {
                const tpl = templates.find((t) => String(t.id) === String(templateId));
                if (!tpl) return null;
                return (
                  <>
                    <span className="cell-sub">
                      {tpl.note ? `${tpl.note} · ` : ''}
                      Gespeichert {new Date(tpl.updated_at || tpl.created_at).toLocaleDateString('de-DE')}
                      {tpl.created_by_name ? ` von ${tpl.created_by_name}` : ''}
                    </span>
                    <button type="button" className="btn btn-sm btn-ghost btn-danger-text" onClick={() => deleteTemplate(tpl)}>
                      <Trash2 size={14} /> Vorlage löschen
                    </button>
                  </>
                );
              })()}
            </div>
          )}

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

          {(sourceType === 'projekt' ? sourceProjectId : templateId) && (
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
              ) : selectedTree.length === 0 ? (
                <p className="muted">Die Quelle enthält kein Leistungsverzeichnis.</p>
              ) : (
                <PickTree
                  nodes={selectedTree}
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
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || loadingTree || !(sourceType === 'projekt' ? sourceProjectId : templateId)}
            >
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
