import type { IncomeTaxForm, VatStatus } from '../calc/calculator';
import { KNOWLEDGE_DATE } from '../domain/defaults';
import { defaultIncomeTaxRate, marketAvailability } from '../domain/rules';
import { MARKETS, type BusinessForm, type SellerProfile } from '../domain/types';
import { zl } from '../format';
import { Card, Field, Note, Num, Select, Toggle } from './ui';

export function ProfileView(props: { profile: SellerProfile; onChange: (p: SellerProfile) => void; onDone?: () => void }) {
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
      <Card title="Klucz Gemini API">
        <Note>Wyszukiwanie z AI pojawi się w Etapie 2. Teraz aplikacja działa w trybie ręcznym – nie potrzebujesz klucza.</Note>
      </Card>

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
