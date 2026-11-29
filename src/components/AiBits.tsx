import { ERROR_TEXT, type AiErrorKind } from '../ai/client';
import type { DialogState } from '../hooks/useAi';
import { CONFIDENCE_LABEL, type Confidence, type SourceLink } from '../domain/types';
import { ageLabel } from '../domain/rules';

export function ConfidenceBadge(props: { confidence: Confidence; fromCache?: boolean; enteredAt?: string; title?: string }) {
  return (
    <span className={`badge conf-${props.confidence}`} title={props.title}>
      {props.confidence === 'niezweryfikowana' && '⚠️ '}
      {CONFIDENCE_LABEL[props.confidence]}
      {props.fromCache ? ' · z cache' : ''}
      {props.enteredAt ? ` · ${new Date(props.enteredAt).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })} (${ageLabel(props.enteredAt)})` : ''}
    </span>
  );
}

/** Wskaźnik ładowania z opisem bieżącej czynności. */
export function Busy(props: { label: string | null }) {
  if (!props.label) return null;
  return (
    <div className="busy" role="status" aria-live="polite">
      <span className="spinner" aria-hidden />
      {props.label}
    </div>
  );
}

/** Błąd AI z przyciskami „spróbuj ponownie” i „wpisz ręcznie”. */
export function AiErrorBox(props: {
  kind: AiErrorKind;
  message?: string;
  context?: string;
  onRetry?: () => void;
  onManual?: () => void;
  onProfile?: () => void;
}) {
  const msg = props.message || ERROR_TEXT[props.kind];
  return (
    <div className="note danger ai-error">
      <div>
        {props.context && <strong>{props.context}: </strong>}
        {msg}
      </div>
      <div className="row wrap">
        {(props.kind === 'noKey' || props.kind === 'invalidKey') && props.onProfile && (
          <button className="small" onClick={props.onProfile}>
            Otwórz profil (klucz API)
          </button>
        )}
        {props.onRetry && props.kind !== 'noKey' && (
          <button className="small" onClick={props.onRetry}>
            Spróbuj ponownie
          </button>
        )}
        {props.onManual && (
          <button className="small" onClick={props.onManual}>
            Wpisz ręcznie
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Sugestie wyszukiwania Google (searchEntryPoint.renderedContent) – wyświetlane bez zmian, zgodnie z wymaganiami Google.
 * Izolowane w iframe (sandbox), linki otwierają się w nowej karcie.
 */
export function SearchSuggestions(props: { html?: string }) {
  if (!props.html) return null;
  const doc = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"></head><body style="margin:0">${props.html}</body></html>`;
  return (
    <iframe
      className="search-suggestions"
      title="Sugestie wyszukiwania Google"
      sandbox="allow-popups allow-popups-to-escape-sandbox"
      srcDoc={doc}
    />
  );
}

export function SourcesList(props: { sources: SourceLink[] }) {
  if (!props.sources.length) return <p className="hint">Brak źródeł w metadanych wyszukiwania.</p>;
  return (
    <ul className="sources">
      {props.sources.map((s) => (
        <li key={s.uri}>
          <a href={s.uri} target="_blank" rel="noreferrer noopener">
            {s.domain ?? s.title}
          </a>
          {s.domain && s.title !== s.domain && <span className="sub"> – {s.title}</span>}
        </li>
      ))}
    </ul>
  );
}

export function Dialog(props: { state: DialogState | null }) {
  const d = props.state;
  if (!d) return null;
  return (
    <div className="dialog-backdrop" role="dialog" aria-modal="true">
      <div className="dialog">
        <p>{d.message}</p>
        <div className="actions">
          {d.options.map((o) => (
            <button key={o.label} className={o.primary ? 'primary' : ''} onClick={() => d.resolve(o.value)}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Drugi, mniejszy link: adres podany przez AI, niepotwierdzony. */
export function AiLink({ url }: { url: string }) {
  return (
    <span className="ai-link">
      <a href={url} target="_blank" rel="noreferrer noopener nofollow">
        link od AI ↗
      </a>{' '}
      – może nie działać
    </span>
  );
}
