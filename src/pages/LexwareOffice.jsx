import AccountingLexware from '../components/AccountingLexware.jsx';

// Bereich „Lexware Office“ (früher „Buchhaltung“): Verbindung, Kontaktsynchronisation und Übersicht der
// LV-Übergaben. Rechnungen werden nicht in Galamanager geführt, sondern in Lexware Office geschrieben.
export default function LexwareOffice() {
  return (
    <div className="page accounting-page">
      <AccountingLexware />
    </div>
  );
}
