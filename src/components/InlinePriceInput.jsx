import { useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';

// Preis direkt in der Tabellenzeile bearbeiten: Anzeige als schlichtes, rechtsbündiges Eingabefeld.
// Übernehmen mit Enter oder Klick außerhalb, Abbrechen mit Escape, leeres Feld entfernt den Preis (null).
const priceDisplayFormat = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 4 });

function formatPrice(v) {
  return v === null || v === undefined || v === '' ? '' : String(Number(v));
}

// Anzeige in deutscher Schreibweise (z. B. 12,50); beim Bearbeiten erscheint der reine Zahlenwert (12.5).
function formatPriceDisplay(v) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  return Number.isFinite(n) ? priceDisplayFormat.format(n) : '';
}

export default function InlinePriceInput({
  value,
  onCommit,
  busy = false,
  disabled = false,
  suffix = '€',
  placeholder = '–',
  label = 'Preis',
  title = '',
  disabledTitle = '',
  min = 0,
  max = 100000000,
}) {
  const [draft, setDraft] = useState('');
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState('');
  const skipCommitRef = useRef(false);
  const shownValue = focused ? draft : formatPriceDisplay(value);

  function parseDraft() {
    const raw = draft.trim().replace(',', '.');
    if (raw === '') return { ok: true, value: null };
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) return { ok: false, value: null };
    return { ok: true, value: parsed };
  }

  function commit() {
    if (disabled || busy) return true;
    const parsed = parseDraft();
    if (!parsed.ok) {
      setError('Bitte einen gültigen Preis angeben (0 oder größer).');
      return false;
    }
    setError('');
    const current = value === null || value === undefined || value === '' ? null : Number(value);
    if (parsed.value === null && current === null) return true;
    if (parsed.value !== null && current !== null && Math.abs(parsed.value - current) < 1e-9) return true;
    Promise.resolve(onCommit?.(parsed.value)).catch(() => {});
    return true;
  }

  function handleFocus(e) {
    setFocused(true);
    setDraft(formatPrice(value));
    setError('');
    e.target.select?.();
  }

  function handleBlur() {
    if (skipCommitRef.current) {
      skipCommitRef.current = false;
      setFocused(false);
      return;
    }
    setFocused(false);
    commit();
  }

  function handleKeyDown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      skipCommitRef.current = true;
      setError('');
      e.currentTarget.blur();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (commit()) {
        skipCommitRef.current = true;
        e.currentTarget.blur();
      }
    }
  }

  return (
    <span className={`price-cell ${focused ? 'is-editing' : ''} ${error ? 'is-invalid' : ''}`}>
      <span className="price-cell-field">
        <input
          type="text"
          inputMode="decimal"
          className="price-cell-input"
          value={shownValue}
          placeholder={placeholder}
          disabled={disabled || busy}
          aria-label={label}
          aria-invalid={error ? 'true' : undefined}
          title={
            disabled
              ? disabledTitle || title
              : title || 'Preis direkt bearbeiten – Enter oder Klick außerhalb speichert, Esc bricht ab'
          }
          onFocus={handleFocus}
          onChange={(e) => {
            setDraft(e.target.value);
            if (error) setError('');
          }}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
        />
        {suffix && !disabled ? <span className="price-cell-suffix">{suffix}</span> : null}
        {busy ? <LoaderCircle size={13} className="spin price-cell-busy" /> : null}
      </span>
      {error ? (
        <span className="price-cell-error" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}
