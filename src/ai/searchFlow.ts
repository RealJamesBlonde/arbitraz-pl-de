/**
 * Cały przebieg kroku 3: wyszukiwanie po źródłach i rynkach (z cache), potem URL Context dla najlepszych kandydatów.
 * Bez React – testowane w searchFlow.test.ts.
 */
import { MARKETS, SOURCES, type AiSettings, type Condition, type Market, type ProductIdentity, type PurchaseOffer, type SaleOffer, type SourceLink } from '../domain/types';
import { AiError, ERROR_TEXT, classifyError, type AiErrorKind, type Generate } from './client';
import { applyUrlCheck, confirmByUrl, pickCandidates, searchPurchases, searchSales, type SearchResult } from './pipeline';
import { searchQuery, shopSearchLink } from './shopSearch';
import { cacheGet, cacheKey, cacheSet, productKey, type KV } from './store';

export interface SearchTask {
  id: string; // 'buy:allegro' | 'sell:ebay'
  kind: 'buy' | 'sell';
  target: string; // id źródła lub rynku
  label: string;
}

export interface TaskMeta {
  taskId: string;
  label: string;
  sources: SourceLink[];
  searchEntryPoint?: string;
  searchedAt?: string;
  fromCache: boolean;
  offersFound: number;
  error?: { kind: AiErrorKind; message: string };
}

export interface SearchOutcome {
  purchases: PurchaseOffer[];
  sales: SaleOffer[];
  meta: TaskMeta[];
  /** Błąd, który przerwał wyszukiwanie (brak/nieprawidłowy klucz, limit). */
  fatal?: { kind: AiErrorKind; message: string };
}

export function buildTasks(sources: string[], markets: Market[]): SearchTask[] {
  return [
    ...SOURCES.filter((s) => sources.includes(s.id)).map((s) => ({ id: `buy:${s.id}`, kind: 'buy' as const, target: s.id, label: s.label })),
    ...MARKETS.filter((m) => markets.includes(m.id)).map((m) => ({ id: `sell:${m.id}`, kind: 'sell' as const, target: m.id, label: m.label })),
  ];
}

/** Szacunek wywołań: wyszukiwania (z Google Search) + URL Context (najtańszy zakup + 1 na rynek) + ewentualne naprawy JSON. */
export function estimateCalls(tasks: SearchTask[], urlCheck: boolean): { total: number; search: number } {
  const search = tasks.length;
  const markets = tasks.filter((t) => t.kind === 'sell').length;
  const url = urlCheck ? (tasks.some((t) => t.kind === 'buy') ? 1 : 0) + markets : 0;
  return { total: search + url, search };
}

export function cacheKeysFor(product: { ean: string; name: string; condition: string }, tasks: SearchTask[]): string[] {
  const pk = productKey(product);
  return tasks.map((t) => cacheKey(pk, t.id));
}

const FATAL: AiErrorKind[] = ['noKey', 'invalidKey', 'modelNotFound', 'quota', 'cancelled'];

type AnyResult = SearchResult<PurchaseOffer> | SearchResult<SaleOffer>;

