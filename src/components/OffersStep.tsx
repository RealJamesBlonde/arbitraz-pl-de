import { emptyPurchase, emptySale } from '../domain/defaults';
import { isMarginEligible, isNonEuSource } from '../domain/rules';
import { MARKETS, SOURCES, type Market, type ProductForm, type PurchaseOffer, type SaleOffer, type TriState } from '../domain/types';
import { ageLabel, confirmPrice } from '../domain/rules';
import type { TaskMeta } from '../ai/searchFlow';
import { AiErrorBox, AiLink, ConfidenceBadge, SearchSuggestions, SourcesList } from './AiBits';
import { Card, Field, Note, Num, NumInput, Select, Toggle } from './ui';

const triOptions: { value: TriState; label: string }[] = [
  { value: 'tak', label: 'Tak' },
  { value: 'nie', label: 'Nie' },
  { value: 'brak', label: 'Brak danych' },
];

export function OffersStep(props: {
  product: ProductForm;
  marginSchemeOn: boolean;
  purchases: PurchaseOffer[];
  sales: SaleOffer[];
  onPurchases: (p: PurchaseOffer[]) => void;
  onSales: (s: SaleOffer[]) => void;
  onBack: () => void;
  onNext: () => void;
  /** Wyniki wyszukiwania AI (źródła, sugestie Google, błędy) – Etap 2. */
  meta?: TaskMeta[];
  onRetryTask?: (taskId: string) => void;
  onProfile?: () => void;
  busy?: boolean;
}) {
  const { product } = props;
  const sources = SOURCES.filter((s) => product.sources.includes(s.id));
  const markets = MARKETS.filter((m) => product.markets.includes(m.id));

  // Zmiana ceny lub linku = cena wpisana ręcznie (człowiek zatwierdza/poprawia). Inne pola nie zmieniają poziomu pewności.
  const hasPrice = (o: PurchaseOffer | SaleOffer) => ('unitPrice' in o ? (o.unitPrice ?? 0) : (o.competitorPriceEur ?? 0)) > 0;
  const updP = (id: string, patch: Partial<PurchaseOffer>) =>
    props.onPurchases(props.purchases.map((o) => (o.id === id ? withManual(o, patch, ['unitPrice', 'deliveryToMe', 'link']) : o)));
  const updS = (id: string, patch: Partial<SaleOffer>) =>
    props.onSales(props.sales.map((o) => (o.id === id ? withManual(o, patch, ['competitorPriceEur', 'link']) : o)));

  const addManualFor = (taskId: string) => {
    const [kind, target] = taskId.split(':');
    if (kind === 'buy') props.onPurchases([...props.purchases, emptyPurchase(target)]);
    else props.onSales([...props.sales, emptySale(target as Market)]);
  };

  const validPurchases = props.purchases.filter((o) => !o.rejected && o.unitPrice && o.unitPrice > 0).length;
  const validSales = props.sales.filter((o) => !o.rejected && product.markets.includes(o.market) && ((o.competitorPriceEur ?? 0) > 0 || (o.myPriceEur ?? 0) > 0)).length;

  return (
    <div className="stack">
      <Card
        title="Ceny zakupu (PL / UE)"
        actions={
          <button className="small" onClick={() => props.onPurchases([...props.purchases, emptyPurchase(sources[0]?.id ?? 'allegro')])}>
            + Dodaj ofertę
          </button>
        }
      >
        {props.purchases.length === 0 && <p className="hint">Brak ofert. Dodaj co najmniej jedną.</p>}
        {props.purchases.map((o) => {
          const nonEu = isNonEuSource(o.source);
          return (
            <div key={o.id} className={'offer' + (o.rejected ? ' rejected' : '')}>
              <div className="grid">
                <Field label="Źródło">
                  <Select value={o.source} onChange={(v) => updP(o.id, { source: v })} options={SOURCES.map((s) => ({ value: s.id, label: s.label }))} />
                </Field>
                <Field label="Sprzedawca">
                  <input value={o.seller} onChange={(e) => updP(o.id, { seller: e.target.value })} />
                </Field>
                <Field label="Cena za sztukę (brutto)">
                  <NumInput value={o.unitPrice} onChange={(v) => updP(o.id, { unitPrice: v })} suffix="zł" placeholder="wpisz" />
                </Field>
                <Field label="Dostawa do mnie (za zamówienie)">
                  <Num value={o.deliveryToMe} onChange={(v) => updP(o.id, { deliveryToMe: v })} suffix="zł" min={0} />
                </Field>
                <Field label="Stan">
                  <Select
                    value={o.condition}
                    onChange={(v) => updP(o.id, { condition: v })}
                    options={[
                      { value: 'nowy', label: 'Nowy' },
                      { value: 'uzywany', label: 'Używany' },
                    ]}
                  />
                </Field>
                <Field label="Typ sprzedawcy">
                  <Select
                    value={o.sellerType}
                    onChange={(v) => updP(o.id, { sellerType: v })}
                    options={[
                      { value: 'firma', label: 'Firma' },
                      { value: 'prywatna', label: 'Osoba prywatna' },
                      { value: 'brak', label: 'Brak danych' },
                    ]}
                  />
                </Field>
                {!nonEu && (
                  <>
                    <Field label="Faktura VAT">
                      <Select value={o.vatInvoice} onChange={(v) => updP(o.id, { vatInvoice: v })} options={triOptions} />
                    </Field>
                    <Field label="Stawka VAT na fakturze">
                      <Num value={o.purchaseVatRatePct} onChange={(v) => updP(o.id, { purchaseVatRatePct: v })} suffix="%" min={0} />
                    </Field>
                  </>
                )}
                <Field label="Link">
                  <input value={o.link} type="url" onChange={(e) => updP(o.id, { link: e.target.value })} placeholder="https://…" />
                </Field>
              </div>
              {nonEu && (
                <div className="subbox">
                  <strong>Zakup spoza UE</strong>
                  <div className="grid">
                    <Field label="Cena zawiera VAT pobrany przez platformę (IOSS)">
                      <Select value={o.ioss} onChange={(v) => updP(o.id, { ioss: v })} options={triOptions} />
                    </Field>
                    <Field label="Liczba pozycji taryfowych w przesyłce">
                      <Num value={o.tariffPositions} onChange={(v) => updP(o.id, { tariffPositions: Math.max(0, Math.round(v)) })} min={0} />
                    </Field>
                  </div>
                  <div className="toggles">
                    <Toggle checked={o.dutyIncluded} onChange={(v) => updP(o.id, { dutyIncluded: v })} label="Cło wliczone w cenę" />
                    <Toggle
                      checked={o.importDocOnMe}
                      onChange={(v) => updP(o.id, { importDocOnMe: v })}
                      label="Dokument importowy wystawiony na mnie (bez IOSS)"
                    />
                  </div>
                  {o.ioss === 'brak' && <p className="hint">Brak danych o IOSS – liczę jak bez IOSS (VAT importowy 23%).</p>}
                </div>
              )}
              {(o.sellerType === 'prywatna' || o.source === 'olx') && o.vatInvoice === 'tak' && (
                <p className="hint warn-text">Zakup od osoby prywatnej / z OLX – VAT naliczony nie jest odliczany.</p>
              )}
              <OfferNotes o={o} />
              <div className="offer-foot">
                <ConfidenceBadge confidence={o.confidence} fromCache={o.fromCache} enteredAt={o.fromAi ? o.enteredAt : undefined} title={o.verifyNote} />
                {props.marginSchemeOn && (
                  <span className="badge">{isMarginEligible(o) ? 'procedura marży' : 'zwykły VAT (nie używany bez faktury)'}</span>
                )}
                <OfferLink o={o} />
                <span className="spacer" />
                {o.confidence === 'niezweryfikowana' && hasPrice(o) && (
                  <button className="small primary" onClick={() => props.onPurchases(props.purchases.map((x) => (x.id === o.id ? confirmPrice(x) : x)))} title="Sprawdziłem cenę – uwzględnij ofertę w tabeli wyników">
                    Potwierdzam cenę
                  </button>
                )}
                <button className="small ghost" onClick={() => updP(o.id, { rejected: !o.rejected })}>
                  {o.rejected ? 'Przywróć' : 'Odrzuć'}
                </button>
                <button className="small ghost" onClick={() => props.onPurchases(props.purchases.filter((x) => x.id !== o.id))}>
                  Usuń
                </button>
              </div>
            </div>
          );
        })}
      </Card>

      <Card
        title="Ceny sprzedaży w Niemczech"
        actions={
          markets.length > 0 && (
            <button className="small" onClick={() => props.onSales([...props.sales, emptySale(markets[0].id)])}>
              + Dodaj rynek
            </button>
          )
        }
      >
        {markets.length === 0 && <Note tone="warn">Nie wybrano żadnego dostępnego rynku sprzedaży – wróć do kroku „Produkt”.</Note>}
        {props.sales
          .filter((o) => product.markets.includes(o.market))
          .map((o) => (
            <div key={o.id} className={'offer' + (o.rejected ? ' rejected' : '')}>
              <div className="grid">
                <Field label="Rynek">
                  <Select value={o.market} onChange={(v) => updS(o.id, { market: v })} options={markets.map((m) => ({ value: m.id, label: m.label }))} />
                </Field>
                <Field label={`Najniższa cena konkurencji z wysyłką (stan: ${product.condition === 'nowy' ? 'nowy' : 'używany'})`}>
                  <NumInput value={o.competitorPriceEur} onChange={(v) => updS(o.id, { competitorPriceEur: v })} suffix="€" placeholder="wpisz" />
                </Field>
                <Field label="Moja cena sprzedaży z wysyłką (opcjonalnie)" hint="Puste = proponowana cena wyliczona z konkurencji.">
                  <NumInput value={o.myPriceEur} onChange={(v) => updS(o.id, { myPriceEur: v })} suffix="€" placeholder="auto" />
                </Field>
                <Field label="Cena idealo.de / geizhals.de (odniesienie)">
                  <NumInput value={o.idealoEur} onChange={(v) => updS(o.id, { idealoEur: v })} suffix="€" placeholder="brak danych" />
                </Field>
                <Field label="Liczba ofert">
                  <input value={o.offersCount} onChange={(e) => updS(o.id, { offersCount: e.target.value })} />
                </Field>
                <Field label="Popyt">
                  <Select
                    value={o.demand}
                    onChange={(v) => updS(o.id, { demand: v })}
                    options={[
                      { value: 'wysoki', label: 'Wysoki' },
                      { value: 'sredni', label: 'Średni' },
                      { value: 'niski', label: 'Niski' },
                      { value: 'brak', label: 'Brak danych' },
                    ]}
                  />
                </Field>
                <Field label="Z czego wynika popyt">
                  <input value={o.demandNote} onChange={(e) => updS(o.id, { demandNote: e.target.value })} placeholder="np. 120 verkauft, BSR 3 500" />
                </Field>
                <Field label="Link">
                  <input value={o.link} type="url" onChange={(e) => updS(o.id, { link: e.target.value })} placeholder="https://…" />
                </Field>
              </div>
              {o.market === 'amazon' && o.fromAi && (
                <p className="hint">
                  Buy Box: {o.buyBoxEur ? `${o.buyBoxEur.toFixed(2).replace('.', ',')} €` : 'brak danych'} · konkurencja Prime/FBA:{' '}
                  {o.competitorPrime === 'tak' ? 'tak' : o.competitorPrime === 'nie' ? 'nie' : 'brak danych'} · czas dostawy: {o.deliveryTime || 'brak danych'}
                  {o.seller ? ` · sprzedawca: ${o.seller}` : ''}
                </p>
              )}
              {o.fromAi && o.geizhalsEur ? <p className="hint">geizhals.de: {o.geizhalsEur.toFixed(2).replace('.', ',')} €</p> : null}
              {o.market === 'amazon' && (
                <p className="hint">Najniższa cena na Amazonie to nie zawsze cena Buy Box. Wysyłka z PL (2–4 dni) przegrywa zwykle z ofertami Prime.</p>
              )}
              <OfferNotes o={o} />
              <div className="offer-foot">
                <ConfidenceBadge confidence={o.confidence} fromCache={o.fromCache} enteredAt={o.fromAi ? o.enteredAt : undefined} title={o.verifyNote} />
                <OfferLink o={o} />
                <span className="spacer" />
                {o.confidence === 'niezweryfikowana' && hasPrice(o) && (
                  <button className="small primary" onClick={() => props.onSales(props.sales.map((x) => (x.id === o.id ? confirmPrice(x) : x)))} title="Sprawdziłem cenę – uwzględnij ofertę w tabeli wyników">
                    Potwierdzam cenę
                  </button>
                )}
                <button className="small ghost" onClick={() => updS(o.id, { rejected: !o.rejected })}>
                  {o.rejected ? 'Przywróć' : 'Odrzuć'}
                </button>
                <button className="small ghost" onClick={() => props.onSales(props.sales.filter((x) => x.id !== o.id))}>
                  Usuń
                </button>
              </div>
            </div>
          ))}
      </Card>

      {props.meta && props.meta.length > 0 && (
        <Card title="Wyszukiwanie AI – źródła">
          {props.meta.map((m) => (
            <div key={m.taskId} className="task-meta">
              <div className="row wrap">
                <strong>{m.label}</strong>
                <span className="hint">
                  {m.searchedAt ? new Date(m.searchedAt).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : ''}
                  {m.fromCache ? ` · z cache (${ageLabel(m.searchedAt!)})` : ''} · ofert: {m.offersFound}
                </span>
              </div>
              {m.error && (
                <AiErrorBox
                  kind={m.error.kind}
                  message={m.error.message}
                  onRetry={props.onRetryTask && !props.busy ? () => props.onRetryTask!(m.taskId) : undefined}
                  onManual={() => addManualFor(m.taskId)}
                  onProfile={props.onProfile}
                />
              )}
              {m.sources.length > 0 && (
                <details>
                  <summary className="hint">Źródła ({m.sources.length})</summary>
                  <SourcesList sources={m.sources} />
                </details>
              )}
              <SearchSuggestions html={m.searchEntryPoint} />
            </div>
          ))}
          <p className="hint">
            Ceny „niezweryfikowane” są szare i domyślnie na końcu tabeli wyników. Model nie wymyśla cen – gdy nic nie znalazł, wpisz cenę ręcznie.
          </p>
        </Card>
      )}

      <div className="actions">
        <button className="ghost" onClick={props.onBack}>
          ← Produkt
        </button>
        <button className="primary" disabled={validPurchases === 0 || validSales === 0} onClick={props.onNext}>
          Kalkulacja →
        </button>
      </div>
      {(validPurchases === 0 || validSales === 0) && (
        <p className="hint right">Wpisz co najmniej jedną cenę zakupu i jedną cenę sprzedaży.</p>
      )}
    </div>
  );
}

