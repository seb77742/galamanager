import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  FolderKanban,
  Clock,
  CalendarDays,
  Users,
  LogOut,
  Menu,
  X,
  KeyRound,
  Leaf,
  Calendar,
  Package,
  BookUser,
  Wrench,
  Calculator,
  FileText,
  Landmark,
  BookOpen,
  Camera,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { useToast } from '../hooks/useToast.js';
import { api } from '../lib/api.js';
import { ROLE_LABELS, fmtDateLong, todayISO } from '../lib/format.js';
import { Avatar, Modal, Field } from './ui.jsx';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/projekte', label: 'Projekte', icon: FolderKanban },
  { to: '/kalkulation', label: 'Kalkulation', icon: Calculator, plannerOnly: true },
  { to: '/angebote', label: 'Angebote', icon: FileText, plannerOnly: true },
  { to: '/material', label: 'Material', icon: Package },
  { to: '/adressen', label: 'Adressen', icon: BookUser },
  { to: '/lexware', label: 'Lexware Office', icon: Landmark, plannerOnly: true },
  { to: '/geraete', label: 'Geräte', icon: Wrench },
  { to: '/zeiterfassung', label: 'Zeiterfassung', icon: Clock },
  { to: '/planung', label: 'Einsatzplanung', icon: CalendarDays },
  { to: '/mitarbeiter', label: 'Mitarbeiter', icon: Users, adminOnly: true },
];

