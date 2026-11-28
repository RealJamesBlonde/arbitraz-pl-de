import { useState } from 'react';
import { OffersStep } from './components/OffersStep';
import { ProductStep } from './components/ProductStep';
import { ProfileView } from './components/ProfileView';
import { ResultsStep } from './components/ResultsStep';
import { defaultProduct, defaultProfile, defaultSettings, emptyPurchase, emptySale } from './domain/defaults';
import { marketAvailability } from './domain/rules';
import type { CalcSettings, ProductForm, PurchaseOffer, SaleOffer, SellerProfile } from './domain/types';
import { loadJson, saveJson, usePersistentState } from './storage';

type Step = 'produkt' | 'potwierdzenie' | 'oferty' | 'kalkulacja' | 'oferta';

const STEPS: { id: Step; label: string; later?: string }[] = [
  { id: 'produkt', label: 'Produkt' },
  { id: 'potwierdzenie', label: 'Potwierdzenie', later: 'Etap 2 (AI)' },
  { id: 'oferty', label: 'Oferty' },
  { id: 'kalkulacja', label: 'Kalkulacja' },
  { id: 'oferta', label: 'Oferta DE', later: 'Etap 3' },
];

export default function App() {
  const [profile, setProfile] = usePersistentState<SellerProfile>('profile', defaultProfile);
  const [settings, setSettings] = usePersistentState<CalcSettings>('settings', defaultSettings);
  const [product, setProduct] = usePersistentState<ProductForm>('product', defaultProduct);
  const [purchases, setPurchases] = usePersistentState<PurchaseOffer[]>('purchases', []);
  const [sales, setSales] = usePersistentState<SaleOffer[]>('sales', []);
  const [step, setStep] = usePersistentState<Step>('step', 'produkt');
  const [showProfile, setShowProfile] = useState(() => !loadJson('profileDone', false));

  const reachable: Record<Step, boolean> = {
    produkt: true,
    potwierdzenie: false,
    oferty: purchases.length > 0 || sales.length > 0,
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
    setStep('oferty');
  };

  const newProduct = () => {
    if (!confirm('Wyczyścić produkt i wpisane oferty? Profil i ustawienia kalkulatora zostaną.')) return;
    setProduct(defaultProduct);
    setPurchases([]);
    setSales([]);
    setStep('produkt');
  };

  // Rynki niedostępne wg profilu nie mogą być zaznaczone.
  const effectiveProduct: ProductForm = {
    ...product,
    markets: product.markets.filter((m) => marketAvailability(m, profile).available),
  };

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="logo">PL → DE</span>
          <span className="title">Arbitraż</span>
        </div>
        <nav className="top-actions">
          <button className="small ghost" onClick={newProduct}>
            Nowy produkt
          </button>
          <button className={'small' + (showProfile ? ' primary' : ' ghost')} onClick={() => setShowProfile(!showProfile)}>
            Profil sprzedawcy
          </button>
        </nav>
      </header>

      <div className="banner">Ceny pochodzą z wyszukiwarki i mogą być nieaktualne – sprawdź linki przed zakupem.</div>

      <main>
        {showProfile ? (
          <>
            <h1>Profil sprzedawcy</h1>
            <ProfileView
              profile={profile}
              onChange={setProfile}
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
                  <button disabled={!reachable[s.id] || !!s.later} onClick={() => setStep(s.id)} title={s.later}>
                    <span className="n">{i + 1}</span>
                    <span className="l">{s.label}</span>
                    {s.later && <span className="later-tag">{s.later}</span>}
                  </button>
                </li>
              ))}
            </ol>

            {step === 'produkt' && <ProductStep product={effectiveProduct} profile={profile} onChange={setProduct} onManual={goManual} />}
            {step === 'oferty' && (
              <OffersStep
                product={effectiveProduct}
                marginSchemeOn={profile.marginScheme && profile.vatStatus !== 'exempt'}
                purchases={purchases}
                sales={sales}
                onPurchases={setPurchases}
                onSales={setSales}
                onBack={() => setStep('produkt')}
                onNext={() => setStep('kalkulacja')}
              />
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
              />
            )}
            {(step === 'potwierdzenie' || step === 'oferta') && (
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
