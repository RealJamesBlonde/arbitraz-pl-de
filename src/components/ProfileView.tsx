import type { IncomeTaxForm, VatStatus } from '../calc/calculator';
import { KNOWLEDGE_DATE } from '../domain/defaults';
import { defaultIncomeTaxRate, marketAvailability } from '../domain/rules';
import { MARKETS, type AiSettings, type BusinessForm, type SellerProfile } from '../domain/types';
import { MODELS } from '../ai/config';
import { useState } from 'react';
import { zl } from '../format';
import { Card, Field, Note, Num, NumInput, Select, Toggle } from './ui';

export function ProfileView(props: {
  profile: SellerProfile;
  onChange: (p: SellerProfile) => void;
  ai: AiSettings;
  onAi: (a: AiSettings) => void;
  onClearCache: () => number;
  onDone?: () => void;
}) {
  const p = props.profile;
  const set = <K extends keyof SellerProfile>(k: K, v: SellerProfile[K]) => props.onChange({ ...p, [k]: v });

  const setBusinessForm = (bf: BusinessForm) => {
    const next: SellerProfile = { ...p, businessForm: bf };
    if (bf === 'nierejestrowana') {
      next.incomeTaxForm = 'skala';
      next.incomeTaxRatePct = 12;
    }
    props.onChange(next);
  };
  const setVat = (v: VatStatus) => props.onChange({ ...p, vatStatus: v, marginScheme: v === 'exempt' ? false : p.marginScheme });
  const setTaxForm = (f: IncomeTaxForm) => props.onChange({ ...p, incomeTaxForm: f, incomeTaxRatePct: defaultIncomeTaxRate(f) });

  return (
    <div className="stack">
      <AiCard ai={props.ai} onChange={props.onAi} onClearCache={props.onClearCache} />

      <Card title="Działalność i VAT">
        <div className="grid">
          <Field label="Forma działalności">
            <Select
              value={p.businessForm}
              onChange={setBusinessForm}
              options={[
                { value: 'nierejestrowana', label: 'Działalność nierejestrowana' },
                { value: 'jdg', label: 'JDG' },
                { value: 'spolka', label: 'Spółka' },
              ]}
            />
          </Field>
          <Field label="Status VAT">
            <Select
              value={p.vatStatus}
              onChange={setVat}
              options={[
                { value: 'exempt', label: 'Zwolniony z VAT' },
                { value: 'pl', label: 'Czynny VAT – stawka PL' },
                { value: 'oss', label: 'OSS – VAT niemiecki 19%' },
              ]}
            />
          </Field>
        </div>
        <Toggle
          checked={p.marginScheme}
          disabled={p.vatStatus === 'exempt'}
          title={p.vatStatus === 'exempt' ? 'Dostępne tylko przy czynnym VAT lub OSS' : undefined}
          onChange={(v) => set('marginScheme', v)}
          label="Stosuję procedurę marży dla towarów używanych"
        />
        <p className="hint">
          {p.vatStatus === 'exempt'
            ? 'Procedura marży dostępna tylko przy czynnym VAT lub OSS.'
            : 'Dotyczy tylko ofert „używany” bez faktury VAT (osoba prywatna, OLX albo faktura = nie). Pozostałe oferty liczone ze zwykłym VAT.'}
        </p>
        <Note>Zasady VAT przy sprzedaży do innych krajów UE skonsultuj z księgowym.</Note>
        {p.vatStatus !== 'oss' && (
          <Field
            label="Próg sprzedaży wysyłkowej w UE"
            hint="Licznik zużycia progu (z rejestru sprzedaży) pojawi się w Etapie 4. Po przekroczeniu progu sprzedaż do DE wymaga naliczania niemieckiego VAT (np. przez OSS) – skonsultuj z księgowym."
          >
            <Num value={p.euDistanceThresholdEur} onChange={(v) => set('euDistanceThresholdEur', v)} suffix="€" min={0} />
          </Field>
        )}
      </Card>

      <Card title="Podatek dochodowy">
        <div className="grid">
          <Field label="Forma opodatkowania">
            <Select
              value={p.incomeTaxForm}
              onChange={setTaxForm}
              options={[
                { value: 'skala', label: 'Skala podatkowa (od zysku)' },
                { value: 'liniowy', label: 'Podatek liniowy (od zysku)' },
                { value: 'ryczalt', label: 'Ryczałt (od przychodu)' },
              ]}
            />
          </Field>
          <Field label="Stawka">
            <Num value={p.incomeTaxRatePct} onChange={(v) => set('incomeTaxRatePct', v)} suffix="%" min={0} />
          </Field>
        </div>
        <Note>Wyliczenie orientacyjne, bez ZUS, kwoty wolnej i ulg.</Note>
      </Card>

      <Card title="Rejestracje i dokumenty">
        <div className="toggles">
          <Toggle checked={p.hasVatEu} onChange={(v) => set('hasVatEu', v)} label="Mam numer VAT-UE" />
          <Toggle checked={p.hasLucid} onChange={(v) => set('hasLucid', v)} label="Mam rejestrację LUCID (VerpackG)" />
          <Toggle checked={p.hasElektroG} onChange={(v) => set('hasElektroG', v)} label="Mam rejestrację ElektroG / upoważnionego przedstawiciela w DE" />
          <Toggle checked={p.hasBattG} onChange={(v) => set('hasBattG', v)} label="Mam rejestrację BattG" />
          <Toggle checked={p.hasImpressum} onChange={(v) => set('hasImpressum', v)} label="Mam Impressum i Widerrufsbelehrung po niemiecku" />
        </div>
        <h3>Konta sprzedawcy</h3>
        <div className="toggles">
          {MARKETS.map((m) => {
            const a = marketAvailability(m.id, p);
            return (
              <div key={m.id}>
                <Toggle checked={p.accounts[m.id]} onChange={(v) => set('accounts', { ...p.accounts, [m.id]: v })} label={m.label} />
                {!a.available && <div className="hint danger-text">Niedostępny: {a.reasons.join('; ')}.</div>}
              </div>
            );
          })}
        </div>
        <p className="hint">Wymogi platform: stan wiedzy na {KNOWLEDGE_DATE} – sprawdź aktualne zasady platformy.</p>
        <Note>
          DAC7: platformy raportują do administracji skarbowej (która przekazuje dane do Polski) sprzedawców z min. 30 transakcjami
          lub min. 2000 € przychodu rocznie na danej platformie.
        </Note>
      </Card>

      <Card title="Koszty stałe">
        <div className="grid">
          <Field label="Koszty stałe miesięcznie" hint="Np. licencja opakowań, przedstawiciel ElektroG, abonamenty platform.">
            <Num value={p.fixedCostsMonthly} onChange={(v) => set('fixedCostsMonthly', v)} suffix="zł" min={0} />
          </Field>
          <Field label="Przewidywana liczba sprzedanych sztuk / mies.">
            <Num value={p.unitsPerMonth} onChange={(v) => set('unitsPerMonth', v)} suffix="szt." min={0} />
          </Field>
        </div>
        <p className="hint">
          Na sztukę: <strong>{zl(p.unitsPerMonth > 0 ? p.fixedCostsMonthly / p.unitsPerMonth : 0)}</strong>
        </p>
      </Card>

      {props.onDone && (
        <div className="actions">
          <button className="primary" onClick={props.onDone}>
            Zapisz profil i przejdź dalej
          </button>
        </div>
      )}
    </div>
  );
}