function withManual<T extends { confidence: string; enteredAt: string; urlCheckNote?: string; fromCache?: boolean }>(o: T, patch: Partial<T>, priceKeys: (keyof T)[]): T {
  const touchesPrice = priceKeys.some((k) => k in patch && patch[k] !== o[k]);
  if (!touchesPrice) return { ...o, ...patch };
  const linkEdited = 'link' in patch && (patch as { link?: string }).link !== (o as unknown as { link: string }).link;
  return {
    ...o,
    ...patch,
    confidence: 'reczna',
    enteredAt: new Date().toISOString(),
    urlCheckNote: undefined,
    fromCache: false,
    ...(linkEdited ? { searchLinkShop: undefined, aiLink: undefined } : {}),
  };
}

/**
 * Główny link: adres oferty (tylko gdy potwierdzony przez URL Context) albo wyszukiwanie w sklepie.
 * Adres podany przez AI – obok, jako drugi, mniejszy link z ostrzeżeniem.
 */
function OfferLink({ o }: { o: { link: string; searchLinkShop?: string; aiLink?: string } }) {
  if (!o.link) return null;
  if (o.searchLinkShop) {
    return (
      <span className="search-link">
        <a href={o.link} target="_blank" rel="noreferrer noopener">
          Szukaj w {o.searchLinkShop} ↗
        </a>{' '}
        <span className="warn-text">sprawdź cenę ręcznie</span>
        {o.aiLink && <AiLink url={o.aiLink} />}
      </span>
    );
  }
  return (
    <a href={o.link} target="_blank" rel="noreferrer noopener">
      otwórz link ↗
    </a>
  );
}