export async function runOfferSearch(args: {
  gen: Generate;
  kv: KV;
  identity: ProductIdentity;
  product: { ean: string; name: string; condition: Condition; quantity: number };
  tasks: SearchTask[];
  ai: AiSettings;
  eurPln: number;
  useCache: boolean;
  now?: Date;
}): Promise<SearchOutcome> {
  const { gen, kv, identity, product, tasks, ai, eurPln } = args;
  const now = args.now ?? new Date();
  const pk = productKey({ ean: identity.ean || product.ean, name: identity.namePl || product.name, condition: product.condition });
  const results = new Map<string, { task: SearchTask; result: AnyResult; fromCache: boolean }>();
  const meta: TaskMeta[] = [];
  let fatal: SearchOutcome['fatal'];

  for (const task of tasks) {
    const key = cacheKey(pk, task.id);
    const cached = ai.cacheEnabled && args.useCache ? cacheGet<AnyResult>(kv, key, ai.cacheHours, now) : null;
    if (cached) {
      results.set(task.id, { task, result: cached.data, fromCache: true });
      continue;
    }
    if (fatal) {
      meta.push({ taskId: task.id, label: task.label, sources: [], fromCache: false, offersFound: 0, error: fatal });
      continue;
    }
    try {
      const result =
        task.kind === 'buy'
          ? await searchPurchases(gen, identity, product.condition, task.target, product.quantity, eurPln, task.label, now)
          : await searchSales(gen, identity, product.condition, task.target as Market, task.label, now);
      results.set(task.id, { task, result, fromCache: false });
    } catch (e) {
      const err = classifyError(e);
      const info = { kind: err.kind, message: err.message };
      meta.push({ taskId: task.id, label: task.label, sources: [], fromCache: false, offersFound: 0, error: info });
      if (FATAL.includes(err.kind)) fatal = info;
    }
  }

  let purchases = [...results.values()].filter((r) => r.task.kind === 'buy').flatMap((r) => (r.result.offers as PurchaseOffer[]).map((o) => ({ ...o, fromCache: r.fromCache })));
  let sales = [...results.values()].filter((r) => r.task.kind === 'sell').flatMap((r) => (r.result.offers as SaleOffer[]).map((o) => ({ ...o, fromCache: r.fromCache })));

  // URL Context – tylko dla świeżych wyników (z cache już sprawdzone przy zapisie).
  if (ai.urlCheck && !fatal) {
    const fresh = (o: { fromCache?: boolean }) => !o.fromCache;
    const name = identity.nameDe || identity.namePl || product.name;
    for (const c of pickCandidates(purchases.filter(fresh), sales.filter(fresh))) {
      try {
        const r = await confirmByUrl(gen, c, name, ai.priceTolerancePct);
        if (c.kind === 'purchase') purchases = purchases.map((o) => (o.id === c.id ? applyUrlCheck(o, r) : o));
        else sales = sales.map((o) => (o.id === c.id ? applyUrlCheck(o, r) : o));
      } catch (e) {
        const err = e instanceof AiError ? e : classifyError(e);
        fatal = { kind: err.kind, message: err.message };
        break;
      }
    }
  }

  // Niepotwierdzone adresy ofert (model potrafi je zmyślać) → link do wyszukiwania w sklepie.
  const ean = identity.ean || product.ean;
  purchases = purchases.map((o) => (o.fromCache ? o : withSearchLinkIfUnconfirmed(o, o.source, searchQuery(ean, identity.namePl || product.name))));
  sales = sales.map((o) => (o.fromCache ? o : withSearchLinkIfUnconfirmed(o, o.market, searchQuery(ean, identity.nameDe || identity.namePl || product.name))));

  // Meta + zapis świeżych wyników do cache (już z wynikiem URL Context i linkami wyszukiwania).
  for (const { task, result, fromCache } of results.values()) {
    const offers = task.kind === 'buy' ? purchases.filter((o) => result.offers.some((x) => x.id === o.id)) : sales.filter((o) => result.offers.some((x) => x.id === o.id));
    if (!fromCache && ai.cacheEnabled) {
      cacheSet(kv, cacheKey(pk, task.id), { ...result, offers: offers.map((o) => ({ ...o, fromCache: undefined })) }, now);
    }
    meta.push({
      taskId: task.id,
      label: task.label,
      sources: result.sources,
      searchEntryPoint: result.searchEntryPoint,
      searchedAt: result.searchedAt,
      fromCache,
      offersFound: offers.length,
      error: offers.length === 0 ? { kind: 'noResults', message: ERROR_TEXT.noResults } : undefined,
    });
  }
  meta.sort((a, b) => tasks.findIndex((t) => t.id === a.taskId) - tasks.findIndex((t) => t.id === b.taskId));
  return { purchases, sales, meta, fatal };
}

/**
 * Podmienia wyniki AI dla przeszukanych źródeł/rynków (`targets`), zostawiając:
 * - wyniki AI dla pozostałych źródeł (np. przy ponowieniu jednego źródła),
 * - oferty wpisane ręcznie z ceną lub linkiem (puste wiersze znikają).
 */
export function replaceAiOffers<T extends { fromAi?: boolean; link: string }>(
  current: T[],
  fresh: T[],
  targetOf: (o: T) => string,
  targets: Set<string>,
  hasValue: (o: T) => boolean,
): T[] {
  const kept = current.filter((o) => (o.fromAi ? !targets.has(targetOf(o)) : hasValue(o) || o.link.trim() !== ''));
  return [...fresh, ...kept];
}

/**
 * Adres oferty uznajemy za potwierdzony TYLKO po udanym URL Context („odczytana ze strony”).
 * Grounding („ze snippetu”) potwierdza domenę i cenę, ale nie dokładny adres – model potrafi zmyślić ścieżkę oferty.
 */
export function isAddressConfirmed(o: { confidence: string }): boolean {
  return o.confidence === 'strona';
}

/**
 * Adres niepotwierdzony przez URL Context: głównym linkiem staje się wyszukiwanie w sklepie,
 * a adres podany przez model zostaje w `aiLink` (pokazywany obok jako „link od AI – może nie działać”).
 * Poziom pewności CENY się nie zmienia (np. „ze snippetu” zostaje).
 */
export function withSearchLinkIfUnconfirmed<T extends PurchaseOffer | SaleOffer>(o: T, sourceOrMarket: string, query: string): T {
  if (isAddressConfirmed(o) || o.confidence === 'reczna' || o.searchLinkShop) return o;
  const s = shopSearchLink({ link: o.link, sourceOrMarket, query });
  return { ...o, aiLink: o.link || undefined, link: s.url, searchLinkShop: s.shopName };
}