function AiCard(props: { ai: AiSettings; onChange: (a: AiSettings) => void; onClearCache: () => number }) {
  const a = props.ai;
  const set = <K extends keyof AiSettings>(k: K, v: AiSettings[K]) => props.onChange({ ...a, [k]: v });
  const [show, setShow] = useState(false);
  const [cleared, setCleared] = useState<number | null>(null);
  return (
    <Card title="Gemini API (wyszukiwanie z AI)">
      <Field
        label="Klucz Gemini API"
        hint="Zapisany tylko w tej przeglądarce (localStorage), nigdy w kodzie ani w eksporcie. Bez klucza aplikacja działa w trybie ręcznym."
      >
        <div className="row">
          <input
            type={show ? 'text' : 'password'}
            value={a.apiKey}
            autoComplete="off"
            spellCheck={false}
            placeholder="AIza…"
            onChange={(e) => set('apiKey', e.target.value.trim())}
          />
          <button className="small ghost" type="button" onClick={() => setShow(!show)}>
            {show ? 'Ukryj' : 'Pokaż'}
          </button>
        </div>
      </Field>
      <Note>Zalecane: ogranicz klucz w Google Cloud do Gemini API i ustaw limit budżetu.</Note>
      <div className="grid">
        <Field label="Miesięczny limit wywołań AI" hint="Po osiągnięciu aplikacja pyta przed każdym kolejnym wywołaniem. Puste = bez limitu.">
          <NumInput value={a.monthlyLimit} onChange={(v) => set('monthlyLimit', v && v > 0 ? Math.round(v) : null)} placeholder="bez limitu" />
        </Field>
        <Field label="Tolerancja zgodności ceny na stronie" hint="URL Context: cena na stronie może się różnić o tyle od podanej przez AI.">
          <Num value={a.priceTolerancePct} onChange={(v) => set('priceTolerancePct', v)} suffix="%" min={0} />
        </Field>
      </div>
      <Toggle
        checked={a.urlCheck}
        onChange={(v) => set('urlCheck', v)}
        label="Potwierdzaj ceny najlepszych kandydatów, otwierając stronę (URL Context) – dodatkowe wywołania AI"
      />
      <h3>Cache wyników wyszukiwania</h3>
      <Toggle checked={a.cacheEnabled} onChange={(v) => set('cacheEnabled', v)} label="Zapisuj wyniki wyszukiwania w tej przeglądarce (per EAN i źródło)" />
      <Note tone="warn">
        Domyślnie wyłączone. Archiwalna wersja warunków Gemini API (XI 2025) zabraniała przechowywania („cache”) wyników z Grounding with Google
        Search; nie udało się potwierdzić, czy obecna wersja to dopuszcza. Włącz dopiero po sprawdzeniu aktualnych warunków (Gemini API Additional
        Terms of Service).
      </Note>
      {a.cacheEnabled && (
        <div className="grid">
          <Field label="Ważność cache">
            <Num value={a.cacheHours} onChange={(v) => set('cacheHours', Math.max(1, v))} suffix="h" min={1} />
          </Field>
        </div>
      )}
      <div className="row wrap">
        <button className="small ghost" type="button" onClick={() => setCleared(props.onClearCache())}>
          Wyczyść zapisane wyniki
        </button>
        {cleared !== null && <span className="hint">Usunięto wpisów: {cleared}</span>}
      </div>
      <p className="hint">
        Modele: {MODELS.strong} (wyszukiwanie, identyfikacja, URL Context), {MODELS.fast} (kurs, naprawa JSON) – zmiana w pliku src/ai/config.ts.
      </p>
    </Card>
  );
}
