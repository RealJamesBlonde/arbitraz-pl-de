import { describe, expect, it } from 'vitest';
import {
  breakEvenPrice,
  calculate,
  discountAmount,
  dutyWarning,
  minMarginPrice,
  round2,
  suggestPrice,
  type CalcInput,
} from './calculator';

/** Wspólne dane z tabeli w SPEC.md (sekcja 4). */
const common: CalcInput = {
  salePriceEur: 65,
  customerShippingEur: 0,
  commissionPct: 11,
  commissionFixedEur: 0.35,
  exchangeRate: 4.25,
  spreadPct: 2,
  unitPrice: 0,
  quantity: 1,
  deliveryToMe: 0,
  discountType: 'amount',
  discountValue: 0,
  hasVatInvoice: false,
  purchaseVatRatePct: 23,
  nonEu: null,
  vatStatus: 'exempt',
  marginScheme: false,
  marginEligiblePurchase: false,
  shippingToCustomer: 25,
  returnRatePct: 5,
  returnCost: 30,
  unsellablePct: 20,
  valueLossPct: 30,
  fixedCostsMonthly: 0,
  unitsPerMonth: 0,
  incomeTaxForm: 'skala',
  incomeTaxRatePct: 12,
};

const caseA: CalcInput = { ...common, vatStatus: 'exempt', incomeTaxForm: 'skala', incomeTaxRatePct: 12, unitPrice: 200, quantity: 1 };

const caseB: CalcInput = {
  ...common,
  vatStatus: 'oss',
  hasVatInvoice: true,
  purchaseVatRatePct: 23,
  incomeTaxForm: 'liniowy',
  incomeTaxRatePct: 19,
  unitPrice: 180,
  quantity: 5,
  deliveryToMe: 20,
  discountType: 'amount',
  discountValue: 50,
  fixedCostsMonthly: 400,
  unitsPerMonth: 40,
};

const caseC: CalcInput = {
  ...common,
  vatStatus: 'pl',
  marginScheme: true,
  marginEligiblePurchase: true, // towar używany od osoby prywatnej, bez faktury
  incomeTaxForm: 'ryczalt',
  incomeTaxRatePct: 3,
  unitPrice: 150,
  quantity: 1,
  returnRatePct: 10,
};

interface Expected {
  commissionEur: number;
  payout: number;
  purchaseGross: number;
  vatOut: number;
  vatIn: number;
  returns: number;
  fixedPerUnit: number;
  profitBeforeTax: number;
  profitBeforeTaxEur: number;
  incomeTax: number;
  profitAfterTax: number;
  marginPct: number;
  roiPct: number;
  breakEven: number;
}

const table: [string, CalcInput, Expected][] = [
  [
    'A – zwolniony z VAT, skala 12%',
    caseA,
    {
      commissionEur: 7.5, payout: 239.49, purchaseGross: 200, vatOut: 0, vatIn: 0, returns: 2.1, fixedPerUnit: 0,
      profitBeforeTax: 12.39, profitBeforeTaxEur: 2.91, incomeTax: 1.49, profitAfterTax: 10.9,
      marginPct: 4.48, roiPct: 6.19, breakEven: 61.66,
    },
  ],
  [
    'B – OSS 19%, faktura 23%, liniowy 19%',
    caseB,
    {
      commissionEur: 7.5, payout: 239.49, purchaseGross: 174, vatOut: 44.11, vatIn: 32.54, returns: 1.92, fixedPerUnit: 10,
      profitBeforeTax: 16.99, profitBeforeTaxEur: 4.0, incomeTax: 3.23, profitAfterTax: 13.76,
      marginPct: 7.32, roiPct: 12.01, breakEven: 59.39,
    },
  ],
  [
    'C – procedura marży, ryczałt 3%',
    caseC,
    {
      commissionEur: 7.5, payout: 239.49, purchaseGross: 150, vatOut: 23.61, vatIn: 0, returns: 3.9, fixedPerUnit: 0,
      profitBeforeTax: 36.98, profitBeforeTaxEur: 8.7, incomeTax: 7.58, profitAfterTax: 29.4,
      marginPct: 14.64, roiPct: 24.65, breakEven: 52.3,
    },
  ],
];

describe('przypadki A, B, C ze specyfikacji (dokładność 0,01)', () => {
  for (const [name, input, exp] of table) {
    describe(name, () => {
      const r = calculate(input);
      const checks: [keyof Expected, number][] = [
        ['commissionEur', r.commissionEur],
        ['payout', r.payout],
        ['purchaseGross', r.purchaseGross],
        ['vatOut', r.vatOut],
        ['vatIn', r.vatIn],
        ['returns', r.returns],
        ['fixedPerUnit', r.fixedPerUnit],
        ['profitBeforeTax', r.profitBeforeTax],
        ['profitBeforeTaxEur', r.profitBeforeTaxEur],
        ['incomeTax', r.incomeTax],
        ['profitAfterTax', r.profitAfterTax],
        ['marginPct', r.marginPct],
        ['roiPct', r.roiPct],
      ];
      for (const [key, actual] of checks) {
        it(`${key} = ${exp[key].toFixed(2)}`, () => {
          expect(round2(actual)).toBe(exp[key]);
        });
      }
      it(`próg rentowności = ${exp.breakEven.toFixed(2)} €`, () => {
        const be = breakEvenPrice(input);
        expect(be).not.toBeNull();
        expect(round2(be!)).toBe(exp.breakEven);
      });
    });
  }

  it('procedura marży przy profilu OSS liczy VAT polskim 23%', () => {
    const r = calculate({ ...caseC, vatStatus: 'oss' });
    expect(round2(r.vatOut)).toBe(23.61);
  });
});

