import type { ReactNode } from 'react';
import { KNOWLEDGE_DATE } from '../domain/defaults';
import { marketAvailability, productFlags } from '../domain/rules';
import { MARKETS, SOURCES, type Market, type ProductForm, type SellerProfile } from '../domain/types';
import { Card, Field, Note, Num, NumInput, Select, Toggle } from './ui';

export function ProductStep(props: {
  product: ProductForm;
  profile: SellerProfile;
  onChange: (p: ProductForm) => void;
  onManual: () => void;
  /** Etap 2: identyfikacja i wyszukiwanie przez Gemini. */
  onSearchAi?: () => void;
  hasApiKey?: boolean;
  busy?: boolean;
  aiError?: ReactNode;
}) {
  const p = props.product;
  const set = <K extends keyof ProductForm>(k: K, v: ProductForm[K]) => props.onChange({ ...p, [k]: v });
  const toggleIn = <T,>(list: T[], item: T, on: boolean) => (on ? [...new Set([...list, item])] : list.filter((x) => x !== item));
  const qtyPreset = [1, 5, 10].includes(p.quantity) ? String(p.quantity) : 'custom';
  const canGo = p.name.trim() !== '' || p.ean.trim() !== '' || p.link.trim() !== '';
  const flags = productFlags(p, props.profile).filter((f) => f.level === 'red');

  return (
    <div className="stack">
      <Card title="Produkt">
        <div className="grid">
          <Field label="Nazwa produktu">
            <input value={p.name} onChange={(e) => set('name', e.target.value)} placeholder="np. Logitech MX Master 3S" />
          </Field>
          <Field label="Kod EAN">
            <input value={p.ean} inputMode="numeric" onChange={(e) => set('ean', e.target.value)} placeholder="np. 5099206103310" />
          </Field>
          <Field label="Link do oferty">
            <input value={p.link} type="url" onChange={(e) => set('link', e.target.value)} placeholder="https://…" />
          </Field>
        </div>
        <div className="grid">
          <Field label="Stan">
            <Select
              value={p.condition}
              onChange={(v) => set('condition', v)}
              options={[
                { value: 'nowy', label: 'Nowy' },
                { value: 'uzywany', label: 'Używany' },
              ]}
            />
          </Field>
          <Field label="Ilość do zakupu" hint="Cena hurtowa może być niższa.">
            <div className="row">
              <Select
                value={qtyPreset}
                onChange={(v) => set('quantity', v === 'custom' ? (qtyPreset === 'custom' ? p.quantity : 2) : Number(v))}
                options={[
                  { value: '1', label: '1 szt.' },
                  { value: '5', label: '5 szt.' },
                  { value: '10', label: '10 szt.' },
                  { value: 'custom', label: 'Własna' },
                ]}
              />
              {qtyPreset === 'custom' && <Num value={p.quantity} onChange={(v) => set('quantity', Math.max(1, Math.round(v)))} suffix="szt." min={1} width="7rem" />}
            </div>
          </Field>
        </div>
        {p.condition === 'uzywany' && (
          <Note tone="warn">Towar używany – porównanie cen jest mniej wiarygodne (stan, kompletność i opis różnią się między ofertami).</Note>
        )}
        <div className="toggles">
          <Toggle checked={p.hasElectronics} onChange={(v) => set('hasElectronics', v)} label="Zawiera elektronikę (ElektroG/WEEE)" />
          <Toggle checked={p.hasBatteries} onChange={(v) => set('hasBatteries', v)} label="Zawiera baterie (BattG)" />
        </div>
        {flags.map((f) => (
          <Note key={f.text} tone="danger">
            {f.text}
          </Note>
        ))}
      </Card>

      <Card title="Rynki sprzedaży w DE">
        <div className="toggles">
          {MARKETS.map((m) => {
            const a = marketAvailability(m.id, props.profile);
            return (
              <div key={m.id}>
                <Toggle
                  checked={a.available && p.markets.includes(m.id)}
                  disabled={!a.available}
                  onChange={(on) => set('markets', toggleIn<Market>(p.markets, m.id, on))}
                  label={m.label}
                />
                {!a.available && <div className="hint danger-text">{a.reasons.join('; ')}</div>}
                {a.available && a.warnings.map((w) => <div key={w} className="hint warn-text">{w}</div>)}
              </div>
            );
          })}
        </div>
        <p className="hint">Stan wiedzy na {KNOWLEDGE_DATE} – sprawdź aktualne zasady platformy.</p>
      </Card>

      <Card title="Źródła zakupu">
        <div className="toggles">
          {SOURCES.map((s) => (
            <Toggle
              key={s.id}
              checked={p.sources.includes(s.id)}
              onChange={(on) => set('sources', toggleIn(p.sources, s.id, on))}
              label={s.label + (s.optional ? ' (opcjonalnie)' : '')}
            />
          ))}
        </div>
      </Card>

      <Card title="Rabat przy zakupie (opcjonalnie)">
        <div className="grid">
          <Field label="Rodzaj">
            <Select
              value={p.discountType}
              onChange={(v) => set('discountType', v)}
              options={[
                { value: 'amount', label: 'Kwota (zł, za całe zamówienie)' },
                { value: 'percent', label: 'Procent od ceny' },
              ]}
            />
          </Field>
          <Field label="Wartość">
            <NumInput value={p.discountValue || null} onChange={(v) => set('discountValue', Math.max(0, v ?? 0))} suffix={p.discountType === 'percent' ? '%' : 'zł'} placeholder="0" />
          </Field>
          <Field label="Charakter rabatu">
            <Select
              value={p.discountRecurring ? 'rec' : 'once'}
              onChange={(v) => set('discountRecurring', v === 'rec')}
              options={[
                { value: 'once', label: 'Jednorazowy' },
                { value: 'rec', label: 'Powtarzalny' },
              ]}
            />
          </Field>
        </div>
      </Card>

      <div className="actions">
        <button className="ghost" disabled={!canGo || props.busy} onClick={props.onManual}>
          Wpiszę ceny ręcznie →
        </button>
        <button
          className="primary"
          disabled={!canGo || props.busy || !props.onSearchAi}
          onClick={props.onSearchAi}
          title={props.hasApiKey ? undefined : 'Wpisz klucz Gemini API w profilu sprzedawcy'}
        >
          Szukaj z AI →
        </button>
      </div>
      {props.aiError}
      {canGo && !props.hasApiKey && <p className="hint right">Wyszukiwanie z AI wymaga klucza Gemini API (Profil sprzedawcy).</p>}
      {!canGo && <p className="hint right">Podaj nazwę, EAN lub link do oferty.</p>}
    </div>
  );
}