function OfferNotes({ o }: { o: { verifyNote?: string; urlCheckNote?: string; link: string; confidence: string; searchLinkShop?: string } }) {
  const pending = o.confidence === 'niezweryfikowana';
  if (!o.verifyNote && !o.urlCheckNote && !pending && !o.searchLinkShop) return null;
  const failed = !!o.urlCheckNote && o.confidence !== 'strona';
  return (
    <div className="offer-notes">
      {o.verifyNote && (o.confidence !== 'reczna' || o.verifyNote === 'cena potwierdzona ręcznie') && <p className="hint">Weryfikacja: {o.verifyNote}</p>}
      {o.searchLinkShop && o.confidence !== 'reczna' && (
        <p className="hint">Adres oferty nie został potwierdzony przez otwarcie strony – główny link prowadzi do wyszukiwania w {o.searchLinkShop}.</p>
      )}
      {pending && (
        <p className="hint warn-text">Ta oferta nie trafia do tabeli wyników, dopóki nie wpiszesz ceny lub nie klikniesz „Potwierdzam cenę”.</p>
      )}
      {o.urlCheckNote && (
        <p className={'hint' + (failed ? ' warn-text' : '')}>
          {failed ? '⚠️ ' : '✓ '}
          {o.urlCheckNote}
          {failed && o.link && !o.searchLinkShop && (
            <>
              {' '}
              <a className="button-link" href={o.link} target="_blank" rel="noreferrer noopener">
                Otwórz link ↗
              </a>{' '}
              i wpisz cenę w polu powyżej.
            </>
          )}
        </p>
      )}
    </div>
  );
}
