import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './hooks/useAuth.js';
import Layout from './components/Layout.jsx';
import { FullScreenLoading } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Projects from './pages/Projects.jsx';
import ProjectDetail from './pages/ProjectDetail.jsx';
import Materials from './pages/Materials.jsx';
import Addresses from './pages/Addresses.jsx';
import Devices from './pages/Devices.jsx';
import TimeTracking from './pages/TimeTracking.jsx';
import Planning from './pages/Planning.jsx';
import Employees from './pages/Employees.jsx';
import Kalkulation from './pages/Kalkulation.jsx';
import KalkulationDetail from './pages/KalkulationDetail.jsx';
import Angebote from './pages/Angebote.jsx';
import LexwareOffice from './pages/LexwareOffice.jsx';

function Protected({ adminOnly = false, plannerOnly = false, children }) {
  const { user, loading } = useAuth();
  if (loading) return <FullScreenLoading />;
  if (!user) return <Navigate to="/login" replace />;
  if (adminOnly && user.role !== 'admin') return <Navigate to="/" replace />;
  if (plannerOnly && user.role !== 'admin' && user.role !== 'bauleiter') return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        element={
          <Protected>
            <Layout />
          </Protected>
        }
      >
        <Route path="/" element={<Dashboard />} />
        <Route path="/projekte" element={<Projects />} />
        <Route path="/projekte/:id" element={<ProjectDetail />} />
        <Route
          path="/kalkulation"
          element={
            <Protected plannerOnly>
              <Kalkulation />
            </Protected>
          }
        />
        <Route
          path="/kalkulation/:id"
          element={
            <Protected plannerOnly>
              <KalkulationDetail />
            </Protected>
          }
        />
        <Route
          path="/angebote"
          element={
            <Protected plannerOnly>
              <Angebote />
            </Protected>
          }
        />
        <Route path="/material" element={<Materials />} />
        <Route path="/adressen" element={<Addresses />} />
        <Route path="/geraete" element={<Devices />} />
        <Route path="/zeiterfassung" element={<TimeTracking />} />
        <Route
          path="/lexware"
          element={
            <Protected plannerOnly>
              <LexwareOffice />
            </Protected>
          }
        />
        <Route path="/buchhaltung" element={<Navigate to="/lexware" replace />} />
        <Route path="/planung" element={<Planning />} />
        <Route
          path="/mitarbeiter"
          element={
            <Protected adminOnly>
              <Employees />
            </Protected>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
