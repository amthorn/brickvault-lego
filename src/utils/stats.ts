import { CostBasisMode, LegoSet, ValuationMode } from '../types';

export function getSetValue(set: LegoSet, mode: ValuationMode): number {
  const unit = mode === 'sealed' ? set.marketValueSealed : set.marketValueUsed;
  return (Number(unit) || 0) * Math.max(1, set.quantity || 1);
}

export function getSetCost(set: LegoSet, mode: CostBasisMode): number | null {
  const qty = Math.max(1, set.quantity || 1);
  if (mode === 'paid_only') {
    return set.actuallyPaid !== null && set.actuallyPaid !== undefined
      ? set.actuallyPaid * qty
      : null;
  }
  if (mode === 'retail') {
    return (set.retailPrice || 0) * qty;
  }
  // hybrid: use actuallyPaid when recorded, else retailPrice
  const unit =
    set.actuallyPaid !== null && set.actuallyPaid !== undefined
      ? set.actuallyPaid
      : set.retailPrice || 0;
  return unit * qty;
}

export function getSetRoi(
  set: LegoSet,
  valMode: ValuationMode,
  costMode: CostBasisMode
): { gain: number; roiPct: number | null } {
  const val = getSetValue(set, valMode);
  const cost = getSetCost(set, costMode);
  if (cost === null) return { gain: 0, roiPct: null };
  const gain = val - cost;
  if (cost <= 0) {
    // Gift / free GWP — pure upside
    return { gain, roiPct: val > 0 ? 100 : 0 };
  }
  return { gain, roiPct: (gain / cost) * 100 };
}

export function getPricePerPiece(set: LegoSet, valMode: ValuationMode): number | null {
  if (!set.partCount || set.partCount <= 0) return null;
  const val = valMode === 'sealed' ? set.marketValueSealed : set.marketValueUsed;
  return val / set.partCount;
}

export function getPaidPerPiece(set: LegoSet): number | null {
  if (!set.partCount || set.partCount <= 0) return null;
  const basis =
    set.actuallyPaid !== null && set.actuallyPaid !== undefined
      ? set.actuallyPaid
      : set.retailPrice;
  if (!basis || basis <= 0) return null;
  return basis / set.partCount;
}

export function formatMoney(amount: number, compact = false): string {
  if (compact && Math.abs(amount) >= 10000) {
    return `$${(amount / 1000).toFixed(1)}k`;
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: Math.abs(amount) >= 1000 ? 0 : 2,
  }).format(amount);
}

export function formatMoneyExact(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat('en-US').format(Math.round(n));
}

export function formatCents(dollars: number | null): string {
  if (dollars === null || !Number.isFinite(dollars)) return '—';
  return `${(dollars * 100).toFixed(1)}¢`;
}

export function computePortfolioSummary(
  sets: LegoSet[],
  valMode: ValuationMode,
  costMode: CostBasisMode
) {
  let totalSets = 0;
  let totalPieces = 0;
  let totalValue = 0;
  let totalValueUsed = 0;
  let totalValueSealed = 0;
  let totalRetail = 0;
  let totalLoggedPaid = 0;
  let loggedPaidCount = 0;
  let totalCostBasis = 0;
  let costBasisValueMatched = 0;
  let retiredCount = 0;
  let boxCount = 0;
  let giftCount = 0;

  for (const s of sets) {
    const qty = Math.max(1, s.quantity || 1);
    totalSets += qty;
    totalPieces += (s.partCount || 0) * qty;
    const vUsed = (s.marketValueUsed || 0) * qty;
    const vSealed = (s.marketValueSealed || 0) * qty;
    const v = valMode === 'sealed' ? vSealed : vUsed;
    totalValue += v;
    totalValueUsed += vUsed;
    totalValueSealed += vSealed;
    totalRetail += (s.retailPrice || 0) * qty;
    if (s.actuallyPaid !== null && s.actuallyPaid !== undefined) {
      totalLoggedPaid += s.actuallyPaid * qty;
      loggedPaidCount += 1;
      if (s.actuallyPaid === 0) giftCount += 1;
    }
    const c = getSetCost(s, costMode);
    if (c !== null) {
      totalCostBasis += c;
      costBasisValueMatched += v;
    }
    if (s.retired) retiredCount += 1;
    if (s.haveBox) boxCount += 1;
  }

  const netGain = costBasisValueMatched - totalCostBasis;
  const roiPct = totalCostBasis > 0 ? (netGain / totalCostBasis) * 100 : 0;
  const avgValuePerSet = sets.length > 0 ? totalValue / sets.length : 0;
  const avgPartsPerSet = sets.length > 0 ? totalPieces / sets.length : 0;
  const avgCentsPerPiece = totalPieces > 0 ? (totalValue / totalPieces) * 100 : 0;

  const sortedByVal = [...sets].sort(
    (a, b) => getSetValue(b, valMode) - getSetValue(a, valMode)
  );
  const medianSetValue =
    sortedByVal.length > 0
      ? getSetValue(sortedByVal[Math.floor(sortedByVal.length / 2)], valMode)
      : 0;

  return {
    totalSets,
    uniqueSets: sets.length,
    totalPieces,
    totalValue,
    totalValueUsed,
    totalValueSealed,
    totalRetail,
    totalLoggedPaid,
    loggedPaidCount,
    totalCostBasis,
    netGain,
    roiPct,
    avgValuePerSet,
    medianSetValue,
    avgPartsPerSet,
    avgCentsPerPiece,
    retiredCount,
    boxCount,
    giftCount,
  };
}

export function sanitizeDocId(ownerId: string, setNumber: string): string {
  const cleanSet = setNumber.replace(/[^A-Za-z0-9_-]/g, '_');
  return `${ownerId}_${cleanSet}`.slice(0, 120);
}

export function parseBuildMinutes(bt: string): number | null {
  if (!bt) return null;
  const s = bt.trim().replace(/^~/, '').trim();
  const m = s.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export const THEME_COLORS: Record<string, string> = {
  Icons: '#D62828',
  Technic: '#E9A825',
  'Star Wars': '#1D5FA7',
  'Star Wars UCS': '#0F3D75',
  Ideas: '#16803C',
  'Creator Expert': '#C85A17',
  'Creator 3-in-1': '#0E8A8A',
  'Super Mario': '#DC2626',
  'Harry Potter': '#7C3AED',
  Art: '#DB2777',
  Architecture: '#475569',
  City: '#2563EB',
  Botanical: '#15803D',
  Disney: '#0284C7',
  'Speed Champions': '#EA580C',
  NINJAGO: '#B91C1C',
  Marvel: '#E11D48',
  DC: '#1E3A8A',
  Fortnite: '#9333EA',
  'Editions F1': '#DC2626',
  Promotional: '#6B7280',
  Other: '#78716C',
};

export function getThemeColor(theme: string): string {
  return THEME_COLORS[theme] || '#57534E';
}

export function getLegoComUrl(setNumber: string, retired = false): string | null {
  if (retired) return null;
  const clean = String(setNumber || '').trim();
  if (!clean) return null;
  const base = clean.replace(/-\d+$/, '').trim();
  if (!/^[A-Za-z0-9]{2,20}$/.test(base)) return null;
  return `https://www.lego.com/en-us/search?q=${encodeURIComponent(base)}`;
}
