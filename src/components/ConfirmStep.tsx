import type { GpsrData, ProductIdentity } from '../domain/types';
import { SearchSuggestions, SourcesList } from './AiBits';
import { Card, Field, Note, Select } from './ui';

type Tri = 'tak' | 'nie' | 'brak';
const toTri = (b: boolean | null): Tri => (b === true ? 'tak' : b === false ? 'nie' : 'brak');
const fromTri = (t: Tri): boolean | null => (t === 'tak' ? true : t === 'nie' ? false : null);
const triOptions: { value: Tri; label: string }[] = [
  { value: 'tak', label: 'Tak' },
  { value: 'nie', label: 'Nie' },
  { value: 'brak', label: 'Brak danych' },
];

const GPSR_FIELDS: [keyof GpsrData, string][] = [
  ['manufacturerName', 'Producent – nazwa'],
  ['manufacturerAddress', 'Producent – adres'],
  ['manufacturerContact', 'Producent – kontakt'],
  ['euResponsibleName', 'Osoba odpowiedzialna w UE – nazwa'],
  ['euResponsibleAddress', 'Osoba odpowiedzialna w UE – adres'],
  ['euResponsibleContact', 'Osoba odpowiedzialna w UE – kontakt'],
];

/** Krok 2: wynik identyfikacji do potwierdzenia lub poprawy. Wyszukiwanie ofert rusza dopiero po potwierdzeniu. */
export function ConfirmStep(props: {
  identity: ProductIdentity;
  onChange: (id: ProductIdentity) => void;
  onConfirm: () => void;
  onBack: () => void;
  onManual: () => void;
  estimate: { total: number; search: number };
  busy: boolean;
}) {
  const id = props.identity;
  const set = <K extends keyof ProductIdentity>(k: K, v: ProductIdentity[K]) => props.onChange({ ...id, [k]: v, confirmed: false });
  const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);

  return (
    <div className="stack">
      <Note>
        Sprawdź i popraw dane znalezione przez AI. To podpowiedź – zatwierdzasz Ty. Wyszukiwanie ofert ruszy po kliknięciu „Potwierdź”.
      </Note>
      <Card title="Produkt">
        <div className="grid">
          <Field label="Producent">
            <input value={id.manufacturer} onChange={(e) => set('manufacturer', e.target.value)} />
          </Field>
          <Field label="Model">
            <input value={id.model} onChange={(e) => set('model', e.target.value)} />
          </Field>
          <Field label="EAN">
            <input value={id.ean} inputMode="numeric" onChange={(e) => set('ean', e.target.value)} />
          </Field>
          <Field label="Kategoria">
            <input value={id.category} onChange={(e) => set('category', e.target.value)} />
          </Field>
          <Field label="Nazwa polska">
            <input value={id.namePl} onChange={(e) => set('namePl', e.target.value)} />
          </Field>
          <Field label="Nazwa niemiecka">
            <input value={id.nameDe} onChange={(e) => set('nameDe', e.target.value)} />
          </Field>
        </div>
        <Field label="Warianty (jeden w linii)">
          <textarea rows={2} value={id.variants.join('\n')} onChange={(e) => set('variants', lines(e.target.value))} />
        </Field>
      </Card>

      <Card title="Różnice PL vs DE">
        {id.plDeDifferences.length > 0 ? (
          <Note tone="warn">Te różnice mogą utrudnić lub uniemożliwić sprzedaż w Niemczech – opis oferty musi je wymieniać.</Note>
        ) : (
          <p className="hint">AI nie znalazło różnic. Sprawdź sam: klawiatura (QWERTZ), instrukcja i opakowanie po niemiecku, wersja regionalna, oprogramowanie, wtyczka.</p>
        )}
        <Field label="Różnice (jedna w linii)">
          <textarea rows={3} value={id.plDeDifferences.join('\n')} onChange={(e) => set('plDeDifferences', lines(e.target.value))} />
        </Field>
      </Card>

      <Card title="Wymogi w Niemczech">
        <div className="grid">
          <Field label="Zawiera elektronikę (ElektroG)">
            <Select value={toTri(id.hasElectronics)} onChange={(v) => set('hasElectronics', fromTri(v))} options={triOptions} />
          </Field>
          <Field label="Zawiera baterie (BattG)">
            <Select value={toTri(id.hasBatteries)} onChange={(v) => set('hasBatteries', fromTri(v))} options={triOptions} />
          </Field>
          <Field label="Wymaga Grundpreis (PAngV)">
            <Select value={toTri(id.grundpreisRequired)} onChange={(v) => set('grundpreisRequired', fromTri(v))} options={triOptions} />
          </Field>
          {id.grundpreisRequired && (
            <Field label="Jednostka Grundpreis">
              <input value={id.grundpreisUnit} onChange={(e) => set('grundpreisUnit', e.target.value)} placeholder="np. 1 kg, 1 l" />
            </Field>
          )}
        </div>
        <h3>Dane GPSR</h3>
        <div className="grid">
          {GPSR_FIELDS.map(([k, label]) => (
            <Field key={k} label={label}>
              <input
                className={id.gpsr[k] ? '' : 'missing'}
                value={id.gpsr[k]}
                placeholder="brak danych – uzupełnij przed publikacją"
                onChange={(e) => set('gpsr', { ...id.gpsr, [k]: e.target.value })}
              />
            </Field>
          ))}
        </div>
        {id.notes && <p className="hint">Uwagi AI: {id.notes}</p>}
      </Card>

      <Card title="Źródła">
        <SourcesList sources={id.sources} />
        <SearchSuggestions html={id.searchEntryPoint} />
      </Card>

      <div className="actions">
        <button className="ghost" onClick={props.onBack}>
          ← Produkt
        </button>
        <button className="ghost" onClick={props.onManual}>
          Wpiszę ceny ręcznie
        </button>
        <button className="primary" disabled={props.busy} onClick={props.onConfirm}>
          Potwierdź i szukaj ofert (ok. {props.estimate.total} wywołań AI, {props.estimate.search} z wyszukiwarką)
        </button>
      </div>
    </div>
  );
}
