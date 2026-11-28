import { useState } from 'react';
import { classifyError, type AiErrorKind } from './ai/client';
import { fetchExchangeRate, identifyProduct } from './ai/pipeline';
import { buildTasks, cacheKeysFor, estimateCalls, replaceAiOffers, runOfferSearch, type TaskMeta } from './ai/searchFlow';
import { cachedSince, clearCache } from './ai/store';
import { AiErrorBox, Busy, Dialog, SearchSuggestions } from './components/AiBits';
import { ConfirmStep } from './components/ConfirmStep';
import { OffersStep } from './components/OffersStep';
import { ProductStep } from './components/ProductStep';
import { ProfileView } from './components/ProfileView';
import { ResultsStep } from './components/ResultsStep';
import { defaultAi, defaultProduct, defaultProfile, defaultSettings, emptyPurchase, emptySale } from './domain/defaults';
import { marketAvailability } from './domain/rules';
import type { AiSettings, CalcSettings, ProductForm, ProductIdentity, PurchaseOffer, SaleOffer, SellerProfile } from './domain/types';
import { useAi } from './hooks/useAi';
import { loadJson, saveJson, usePersistentState } from './storage';

type Step = 'produkt' | 'potwierdzenie' | 'oferty' | 'kalkulacja' | 'oferta';

const STEPS: { id: Step; label: string; later?: string }[] = [
  { id: 'produkt', label: 'Produkt' },
  { id: 'potwierdzenie', label: 'Potwierdzenie' },
  { id: 'oferty', label: 'Oferty' },
  { id: 'kalkulacja', label: 'Kalkulacja' },
  { id: 'oferta', label: 'Oferta DE', later: 'Etap 3' },
];

interface AiErr {
  where: 'identify' | 'search' | 'rate';
  kind: AiErrorKind;
  message: string;
}

const hasPurchaseValue = (o: PurchaseOffer) => (o.unitPrice ?? 0) > 0;
const hasSaleValue = (o: SaleOffer) => (o.competitorPriceEur ?? 0) > 0 || (o.myPriceEur ?? 0) > 0;