describe('statusy VAT', () => {
  it('zwolniony: VAT należny 0, brak odliczenia nawet z fakturą', () => {
    const r = calculate({ ...caseA, hasVatInvoice: true });
    expect(r.vatOut).toBe(0);
    expect(r.vatIn).toBe(0);
  });

  it('czynny VAT PL: VAT należny 23/123 przychodu, odliczenie z faktury', () => {
    const r = calculate({ ...caseA, vatStatus: 'pl', hasVatInvoice: true });
    expect(r.vatOut).toBeCloseTo((65 * 4.25 * 23) / 123, 10);
    expect(r.vatIn).toBeCloseTo((200 * 23) / 123, 10);
    expect(r.purchaseNet).toBeCloseTo(200 - (200 * 23) / 123, 10);
  });

  it('czynny VAT PL bez faktury (np. OLX): VAT naliczony 0', () => {
    const r = calculate({ ...caseA, vatStatus: 'pl', hasVatInvoice: false });
    expect(r.vatIn).toBe(0);
  });

  it('stawka VAT z faktury zakupu jest brana pod uwagę (8%)', () => {
    const r = calculate({ ...caseA, vatStatus: 'oss', hasVatInvoice: true, purchaseVatRatePct: 8 });
    expect(r.vatIn).toBeCloseTo((200 * 8) / 108, 10);
  });

  it('OSS: VAT należny 19/119 przychodu', () => {
    const r = calculate({ ...caseA, vatStatus: 'oss' });
    expect(r.vatOut).toBeCloseTo((65 * 4.25 * 19) / 119, 10);
  });

  it('procedura marży ignorowana przy statusie zwolnionym', () => {
    const r = calculate({ ...caseA, marginScheme: true, marginEligiblePurchase: true });
    expect(r.vatOut).toBe(0);
    expect(r.marginSchemeApplied).toBe(false);
  });

  it('procedura marży włączona w profilu, ale oferta niekwalifikująca się (nowy z fakturą) → zwykły VAT', () => {
    const r = calculate({ ...caseC, marginEligiblePurchase: false, hasVatInvoice: true });
    expect(r.marginSchemeApplied).toBe(false);
    expect(r.vatOut).toBeCloseTo((65 * 4.25 * 23) / 123, 10);
    expect(r.vatIn).toBeCloseTo((150 * 23) / 123, 10);
  });

  it('procedura marży: VAT naliczony 0 nawet z fakturą', () => {
    const r = calculate({ ...caseC, hasVatInvoice: true });
    expect(r.vatIn).toBe(0);
  });

  it('procedura marży: ujemna marża → VAT należny 0', () => {
    const r = calculate({ ...caseC, unitPrice: 400 });
    expect(r.vatOut).toBe(0);
  });
});

describe('podatek dochodowy', () => {
  it('skala/liniowy: od zysku, przy stracie 0', () => {
    const r = calculate({ ...caseA, unitPrice: 400 });
    expect(r.profitBeforeTax).toBeLessThan(0);
    expect(r.incomeTax).toBe(0);
    expect(r.profitAfterTax).toBe(r.profitBeforeTax);
  });

  it('ryczałt: od przychodu netto, także przy stracie', () => {
    const r = calculate({ ...caseA, unitPrice: 400, incomeTaxForm: 'ryczalt', incomeTaxRatePct: 3 });
    expect(r.profitBeforeTax).toBeLessThan(0);
    expect(r.incomeTax).toBeCloseTo(65 * 4.25 * 0.03, 10);
  });
});

describe('zwroty', () => {
  it('wzór: zwrot% × (koszt zwrotu + niesprzedawalne% × utrata% × C_net)', () => {
    const r = calculate({ ...caseA, returnRatePct: 10, returnCost: 40, unsellablePct: 50, valueLossPct: 40 });
    expect(r.returns).toBeCloseTo(0.1 * (40 + 0.5 * 0.4 * 200), 10);
  });

  it('zerowy odsetek zwrotów → koszt 0', () => {
    expect(calculate({ ...caseA, returnRatePct: 0 }).returns).toBe(0);
  });

  it('zwroty liczone od kosztu netto (po odliczeniu VAT)', () => {
    const r = calculate(caseB);
    expect(r.returns).toBeCloseTo(0.05 * (30 + 0.2 * 0.3 * (174 - (174 * 23) / 123)), 10);
  });
});

