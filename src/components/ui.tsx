import { useEffect, useState, type ReactNode } from 'react';

/** Pole liczbowe akceptujące przecinek dziesiętny. Pusty tekst → null. */
export function NumInput(props: {
  value: number | null;
  onChange: (v: number | null) => void;
  suffix?: string;
  min?: number;
  placeholder?: string;
  ariaLabel?: string;
  width?: string;
}) {
  const toText = (v: number | null) => (v === null || Number.isNaN(v) ? '' : String(v).replace('.', ','));
  const [text, setText] = useState(toText(props.value));
  useEffect(() => {
    const parsed = parse(text);
    if (parsed !== props.value) setText(toText(props.value));
  }, [props.value]);
  return (
    <span className="num-input" style={props.width ? { width: props.width } : undefined}>
      <input
        inputMode="decimal"
        value={text}
        placeholder={props.placeholder}
        aria-label={props.ariaLabel}
        onChange={(e) => {
          setText(e.target.value);
          const v = parse(e.target.value);
          if (v === null || !Number.isNaN(v)) props.onChange(v === null ? null : props.min !== undefined ? Math.max(props.min, v) : v);
        }}
      />
      {props.suffix && <span className="suffix">{props.suffix}</span>}
    </span>
  );
}

function parse(t: string): number | null {
  const s = t.trim().replace(/\s/g, '').replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

/** Pole liczbowe, które nigdy nie jest puste (pusty → 0). */
export function Num(props: { value: number; onChange: (v: number) => void; suffix?: string; min?: number; width?: string; ariaLabel?: string }) {
  return <NumInput {...props} onChange={(v) => props.onChange(v ?? 0)} />;
}

export function Field(props: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{props.label}</span>
      {props.children}
      {props.hint && <span className="hint">{props.hint}</span>}
    </label>
  );
}

export function Toggle(props: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode; disabled?: boolean; title?: string }) {
  return (
    <label className={'toggle' + (props.disabled ? ' disabled' : '')} title={props.title}>
      <input type="checkbox" checked={props.checked} disabled={props.disabled} onChange={(e) => props.onChange(e.target.checked)} />
      <span>{props.label}</span>
    </label>
  );
}

export function Select<T extends string>(props: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; ariaLabel?: string }) {
  return (
    <select value={props.value} aria-label={props.ariaLabel} onChange={(e) => props.onChange(e.target.value as T)}>
      {props.options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Note(props: { children: ReactNode; tone?: 'info' | 'warn' | 'danger' | 'ok' }) {
  return <div className={`note ${props.tone ?? 'info'}`}>{props.children}</div>;
}

export function Card(props: { title?: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="card">
      {(props.title || props.actions) && (
        <header className="card-head">
          {props.title && <h2>{props.title}</h2>}
          {props.actions}
        </header>
      )}
      {props.children}
    </section>
  );
}

export function Meter(props: { value: number; max: number; label: string }) {
  const ratio = props.max > 0 ? props.value / props.max : 0;
  const tone = ratio >= 1 ? 'danger' : ratio >= 0.8 ? 'warn' : 'ok';
  return (
    <div className="meter">
      <div className="meter-label">{props.label}</div>
      <div className="meter-track">
        <div className={`meter-fill ${tone}`} style={{ width: `${Math.min(100, ratio * 100)}%` }} />
      </div>
    </div>
  );
}