export default function App() {
  const [profile, setProfile] = usePersistentState<SellerProfile>('profile', defaultProfile);
  const [settings, setSettings] = usePersistentState<CalcSettings>('settings', defaultSettings);
  const [aiSettings, setAiSettings] = usePersistentState<AiSettings>('ai', defaultAi);
  const [product, setProduct] = usePersistentState<ProductForm>('product', defaultProduct);
  const [purchases, setPurchases] = usePersistentState<PurchaseOffer[]>('purchases', []);
  const [sales, setSales] = usePersistentState<SaleOffer[]>('sales', []);
  const [identity, setIdentity] = usePersistentState<ProductIdentity | null>('identity', null);
  const [searchMeta, setSearchMeta] = usePersistentState<TaskMeta[]>('searchMeta', []);
  const [step, setStep] = usePersistentState<Step>('step', 'produkt');
  const [showProfile, setShowProfile] = useState(() => !loadJson('profileDone', false));
  const [aiError, setAiError] = useState<AiErr | null>(null);
  const [rateSuggestions, setRateSuggestions] = useState<string | undefined>();
  const ai = useAi(aiSettings);

  // Rynki niedostępne wg profilu nie mogą być zaznaczone.
  const effectiveProduct: ProductForm = {
    ...product,
    markets: product.markets.filter((m) => marketAvailability(m, profile).available),
  };
  const tasks = buildTasks(effectiveProduct.sources, effectiveProduct.markets);
  const estimate = estimateCalls(tasks, aiSettings.urlCheck);

  const reachable: Record<Step, boolean> = {
    produkt: true,
    potwierdzenie: identity !== null,
    oferty: purchases.length > 0 || sales.length > 0 || searchMeta.length > 0,
    kalkulacja: purchases.length > 0 && sales.length > 0,
    oferta: false,
  };

  /** Tryb ręczny: pomija kroki AI i tworzy puste wiersze dla wybranych źródeł i rynków. */
  const goManual = () => {
    const nextPurchases = [...purchases];
    for (const src of product.sources) {
      if (!nextPurchases.some((p) => p.source === src)) nextPurchases.push(emptyPurchase(src));
    }
    const nextSales = [...sales];
    for (const m of product.markets) {
      if (!marketAvailability(m, profile).available) continue;
      if (!nextSales.some((s) => s.market === m)) nextSales.push(emptySale(m));
    }
    setPurchases(nextPurchases);
    setSales(nextSales);
    setAiError(null);
    setStep('oferty');
  };

  const newProduct = () => {
    if (!confirm('Wyczyścić produkt i wpisane oferty? Profil i ustawienia kalkulatora zostaną.')) return;
    setProduct(defaultProduct);
    setPurchases([]);
    setSales([]);
    setIdentity(null);
    setSearchMeta([]);
    setAiError(null);
    setStep('produkt');
  };

  const fail = (where: AiErr['where'], e: unknown) => {
    const err = classifyError(e);
    setAiError({ where, kind: err.kind, message: err.message });
  };

  // ---------- Krok 2: identyfikacja ----------
  const identify = async () => {
    setAiError(null);
    try {
      const id = await ai.run('Identyfikuję produkt…', (g) =>
        identifyProduct(g, { name: product.name, ean: product.ean, link: product.link, condition: product.condition }),
      );
      setIdentity(id);
      setStep('potwierdzenie');
    } catch (e) {
      fail('identify', e);
    }
  };

  // ---------- Krok 3: wyszukiwanie ofert ----------
  const search = async (onlyTaskIds?: string[]) => {
    if (!identity) return;
    setAiError(null);
    const confirmed = { ...identity, confirmed: true };
    setIdentity(confirmed);
    // Potwierdzone dane trafiają do formularza produktu (flagi ElektroG/BattG, EAN).
    setProduct((p) => ({
      ...p,
      ean: p.ean || confirmed.ean,
      hasElectronics: confirmed.hasElectronics ?? p.hasElectronics,
      hasBatteries: confirmed.hasBatteries ?? p.hasBatteries,
    }));

    const runTasks = onlyTaskIds ? tasks.filter((t) => onlyTaskIds.includes(t.id)) : tasks;
    const productForCache = { ean: confirmed.ean || product.ean, name: confirmed.namePl || product.name, condition: product.condition };
    let useCache = false;
    if (aiSettings.cacheEnabled && !onlyTaskIds) {
      const since = cachedSince(ai.kv, cacheKeysFor(productForCache, runTasks), aiSettings.cacheHours);
      if (since) {
        const choice = await ai.ask<'cache' | 'fresh' | 'cancel'>(
          `Masz zapisane wyniki wyszukiwania z ${new Date(since).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' })}. Użyć ich czy wyszukać od nowa?`,
          [
            { label: 'Użyj zapisanych', value: 'cache', primary: true },
            { label: 'Wyszukaj od nowa', value: 'fresh' },
            { label: 'Anuluj', value: 'cancel' },
          ],
        );
        if (choice === 'cancel') return;
        useCache = choice === 'cache';
      }
    }

    try {
      const outcome = await ai.run('Szukam ofert…', (g) =>
        runOfferSearch({
          gen: g,
          kv: ai.kv,
          identity: confirmed,
          product: { ...product, ean: productForCache.ean, name: productForCache.name },
          tasks: runTasks,
          ai: aiSettings,
          eurPln: settings.exchangeRate,
          useCache,
        }),
      );
      const buyTargets = new Set(runTasks.filter((t) => t.kind === 'buy').map((t) => t.target));
      const sellTargets = new Set(runTasks.filter((t) => t.kind === 'sell').map((t) => t.target));
      setPurchases((cur) => replaceAiOffers(cur, outcome.purchases, (o) => o.source, buyTargets, hasPurchaseValue));
      setSales((cur) => replaceAiOffers(cur, outcome.sales, (o) => o.market, sellTargets, hasSaleValue));
      setSearchMeta((cur) => (onlyTaskIds ? [...cur.filter((m) => !onlyTaskIds.includes(m.taskId)), ...outcome.meta] : outcome.meta));
      if (outcome.fatal) setAiError({ where: 'search', ...outcome.fatal });
      setStep('oferty');
    } catch (e) {
      fail('search', e);
    }
  };

  // ---------- Kurs EUR/PLN ----------
  const fetchRate = async () => {
    setAiError(null);
    try {
      const r = await ai.run('Pobieram aktualny kurs EUR/PLN…', (g) => fetchExchangeRate(g));
      setSettings((s) => ({ ...s, exchangeRate: r.rate, exchangeRateDate: r.date, exchangeRateSource: r.source || 'wyszukiwarka', exchangeRateUrl: r.url }));
      setRateSuggestions(r.searchEntryPoint);
    } catch (e) {
      fail('rate', e);
    }
  };

  const errorBox = (where: AiErr['where'], onRetry: () => void, onManual?: () => void) =>
    aiError?.where === where ? (
      <AiErrorBox
        kind={aiError.kind}
        message={aiError.message}
        onRetry={onRetry}
        onManual={onManual}
        onProfile={() => setShowProfile(true)}
      />
    ) : null;

  const busy = ai.busy !== null;
  const m = ai.month;

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="logo">PL → DE</span>
          <span className="title">Arbitraż</span>
        </div>
        <div className="usage" title="Wywołania Gemini API. W nawiasie: z Google Search (płatne dodatkowo).">
          AI: sesja {ai.session.calls} ({ai.session.searchCalls} z wyszuk.) · {m.month}: {m.calls} ({m.searchCalls} z wyszuk.)
          {aiSettings.monthlyLimit ? ` / limit ${aiSettings.monthlyLimit}` : ''}
        </div>
        <nav className="top-actions">
          <button className="small ghost" onClick={newProduct} disabled={busy}>
            Nowy produkt
          </button>
          <button className={'small' + (showProfile ? ' primary' : ' ghost')} onClick={() => setShowProfile(!showProfile)}>
            Profil sprzedawcy
          </button>
        </nav>
      </header>

      <div className="banner">Ceny pochodzą z wyszukiwarki i mogą być nieaktualne – sprawdź linki przed zakupem.</div>
      <Busy label={ai.busy} />
      <Dialog state={ai.dialog} />

      <main>
        {showProfile ? (
          <>
            <h1>Profil sprzedawcy</h1>
            <ProfileView
              profile={profile}
              onChange={setProfile}
              ai={aiSettings}
              onAi={setAiSettings}
              onClearCache={() => clearCache(ai.kv)}
              onDone={() => {
                saveJson('profileDone', true);
                setShowProfile(false);
              }}
            />
          </>
        ) : (
          <>
            <ol className="stepper">
              {STEPS.map((s, i) => (
                <li key={s.id} className={(s.id === step ? 'active ' : '') + (s.later ? 'later' : '')}>
                  <button disabled={!reachable[s.id] || !!s.later || busy} onClick={() => setStep(s.id)} title={s.later}>
                    <span className="n">{i + 1}</span>
                    <span className="l">{s.label}</span>
                    {s.later && <span className="later-tag">{s.later}</span>}
                  </button>
                </li>
              ))}
            </ol>

            {step === 'produkt' && (
              <ProductStep
                product={effectiveProduct}
                profile={profile}
                onChange={setProduct}
                onManual={goManual}
                onSearchAi={identify}
                hasApiKey={aiSettings.apiKey.trim() !== ''}
                busy={busy}
                aiError={errorBox('identify', identify, goManual)}
              />
            )}
            {step === 'potwierdzenie' && identity && (
              <>
                {errorBox('search', () => search(), goManual)}
                <ConfirmStep
                  identity={identity}
                  onChange={setIdentity}
                  onConfirm={() => search()}
                  onBack={() => setStep('produkt')}
                  onManual={goManual}
                  estimate={estimate}
                  busy={busy}
                />
              </>
            )}
            {step === 'oferty' && (
              <>
                {errorBox('search', () => search(), undefined)}
                <OffersStep
                  product={effectiveProduct}
                  marginSchemeOn={profile.marginScheme && profile.vatStatus !== 'exempt'}
                  purchases={purchases}
                  sales={sales}
                  onPurchases={setPurchases}
                  onSales={setSales}
                  onBack={() => setStep(identity ? 'potwierdzenie' : 'produkt')}
                  onNext={() => setStep('kalkulacja')}
                  meta={searchMeta}
                  onRetryTask={identity ? (id) => search([id]) : undefined}
                  onProfile={() => setShowProfile(true)}
                  busy={busy}
                />
              </>
            )}
            {step === 'kalkulacja' && (
              <ResultsStep
                product={effectiveProduct}
                profile={profile}
                settings={settings}
                purchases={purchases}
                sales={sales}
                onSettings={setSettings}
                onBack={() => setStep('oferty')}
                onFetchRate={fetchRate}
                rateBusy={busy}
                rateExtra={
                  <>
                    {errorBox('rate', fetchRate)}
                    <SearchSuggestions html={rateSuggestions} />
                  </>
                }
              />
            )}
            {step === 'oferta' && (
              <p>
                Ten krok pojawi się w kolejnym etapie.{' '}
                <button className="small" onClick={() => setStep('produkt')}>
                  Wróć
                </button>
              </p>
            )}
          </>
        )}
      </main>
      <footer className="foot">
        Kalkulacja orientacyjna. Zasady VAT, podatków i rejestracji skonsultuj z księgowym. Dane zapisywane tylko w tej przeglądarce.
      </footer>
    </div>
  );
}
