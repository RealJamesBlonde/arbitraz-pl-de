import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { dutyWarning, type CalcResult } from '../calc/calculator';
import { defaultFees, KNOWLEDGE_DATE } from '../domain/defaults';
import { ageLabel, buildCombinations, countUnverified, isNonEuSource, marginColor, productFlags, type Combination } from '../domain/rules';
import { CONFIDENCE_LABEL, MARKETS, SOURCES, type CalcSettings, type ProductForm, type PurchaseOffer, type SaleOffer, type SellerProfile } from '../domain/types';
import { eur, pct, zl } from '../format';
import { Card, Field, Note, Num, Toggle } from './ui';
import { AiLink } from './AiBits';

const demandLabel = { wysoki: 'wysoki', sredni: 'średni', niski: 'niski', brak: 'brak danych' } as const;
const marketLabel = (id: string) => MARKETS.find((m) => m.id === id)?.label ?? id;
const sourceLabel = (id: string) => SOURCES.find((s) => s.id === id)?.label ?? id;

export function ResultsStep(props: {
  product: ProductForm;
  profile: SellerProfile;
  settings: CalcSettings;
  purchases: PurchaseOffer[];
  sales: SaleOffer[];
  onSettings: (s: CalcSettings) => void;
  onBack: () => void;
  /** Etap 2: pobranie kursu przez Gemini z wyszukiwarką. */
  onFetchRate?: () => void;
  rateBusy?: boolean;
  /** Błąd / sugestie wyszukiwania dla kursu. */
  rateExtra?: ReactNode;
}) {
  const { product, profile, settings } = props;
  const combos = useMemo(
    () => buildCombinations(props.purchases, props.sales, product, profile, settings),
    [props.purchases, props.sales, product, profile, settings],
  );
  const [open, setOpen] = useState<string | null>(null);
  const pendingCount = countUnverified(
    props.purchases,
    props.sales.filter((x) => product.markets.includes(x.market)),
  );
  const flags = productFlags(product, profile);
  const anyNonEu = props.purchases.some((p) => !p.rejected && isNonEuSource(p.source));
  const dutyWarn = anyNonEu ? dutyWarning() : null;

  return (
    <div className="stack">
      <SettingsPanel
        settings={settings}
        onChange={props.onSettings}
        electronics={product.hasElectronics}
        onFetchRate={props.onFetchRate}
        rateBusy={props.rateBusy}
        rateExtra={props.rateExtra}
      />

      <Card title="Wyniki: kup tu → sprzedaj tam">
        {pendingCount > 0 && (
          <Note tone="warn">
            {settings.includeUnverified
              ? `W tabeli są też ceny niezweryfikowane (${pendingCount}) – oznaczone ⚠️ i na końcu listy.`
              : `${pendingCount} ${pendingCount === 1 ? 'oferta z ceną niezweryfikowaną czeka' : 'ofert(y) z cenami niezweryfikowanymi czeka'} na potwierdzenie – nie ma ich w tabeli. Sprawdź cenę w sklepie i kliknij „Potwierdzam cenę” w kroku „Oferty” albo wpisz cenę.`}
            <div>
              <Toggle
                checked={settings.includeUnverified === true}
                onChange={(v) => props.onSettings({ ...settings, includeUnverified: v })}
                label="Pokaż też kombinacje z cenami niezweryfikowanymi"
              />
            </div>
          </Note>
        )}
        {combos.length === 0 && <Note tone="warn">Brak kombinacji do policzenia – uzupełnij lub potwierdź ceny w kroku „Oferty”.</Note>}
        {combos.length > 0 && (
          <div className="table-wrap">
            <table className="results">
              <thead>
                <tr>
                  <th>Kup</th>
                  <th>Sprzedaj</th>
                  <th className="num">Cena sprzedaży</th>
                  <th className="num">Zysk przed podatkiem</th>
                  <th className="num">Po podatku</th>
                  <th className="num">Marża</th>
                  <th className="num">ROI</th>
                  <th className="num">Próg rentowności</th>
                  <th>Popyt</th>
                  <th>Wiek ceny</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {combos.map((c) => (
                  <Fragment key={c.key}>
                    <ComboRow c={c} settings={settings} open={open === c.key} onToggle={() => setOpen(open === c.key ? null : c.key)} />
                    {open === c.key && (
                      <tr className="details-row">
                        <td colSpan={11}>
                          <ComboDetails c={c} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="hint">
          Kolory marży: zielony &gt; {settings.greenFromPct}%, żółty {settings.yellowFromPct}–{settings.greenFromPct}%, czerwony &lt;{' '}
          {settings.yellowFromPct}%. Kliknij wiersz, żeby zobaczyć „skąd ta liczba”.
        </p>
        {dutyWarn && <Note tone="warn">{dutyWarn}</Note>}
        <Note>
          Uproszczenia tej wersji: VAT od kosztów usług (wysyłka, prowizje) nie jest odliczany; kwoty usług wpisujemy tak, jak faktycznie je
          płacimy. Podatek dochodowy orientacyjnie, bez ZUS, kwoty wolnej i ulg.
        </Note>
        {profile.marginScheme && profile.vatStatus !== 'exempt' && (
          <Note>
            Procedurę marży stosuję tylko do ofert „używany” bez faktury VAT (osoba prywatna, OLX albo faktura = nie). Pozostałe oferty mają
            zwykły VAT wg profilu. Warunki stosowania procedury marży skonsultuj z księgowym.
          </Note>
        )}
      </Card>

      <Card title="Wymogi i ryzyka (wg profilu i cech produktu)">
        <ul className="flags">
          {flags.map((f) => (
            <li key={f.text} className={`flag ${f.level}`}>
              {f.text}
            </li>
          ))}
        </ul>
        <p className="hint">Flagi ryzyka od AI (podróbki, blokady marek, GPSR, Grundpreis) pojawią się w Etapie 3. Stan wiedzy na {KNOWLEDGE_DATE}.</p>
      </Card>

      <div className="actions">
        <button className="ghost" onClick={props.onBack}>
          ← Oferty
        </button>
      </div>
    </div>
  );
}

function ComboRow(props: { c: Combination; settings: CalcSettings; open: boolean; onToggle: () => void }) {
  const { c, settings } = props;
  const r = c.withoutDiscount;
  const color = marginColor(r.marginPct, settings);
  const s = c.suggestion;
  const rowClass = `combo ${color}` + (c.unverified ? ' unverified' : '');
  return (
    <>
    <tr className={rowClass + (s?.cannotCompete ? ' has-msg' : '')} onClick={props.onToggle}>
      <td>
        {c.unverified && <span title="Cena niezweryfikowana – sprawdź link">⚠️ </span>}
        {sourceLabel(c.purchase.source)}
        {c.purchase.seller && <div className="sub">{c.purchase.seller}</div>}
        <div className="sub">{zl(c.purchase.unitPrice)}</div>
        {r.marginSchemeApplied && <div className="sub">procedura marży</div>}
      </td>
      <td>{marketLabel(c.sale.market)}</td>
      <td className="num">
        {eur(c.priceUsedEur)}
        <div className="sub">{c.priceSource === 'moja' ? 'moja cena' : `konkurencja −${settings.undercutPct}%`}</div>
      </td>
      <td className="num strong">
        {zl(r.profitBeforeTax)}
        <div className="sub">{eur(r.profitBeforeTaxEur)}</div>
        {c.withDiscount && <div className="sub">z rabatem: {zl(c.withDiscount.profitBeforeTax)}</div>}
      </td>
      <td className="num">{zl(r.profitAfterTax)}</td>
      <td className="num">
        <span className={`pill ${color}`}>{pct(r.marginPct)}</span>
      </td>
      <td className="num">{pct(r.roiPct)}</td>
      <td className="num">{c.breakEvenEur === null ? '—' : eur(c.breakEvenEur)}</td>
      <td>
        {demandLabel[c.sale.demand]}
        {c.sale.demandNote && <div className="sub">{c.sale.demandNote}</div>}
      </td>
      <td>
        {c.purchase.fromCache || c.sale.fromCache ? `z cache, ${ageLabel(c.oldestEntry)}` : ageLabel(c.oldestEntry)}
        <div className="sub">
          zakup: {CONFIDENCE_LABEL[c.purchase.confidence]}
          <br />
          sprzedaż: {CONFIDENCE_LABEL[c.sale.confidence]}
        </div>
      </td>
      <td>{props.open ? '▲' : '▼'}</td>
    </tr>
    {s?.cannotCompete && (
      <tr className={rowClass + ' msg-row'} onClick={props.onToggle}>
        <td colSpan={11}>
          <span className="row-msg">
            {s.minMarginTotalEur === null
              ? `Nie da się konkurować ceną – minimalnej marży ${settings.minMarginPct}% nie da się osiągnąć przy tych kosztach, konkurencja ${eur(c.sale.competitorPriceEur)}`
              : `Nie da się konkurować ceną – potrzebna cena ${eur(s.minMarginTotalEur)}, konkurencja ${eur(c.sale.competitorPriceEur)}`}
          </span>
        </td>
      </tr>
    )}
    </>
  );
}

function ComboDetails({ c }: { c: Combination }) {
  const s = c.suggestion;
  return (
    <div className="details">
      {s && (
        <div className="suggest">
          <strong>Proponowana cena sprzedaży: </strong>
          {s.proposedTotalEur === null ? (
            <span className="danger-text">minimalnej marży nie da się osiągnąć przy tych kosztach.</span>
          ) : (
            <span>{eur(s.proposedTotalEur)} (z wysyłką)</span>
          )}
        </div>
      )}
      <div className="variants">
        <Breakdown title="Wariant BEZ rabatu (czy opłacalny na stałe)" r={c.withoutDiscount} />
        {c.withDiscount && <Breakdown title="Wariant Z rabatem" r={c.withDiscount} />}
      </div>
      {c.sale.market === 'amazon' && (
        <p className="hint">Najniższa cena na Amazonie to nie zawsze cena Buy Box. Wysyłka z PL (2–4 dni) przegrywa zwykle z ofertami Prime.</p>
      )}
      <div className="links">
        {c.purchase.link && (
          <span>
            <a href={c.purchase.link} target="_blank" rel="noreferrer noopener">
              {c.purchase.searchLinkShop ? `Zakup: szukaj w ${c.purchase.searchLinkShop} ↗ (sprawdź cenę ręcznie)` : 'Oferta zakupu ↗'}
            </a>
            {c.purchase.searchLinkShop && c.purchase.aiLink && <AiLink url={c.purchase.aiLink} />}
          </span>
        )}
        {c.sale.link && (
          <span>
            <a href={c.sale.link} target="_blank" rel="noreferrer noopener">
              {c.sale.searchLinkShop ? `Konkurencja: szukaj w ${c.sale.searchLinkShop} ↗ (sprawdź cenę ręcznie)` : 'Konkurencja ↗'}
            </a>
            {c.sale.searchLinkShop && c.sale.aiLink && <AiLink url={c.sale.aiLink} />}
          </span>
        )}
      </div>
    </div>
  );
}

function Breakdown({ title, r }: { title: string; r: CalcResult }) {
  return (
    <details className="breakdown" open>
      <summary>{title} – skąd ta liczba</summary>
      <table>
        <tbody>
          {r.breakdown.map((l) => (
            <tr key={l.label} className={l.kind}>
              <td>{l.label}</td>
              <td className="num">
                {l.kind === 'minus' ? '− ' : l.kind === 'plus' ? '+ ' : ''}
                {zl(l.value)}
              </td>
            </tr>
          ))}
          <tr className="info">
            <td>Przychód netto (podstawa marży)</td>
            <td className="num">{zl(r.netRevenue)}</td>
          </tr>
          <tr className="info">
            <td>Marża / ROI</td>
            <td className="num">
              {pct(r.marginPct)} / {pct(r.roiPct)}
            </td>
          </tr>
        </tbody>
      </table>
      {r.notes.map((n) => (
        <p key={n} className="hint">
          {n}
        </p>
      ))}
    </details>
  );
}

function SettingsPanel(props: {
  settings: CalcSettings;
  onChange: (s: CalcSettings) => void;
  electronics: boolean;
  onFetchRate?: () => void;
  rateBusy?: boolean;
  rateExtra?: ReactNode;
}) {
  const s = props.settings;
  const set = <K extends keyof CalcSettings>(k: K, v: CalcSettings[K]) => props.onChange({ ...s, [k]: v });
  return (
    <Card title="Ustawienia kalkulatora">
      <details>
        <summary>
          Kurs {s.exchangeRate.toString().replace('.', ',')} · spread {s.eurAccount ? 0 : s.spreadPct}% · wysyłka {zl(s.shippingToCustomer)} · zwroty{' '}
          {s.returnRatePct}% · min. marża {s.minMarginPct}% (rozwiń, żeby zmienić)
        </summary>
        <div className="grid">
          <Field
            label="Kurs EUR/PLN"
            hint={
              s.exchangeRateSource
                ? `Źródło: ${s.exchangeRateSource}${s.exchangeRateDate ? `, kurs z ${s.exchangeRateDate}` : ''}`
                : s.exchangeRateDate
                  ? `Wpisany ręcznie ${new Date(s.exchangeRateDate).toLocaleDateString('pl-PL')}`
                  : 'Wpisz ręcznie lub pobierz przez AI.'
            }
          >
            <div className="row">
              <Num
                value={s.exchangeRate}
                onChange={(v) => props.onChange({ ...s, exchangeRate: v, exchangeRateDate: new Date().toISOString(), exchangeRateSource: '', exchangeRateUrl: '' })}
                suffix="zł"
                min={0}
              />
              {props.onFetchRate && (
                <button className="small" type="button" disabled={props.rateBusy} onClick={props.onFetchRate}>
                  Pobierz aktualny
                </button>
              )}
            </div>
            {s.exchangeRateUrl && (
              <a className="hint" href={s.exchangeRateUrl} target="_blank" rel="noreferrer noopener">
                źródło kursu ↗
              </a>
            )}
          </Field>
          <Field label="Spread przy przewalutowaniu wypłat">
            <Num value={s.spreadPct} onChange={(v) => set('spreadPct', v)} suffix="%" min={0} />
          </Field>
          <div className="field">
            <span className="field-label">&nbsp;</span>
            <Toggle checked={s.eurAccount} onChange={(v) => set('eurAccount', v)} label="Mam konto w EUR (spread 0%)" />
          </div>
          <Field label="Wysyłka PL → DE do klienta">
            <Num value={s.shippingToCustomer} onChange={(v) => set('shippingToCustomer', v)} suffix="zł" min={0} />
          </Field>
          <Field label="Wysyłka płacona przez klienta" hint="0 = darmowa wysyłka">
            <Num value={s.customerShippingEur} onChange={(v) => set('customerShippingEur', v)} suffix="€" min={0} />
          </Field>
        </div>

        {props.rateExtra}
        <h3>Prowizje platform</h3>
        <p className="hint">Wartości domyślne przybliżone – sprawdź aktualny cennik. Amazon: tylko wysyłka własna (FBM).</p>
        <div className="grid">
          {MARKETS.map((m) => (
            <Field key={m.id} label={m.label}>
              <div className="row">
                <Num value={s.fees[m.id].pct} onChange={(v) => set('fees', { ...s.fees, [m.id]: { ...s.fees[m.id], pct: v } })} suffix="%" min={0} width="6.5rem" />
                <span>+</span>
                <Num value={s.fees[m.id].fixedEur} onChange={(v) => set('fees', { ...s.fees, [m.id]: { ...s.fees[m.id], fixedEur: v } })} suffix="€" min={0} width="6.5rem" />
              </div>
            </Field>
          ))}
        </div>
        <button className="small ghost" onClick={() => set('fees', structuredClone(defaultFees))}>
          Przywróć domyślne prowizje
        </button>

        <h3>Zwroty</h3>
        <div className="grid">
          <Field label="Odsetek zwrotów" hint="Dla elektroniki zalecane 10%.">
            <Num value={s.returnRatePct} onChange={(v) => set('returnRatePct', v)} suffix="%" min={0} />
          </Field>
          <Field label="Koszt jednego zwrotu (DE → PL)">
            <Num value={s.returnCost} onChange={(v) => set('returnCost', v)} suffix="zł" min={0} />
          </Field>
          <Field label="Zwroty niesprzedawalne jako nowe">
            <Num value={s.unsellablePct} onChange={(v) => set('unsellablePct', v)} suffix="%" min={0} />
          </Field>
          <Field label="Utrata wartości takiej sztuki">
            <Num value={s.valueLossPct} onChange={(v) => set('valueLossPct', v)} suffix="%" min={0} />
          </Field>
        </div>
        {props.electronics && s.returnRatePct < 10 && (
          <button className="small ghost" onClick={() => set('returnRatePct', 10)}>
            Ustaw 10% zwrotów (elektronika)
          </button>
        )}

        <h3>Cena i progi</h3>
        <div className="grid">
          <Field label="Minimalna marża">
            <Num value={s.minMarginPct} onChange={(v) => set('minMarginPct', v)} suffix="%" />
          </Field>
          <Field label="Proponowana cena: poniżej najtańszej konkurencji o">
            <Num value={s.undercutPct} onChange={(v) => set('undercutPct', v)} suffix="%" min={0} />
          </Field>
          <Field label="Zielony od marży">
            <Num value={s.greenFromPct} onChange={(v) => set('greenFromPct', v)} suffix="%" />
          </Field>
          <Field label="Żółty od marży">
            <Num value={s.yellowFromPct} onChange={(v) => set('yellowFromPct', v)} suffix="%" />
          </Field>
        </div>
      </details>
    </Card>
  );
}
