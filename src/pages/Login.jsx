import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  Leaf,
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  Clock,
  CalendarDays,
  FolderKanban,
  ShieldCheck,
  Check,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.js';
import { FullScreenLoading } from '../components/ui.jsx';

const DEMO_ACCOUNTS = [
  { label: 'Admin', email: 'admin@galamanager.de', password: 'Admin123!', hint: 'Alles sehen & verwalten' },
  { label: 'Bauleiter', email: 'bauleiter@galamanager.de', password: 'Bauleiter123!', hint: 'Planen & freigeben' },
  { label: 'Mitarbeiter', email: 'mitarbeiter@galamanager.de', password: 'Mitarbeiter123!', hint: 'Zeiten erfassen' },
];

const FEATURES = [
  { icon: Clock, title: 'Zeiterfassung', text: 'Arbeitszeiten mobil erfassen und digital freigeben.' },
  { icon: CalendarDays, title: 'Einsatzplanung', text: 'Mitarbeiter und Baustellen übersichtlich für die Woche planen.' },
  { icon: FolderKanban, title: 'Projektübersicht', text: 'Fortschritt, Stunden und Status jeder Baustelle im Blick.' },
  { icon: ShieldCheck, title: 'Rollen & Rechte', text: 'Admin, Bauleitung und Mitarbeiter sehen genau das, was sie brauchen.' },
];

export default function Login() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading) return <FullScreenLoading />;
  if (user) return <Navigate to="/" replace />;

  async function submit(e) {
    e?.preventDefault();
    setError('');
    if (!email || !password) {
      setError('Bitte E-Mail und Passwort eingeben.');
      return;
    }
    setBusy(true);
    try {
      await login(email.trim(), password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function fillDemo(account) {
    setEmail(account.email);
    setPassword(account.password);
    setError('');
  }

  return (
    <div className="login-page">
      <section className="login-hero">
        <div className="login-hero-glow login-hero-glow-1" />
        <div className="login-hero-glow login-hero-glow-2" />

        <div className="login-brand">
          <div className="brand-mark brand-mark-light">
            <Leaf size={20} />
          </div>
          <span>Galamanager</span>
        </div>

        <div className="login-hero-body">
          <span className="eyebrow">Für Garten- &amp; Landschaftsbaubetriebe</span>
          <h1>
            Dein Betrieb.
            <br />
            <em>Digital im Griff.</em>
          </h1>
          <p className="login-lead">
            Zeiterfassung, Einsatzplanung und Projektverwaltung – alles an einem Ort, von der Baustelle bis ins Büro.
          </p>

          <div className="login-features">
            {FEATURES.map((f) => (
              <div key={f.title} className="login-feature">
                <div className="login-feature-icon">
                  <f.icon size={18} />
                </div>
                <div>
                  <strong>{f.title}</strong>
                  <span>{f.text}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="login-hero-foot">Galamanager · Kern-MVP · Zeiterfassung · Planung · Projekte</div>
      </section>

      <section className="login-panel">
        <div className="login-card">
          <div className="login-card-head">
            <h2>Willkommen zurück</h2>
            <p>Melde dich mit deinem Konto an.</p>
          </div>

          <form onSubmit={submit} className="form">
            <label className="field">
              <span className="field-label">E-Mail</span>
              <div className="input-icon">
                <Mail size={17} />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@betrieb.de"
                  autoComplete="email"
                  autoFocus
                  required
                />
              </div>
            </label>

            <label className="field">
              <span className="field-label">Passwort</span>
              <div className="input-icon">
                <Lock size={17} />
                <input
                  type={showPw ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  className="input-icon-btn"
                  onClick={() => setShowPw((v) => !v)}
                  aria-label={showPw ? 'Passwort verbergen' : 'Passwort anzeigen'}
                >
                  {showPw ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </label>

            {error && <div className="alert alert-error">{error}</div>}

            <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={busy}>
              {busy ? 'Anmelden …' : 'Anmelden'}
              {!busy && <ArrowRight size={18} />}
            </button>
          </form>

          <div className="demo-box">
            <div className="demo-box-head">
              <strong>Demo-Zugänge</strong>
              <span>Klicken zum Ausfüllen</span>
            </div>
            <div className="demo-accounts">
              {DEMO_ACCOUNTS.map((a) => (
                <button
                  key={a.label}
                  type="button"
                  className={`demo-account ${email === a.email ? 'is-selected' : ''}`}
                  onClick={() => fillDemo(a)}
                >
                  <span className="demo-label">{a.label}</span>
                  <span className="demo-hint">{a.hint}</span>
                  {email === a.email && <Check size={15} />}
                </button>
              ))}
            </div>
            <p className="demo-note">Demo-Daten – Passwörter stehen in der README.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
