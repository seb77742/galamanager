import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../lib/api.js';
import { Loading } from '../components/ui.jsx';
import { DiaryMobile, PhotosMobile } from '../components/MobileCapture.jsx';

function useCaptureProjects() {
  const [state, setState] = useState({ loading: true, projects: [], projectId: '', error: '', reloadKey: 0 });

  useEffect(() => {
    let alive = true;
    Promise.all([
      api('/projects'),
      api('/planning/active-project').catch(() => ({ project: null })),
    ])
      .then(([projectsRes, activeRes]) => {
        if (!alive) return;
        setState({
          loading: false,
          projects: projectsRes.projects || [],
          projectId: activeRes.project?.id ? String(activeRes.project.id) : '',
          error: '',
          reloadKey: state.reloadKey,
        });
      })
      .catch((err) => {
        if (alive) setState((s) => ({ ...s, loading: false, error: err.message }));
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.reloadKey]);

  return {
    ...state,
    retry: () => setState((s) => ({ ...s, loading: true, error: '', reloadKey: s.reloadKey + 1 })),
  };
}

function CapturePageShell({ loading, error, projects, retry, children }) {
  if (loading) {
    return (
      <div className="page mobile-page capture-page">
        <Loading label="Wird geladen …" />
      </div>
    );
  }
  return (
    <div className="page mobile-page capture-page">
      {error && (
        <div className="alert alert-error alert-row">
          <span>Daten konnten nicht geladen werden: {error}</span>
          <button type="button" className="btn btn-sm btn-ghost" onClick={retry}>
            <RefreshCw size={15} /> Erneut versuchen
          </button>
        </div>
      )}
      {!error && projects.length === 0 && (
        <div className="alert alert-info">Es sind noch keine Projekte vorhanden. Bitte zuerst in der Verwaltung ein Projekt anlegen.</div>
      )}
      {children}
    </div>
  );
}

export function DiaryCapturePage() {
  const data = useCaptureProjects();
  return (
    <CapturePageShell {...data}>
      <DiaryMobile projects={data.projects} defaultProjectId={data.projectId} />
    </CapturePageShell>
  );
}

export function PhotosCapturePage() {
  const data = useCaptureProjects();
  return (
    <CapturePageShell {...data}>
      <PhotosMobile projects={data.projects} defaultProjectId={data.projectId} />
    </CapturePageShell>
  );
}