describe('zakup spoza UE', () => {
  const base: CalcInput = { ...caseA, unitPrice: 100, quantity: 2 };

  it('z IOSS: cło 3 € × K × pozycje ÷ ilość, bez VAT importowego', () => {
    const r = calculate({ ...base, nonEu: { tariffPositions: 2, iossVatIncluded: true, dutyIncluded: false, importDocOnMe: false } });
    expect(r.duty).toBeCloseTo((3 * 4.25 * 2) / 2, 10);
    expect(r.importVat).toBe(0);
    expect(r.importVatIsCost).toBe(false);
  });

  it('z IOSS u czynnego podatnika: VAT nie jest odliczany (vat_in = 0)', () => {
    const r = calculate({
      ...base,
      vatStatus: 'pl',
      hasVatInvoice: true,
      nonEu: { tariffPositions: 1, iossVatIncluded: true, dutyIncluded: false, importDocOnMe: true },
    });
    expect(r.vatIn).toBe(0);
    expect(r.purchaseNet).toBe(100);
  });

  it('bez IOSS: VAT importowy 23% od (C + cło) jest kosztem', () => {
    const r = calculate({ ...base, nonEu: { tariffPositions: 1, iossVatIncluded: false, dutyIncluded: false, importDocOnMe: false } });
    const duty = (3 * 4.25 * 1) / 2;
    expect(r.duty).toBeCloseTo(duty, 10);
    expect(r.importVat).toBeCloseTo((100 + duty) * 0.23, 10);
    expect(r.importVatIsCost).toBe(true);
    const noImport = calculate(base);
    expect(noImport.profitBeforeTax - r.profitBeforeTax).toBeCloseTo(duty + (100 + duty) * 0.23, 10);
    expect(r.roiPct).toBeCloseTo((r.profitBeforeTax / (100 + duty + (100 + duty) * 0.23)) * 100, 10);
  });

  it('bez IOSS, czynny VAT z dokumentem importowym: VAT importowy odliczany (koszt 0)', () => {
    const r = calculate({
      ...base,
      vatStatus: 'pl',
      nonEu: { tariffPositions: 1, iossVatIncluded: false, dutyIncluded: false, importDocOnMe: true },
    });
    expect(r.importVatIsCost).toBe(false);
    expect(r.notes.some((n) => n.includes('odliczany'))).toBe(true);
  });

  it('bez IOSS, zwolniony z VAT z dokumentem importowym: VAT importowy nadal kosztem', () => {
    const r = calculate({ ...base, nonEu: { tariffPositions: 1, iossVatIncluded: false, dutyIncluded: false, importDocOnMe: true } });
    expect(r.importVatIsCost).toBe(true);
  });

  it('cło wliczone w cenę → 0', () => {
    const r = calculate({ ...base, nonEu: { tariffPositions: 3, iossVatIncluded: true, dutyIncluded: true, importDocOnMe: false } });
    expect(r.duty).toBe(0);
  });

  it('ostrzeżenie o stawce celnej poza okresem 1.07.2026–1.07.2028', () => {
    expect(dutyWarning(new Date('2026-11-27'))).toBeNull();
    expect(dutyWarning(new Date('2028-07-01'))).not.toBeNull();
    expect(dutyWarning(new Date('2026-06-30'))).not.toBeNull();
  });
});

describe('rabat i ceny', () => {
  it('rabat procentowy liczony od ceny × ilość', () => {
    expect(discountAmount(180, 5, 'percent', 10)).toBe(90);
    expect(discountAmount(180, 5, 'amount', 50)).toBe(50);
    expect(discountAmount(180, 5, 'amount', 0)).toBe(0);
  });

  it('wariant bez rabatu ma niższy zysk niż z rabatem', () => {
    const withD = calculate(caseB);
    const withoutD = calculate({ ...caseB, discountValue: 0 });
    expect(withoutD.purchaseGross).toBe(184);
    expect(withoutD.profitBeforeTax).toBeLessThan(withD.profitBeforeTax);
  });

  it('cena dla minimalnej marży daje dokładnie tę marżę', () => {
    const p = minMarginPrice(caseA, 15)!;
    expect(calculate({ ...caseA, salePriceEur: p }).marginPct).toBeCloseTo(15, 6);
  });

  it('proponowana cena: −1% od konkurencji, gdy marża na to pozwala', () => {
    const s = suggestPrice(caseC, 80, 1, 15);
    expect(s.proposedTotalEur).toBeCloseTo(79.2, 10);
    expect(s.cannotCompete).toBe(false);
  });

  it('proponowana cena: nie niżej niż minimalna marża („nie da się konkurować”)', () => {
    const s = suggestPrice(caseA, 65, 1, 15);
    expect(s.cannotCompete).toBe(true);
    expect(s.proposedTotalEur!).toBeGreaterThan(65);
    expect(s.proposedTotalEur).toBe(s.minMarginTotalEur);
  });

  it('round2 zaokrągla połówki groszy w górę mimo błędów float', () => {
    expect(round2(239.4875)).toBe(239.49);
    expect(round2(12.3875)).toBe(12.39);
    expect(round2(1.005)).toBe(1.01);
  });
});