// Untere Schnellnavigation auf Smartphones (ohne eigenen Bereich „Mobil“).
// Bautagebuch und Fotos verlinken direkt in die Projektdetails des heute zugeteilten Projekts.
const MOBILE_NAV = [
  { key: 'dashboard', to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { key: 'projects', to: '/projekte', label: 'Projekte', icon: FolderKanban },
  { key: 'diary', to: '/projekte', label: 'Bautagebuch', icon: BookOpen },
  { key: 'photos', to: '/projekte', label: 'Fotos', icon: Camera },
  { key: 'time', to: '/zeiterfassung', label: 'Zeiten', icon: Clock },
];

const PAGE_META = [
  { match: /^\/$/, title: 'Dashboard', subtitle: 'Überblick über deinen Betrieb' },
  { match: /^\/projekte\/[^/]+/, title: 'Projektdetails', subtitle: 'Zeiten, Material, Geräte und Leistungsverzeichnis' },
  { match: /^\/projekte/, title: 'Projekte', subtitle: 'Baustellen & Aufträge verwalten' },
  { match: /^\/angebote/, title: 'Angebote & Aufträge', subtitle: 'Angebotsübersicht und Auftragsbestand' },
  { match: /^\/kalkulation\/[^/]+/, title: 'Vorkalkulation', subtitle: 'Zuschlagskalkulation, Dokumente & Auftrag' },
  { match: /^\/kalkulation/, title: 'Kalkulation', subtitle: 'Vorkalkulation, Stammdaten & Dokumente' },
  { match: /^\/material/, title: 'Material', subtitle: 'Materiallisten für die Baustellen' },
  { match: /^\/adressen/, title: 'Adressen', subtitle: 'Kunden, Lieferanten & Mitarbeiter verwalten' },
  { match: /^\/(lexware|buchhaltung)/, title: 'Lexware Office', subtitle: 'Verbindung, Kontakte & Übergaben an Lexware Office' },
  { match: /^\/geraete/, title: 'Geräte', subtitle: 'Geräteliste des Betriebs' },
  { match: /^\/zeiterfassung/, title: 'Zeiterfassung', subtitle: 'Arbeitszeiten erfassen, prüfen & freigeben' },
  { match: /^\/planung/, title: 'Einsatzplanung', subtitle: 'Mitarbeiter, Geräte & Baustellen der Woche' },
  { match: /^\/mitarbeiter/, title: 'Mitarbeiter', subtitle: 'Team & Zugänge verwalten' },
];

function PasswordModal({ onClose }) {
  const toast = useToast();
  const [form, setForm] = useState({ current: '', next: '', repeat: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (form.next.length < 8) return setError('Das neue Passwort muss mindestens 8 Zeichen lang sein.');
    if (form.next !== form.repeat) return setError('Die beiden neuen Passwörter stimmen nicht überein.');
    setBusy(true);
    try {
      await api('/auth/password', {
        method: 'PUT',
        body: { current_password: form.current, new_password: form.next },
      });
      toast('Passwort wurde geändert.');
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Passwort ändern" subtitle="Mindestens 8 Zeichen" onClose={onClose} size="sm">
      <form onSubmit={submit} className="form">
        <Field label="Aktuelles Passwort" required>
          <input type={show ? 'text' : 'password'} value={form.current} onChange={set('current')} autoFocus required autoComplete="current-password" />
        </Field>
        <Field label="Neues Passwort" required>
          <input type={show ? 'text' : 'password'} value={form.next} onChange={set('next')} required autoComplete="new-password" />
        </Field>
        <Field label="Neues Passwort wiederholen" required>
          <input type={show ? 'text' : 'password'} value={form.repeat} onChange={set('repeat')} required autoComplete="new-password" />
        </Field>
        <label className="checkline">
          <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
          <span>Passwörter anzeigen</span>
        </label>
        {error && <div className="alert alert-error">{error}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Speichern …' : 'Passwort speichern'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function Layout() {
  const { user, logout, isAdmin, canPlan } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  // Heutiges zugeteiltes Projekt für den Projekte-Button der unteren Leiste
  const [activeProject, setActiveProject] = useState(null);

  const meta = PAGE_META.find((m) => m.match.test(location.pathname)) || PAGE_META[0];
  const wideContent = /^\/(kalkulation|projekte)\/[^/]+\/?$/.test(location.pathname);
  const navItems = NAV_ITEMS.filter((item) => (!item.adminOnly || isAdmin) && (!item.plannerOnly || canPlan));

  // Bei jedem Seitenwechsel (auch Klick auf die aktive Verknüpfung der unteren Leiste) oben beginnen
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.key]);

  useEffect(() => {
    let alive = true;
    api('/planning/active-project')
      .then((d) => {
        if (alive) setActiveProject(d.project || null);
      })
      .catch(() => {
        if (alive) setActiveProject(null);
      });
    return () => {
      alive = false;
    };
  }, [location.pathname, user?.id]);

  const sectionParam = new URLSearchParams(location.search).get('section') || '';
  const projectTarget = activeProject ? `/projekte/${activeProject.id}` : '/projekte';
  const mobileNavItems = MOBILE_NAV.map((item) => {
    if (item.key === 'projects') return { ...item, to: projectTarget };
    if (item.key === 'diary') {
      return {
        ...item,
        to: activeProject ? `/projekte/${activeProject.id}?section=bautagebuch` : '/projekte',
      };
    }
    if (item.key === 'photos') {
      return {
        ...item,
        to: activeProject ? `/projekte/${activeProject.id}?section=fotos` : '/projekte',
      };
    }
    return item;
  });

  async function handleLogout() {
    await logout();
    toast('Du wurdest abgemeldet.');
    navigate('/login');
  }

  return (
    <div className="app-shell">
      {sidebarOpen && <div className="sidebar-overlay" onClick={() => setSidebarOpen(false)} />}

      <aside className={`sidebar ${sidebarOpen ? 'is-open' : ''}`}>
        <div className="sidebar-brand">
          <div className="brand-mark">
            <Leaf size={20} />
          </div>
          <div className="brand-text">
            <strong>Galamanager</strong>
            <span>GaLaBau Software</span>
          </div>
          <button type="button" className="sidebar-close" onClick={() => setSidebarOpen(false)} aria-label="Menü schließen">
            <X size={18} />
          </button>
        </div>

        <div className="sidebar-section">Navigation</div>
        <nav className="sidebar-nav">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) => `nav-item ${isActive ? 'is-active' : ''}`}
            >
              <item.icon size={18} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-foot">
          <div className="sidebar-user">
            <Avatar name={user.name} color={user.color} size={38} />
            <div className="sidebar-user-info">
              <strong title={user.name}>{user.name}</strong>
              <span>{ROLE_LABELS[user.role]}</span>
            </div>
            <button type="button" className="sidebar-icon-btn" title="Passwort ändern" onClick={() => setPwOpen(true)}>
              <KeyRound size={17} />
            </button>
            <button type="button" className="sidebar-icon-btn" title="Abmelden" onClick={handleLogout}>
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <button type="button" className="mobile-menu-btn" onClick={() => setSidebarOpen(true)} aria-label="Menü öffnen">
            <Menu size={20} />
          </button>
          <div className="topbar-title">
            <h1>{meta.title}</h1>
            <p>{meta.subtitle}</p>
          </div>
          <div className="topbar-right">
            <span className="date-chip">
              <Calendar size={15} />
              {fmtDateLong(todayISO())}
            </span>
          </div>
        </header>
        <div className={`content ${wideContent ? 'content-wide' : ''}`}>
          <Outlet />
        </div>
      </main>

      <nav className="mobile-bottom-nav" aria-label="Schnellnavigation">
        {mobileNavItems.map((item) => {
          const onProjects = location.pathname === '/projekte' || location.pathname.startsWith('/projekte/');
          const active =
            item.key === 'diary'
              ? onProjects && sectionParam === 'bautagebuch'
              : item.key === 'photos'
                ? onProjects && sectionParam === 'fotos'
                : item.key === 'projects'
                  ? onProjects && sectionParam !== 'bautagebuch' && sectionParam !== 'fotos'
                  : item.end
                    ? location.pathname === item.to
                    : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
          const title =
            activeProject && item.key === 'projects'
              ? `Projekt „${activeProject.name}“ öffnen`
              : activeProject && item.key === 'diary'
                ? `Bautagebuch im Projekt „${activeProject.name}“ öffnen`
                : activeProject && item.key === 'photos'
                  ? `Fotos im Projekt „${activeProject.name}“ öffnen`
                  : undefined;
          return (
            <Link
              key={item.key}
              to={item.to}
              className={`mobile-bottom-link ${active ? 'is-active' : ''}`}
              title={title}
              onClick={() => window.scrollTo(0, 0)}
            >
              <item.icon size={19} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {pwOpen && <PasswordModal onClose={() => setPwOpen(false)} />}
    </div>
  );
}
