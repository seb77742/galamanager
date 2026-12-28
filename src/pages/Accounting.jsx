import { useSearchParams } from 'react-router-dom';
import { Inbox, FileText, Plug } from 'lucide-react';
import AccountingInbox from '../components/AccountingInbox.jsx';
import AccountingInvoices from '../components/AccountingInvoices.jsx';
import AccountingLexware from '../components/AccountingLexware.jsx';

const TABS = [
  ['posteingang', 'Posteingang', Inbox],
  ['rechnungen', 'Rechnungen', FileText],
  ['lexware', 'Lexware Office', Plug],
];

export default function Accounting() {
  const [searchParams, setSearchParams] = useSearchParams();
  const raw = searchParams.get('tab');
  const tab = TABS.some(([key]) => key === raw) ? raw : 'posteingang';

  function selectTab(key) {
    setSearchParams(key === 'posteingang' ? {} : { tab: key }, { replace: true });
  }

  return (
    <div className="page accounting-page">
      <div className="view-switch" role="group" aria-label="Buchhaltungsbereich wählen">
        {TABS.map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            className={`view-switch-btn ${tab === key ? 'is-active' : ''}`}
            aria-pressed={tab === key}
            onClick={() => selectTab(key)}
          >
            <Icon size={16} /> {label}
          </button>
        ))}
      </div>
      {tab === 'posteingang' && <AccountingInbox />}
      {tab === 'rechnungen' && <AccountingInvoices />}
      {tab === 'lexware' && <AccountingLexware />}
    </div>
  );
}
