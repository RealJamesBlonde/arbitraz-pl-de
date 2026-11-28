const pln = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function fmt(x: number | null | undefined, unit = ''): string {
  if (x === null || x === undefined || !Number.isFinite(x)) return '—';
  return pln.format(x) + (unit ? ` ${unit}` : '');
}

export const zl = (x: number | null | undefined) => fmt(x, 'zł');
export const eur = (x: number | null | undefined) => fmt(x, '€');
export const pct = (x: number | null | undefined) => fmt(x, '%');
