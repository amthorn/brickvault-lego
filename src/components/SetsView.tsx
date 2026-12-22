import React, { useMemo, useState } from 'react';
import { Heart, Package, Search, UserRound, X } from 'lucide-react';
import {
  CostBasisMode,
  LegoSet,
  MinifigVaultSummary,
  OwnedMinifig,
  SortKey,
  UpcomingLegoSet,
  ValuationMode,
  WishlistItem,
  WishlistPriority,
} from '../types';
import {
  formatCents,
  formatMoney,
  formatNumber,
  getPricePerPiece,
  getSetRoi,
  getSetValue,
  getThemeColor,
} from '../utils/stats';
import { WishlistSection } from './WishlistSection';
import { MinifigsView } from './MinifigsView';

interface SetsViewProps {
  sets: LegoSet[];
  wishlist: WishlistItem[];
  minifigs: OwnedMinifig[];
  minifigSummary: MinifigVaultSummary;
  minifigsLoading: boolean;
  minifigsComplete: boolean;
  isOnline: boolean;
  valMode: ValuationMode;
  costMode: CostBasisMode;
  initialFilter?: string;
  onSelectSet: (s: LegoSet) => void;
  onRefreshMinifigs: () => void;
  onSaveWishlistItem: (input: {
    setNumber: string;
    name: string;
    theme?: string;
    year?: number;
    partCount?: number;
    retailPrice?: number;
    priority?: WishlistPriority;
    notes?: string;
    imageUrl?: string;
    legoUrl?: string;
  }) => Promise<boolean>;
  onDeleteWishlistItem: (item: WishlistItem) => Promise<boolean>;
  onMoveWishlistToVault: (upcomingPrefill: UpcomingLegoSet, item: WishlistItem) => void;
  onToast: (msg: string) => void;
}

const QUICK_FILTERS = [
  { id: 'all', label: 'All Sets' },
  { id: 'retired', label: 'Retired' },
  { id: 'Display', label: 'Display' },
  { id: 'Bags', label: 'Bags' },
  { id: 'Container', label: 'Container' },
  { id: 'Deep Storage', label: 'Deep Storage' },
  { id: 'missing_paid', label: 'Missing Paid $' },
  { id: 'has_box', label: 'Have Box' },
  { id: 'timed', label: 'Build Timed' },
];

export const SetsView: React.FC<SetsViewProps> = ({
  sets,
  wishlist,
  minifigs,
  minifigSummary,
  minifigsLoading,
  minifigsComplete,
  isOnline,
  valMode,
  costMode,
  initialFilter,
  onSelectSet,
  onRefreshMinifigs,
  onSaveWishlistItem,
  onDeleteWishlistItem,
  onMoveWishlistToVault,
  onToast,
}) => {
  const [subView, setSubView] = useState<'owned' | 'minifigs' | 'wishlist'>('owned');
  const [queryText, setQueryText] = useState('');
  const [filter, setFilter] = useState<string>(initialFilter || 'all');
  const [themeFilter, setThemeFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<SortKey>('value_desc');

  const themes = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of sets) {
      counts[s.theme] = (counts[s.theme] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [sets]);

  const portfolioTotalValue = useMemo(
    () => sets.reduce((acc, s) => acc + getSetValue(s, valMode), 0),
    [sets, valMode]
  );

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    const list = sets.filter((s) => {
      if (q) {
        const hay = `${s.setNumber} ${s.name} ${s.theme} ${s.notes} ${s.storageMedium} ${s.year}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (themeFilter !== 'all' && s.theme !== themeFilter) return false;
      if (filter === 'retired' && !s.retired) return false;
      if (filter === 'missing_paid' && s.actuallyPaid !== null) return false;
      if (filter === 'has_box' && !s.haveBox) return false;
      if (filter === 'timed' && !s.buildTime) return false;
      if (
        ['Display', 'Bags', 'Container', 'Deep Storage', 'Unassigned'].includes(filter) &&
        (s.storageMedium || 'Unassigned') !== filter
      ) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'value_desc':
          return getSetValue(b, valMode) - getSetValue(a, valMode);
        case 'paid_desc':
          return (b.actuallyPaid ?? -1) - (a.actuallyPaid ?? -1);
        case 'roi_desc':
          return (
            (getSetRoi(b, valMode, costMode).roiPct ?? -999) -
            (getSetRoi(a, valMode, costMode).roiPct ?? -999)
          );
        case 'parts_desc':
          return (b.partCount || 0) - (a.partCount || 0);
        case 'year_desc':
          return (b.year || 0) - (a.year || 0);
        case 'date_desc':
          return (b.purchaseDate || '').localeCompare(a.purchaseDate || '');
        case 'cpp_asc':
          return (getPricePerPiece(a, valMode) ?? 99) - (getPricePerPiece(b, valMode) ?? 99);
        case 'name_asc':
          return a.name.localeCompare(b.name);
        default:
          return 0;
      }
    });
  }, [sets, queryText, filter, themeFilter, sortBy, valMode, costMode]);

  const filteredTotalValue = useMemo(
    () => filtered.reduce((acc, s) => acc + getSetValue(s, valMode), 0),
    [filtered, valMode]
  );

  const filteredTotalPieces = useMemo(
    () => filtered.reduce((acc, s) => acc + (s.partCount || 0) * Math.max(1, s.quantity || 1), 0),
    [filtered]
  );

  return (
    <div>
      <div className="subtab-bar" role="tablist" aria-label="Sets, Minifigs, or Wishlist">
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'owned'}
          className={`subtab-btn ${subView === 'owned' ? 'active' : ''}`}
          onClick={() => setSubView('owned')}
        >
          <Package size={14} /> Sets ({sets.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'minifigs'}
          className={`subtab-btn ${subView === 'minifigs' ? 'active' : ''}`}
          onClick={() => setSubView('minifigs')}
        >
          <UserRound size={14} /> Minifigs ({minifigSummary.totalOwnedMinifigs})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subView === 'wishlist'}
          className={`subtab-btn ${subView === 'wishlist' ? 'active' : ''}`}
          onClick={() => setSubView('wishlist')}
        >
          <Heart size={14} /> Wishlist ({wishlist.length})
        </button>
      </div>

      {subView === 'minifigs' ? (
        <MinifigsView
          minifigs={minifigs}
          summary={minifigSummary}
          sets={sets}
          portfolioTotalValue={portfolioTotalValue}
          valMode={valMode}
          loading={minifigsLoading}
          complete={minifigsComplete}
          isOnline={isOnline}
          onSelectSet={onSelectSet}
          onRefresh={onRefreshMinifigs}
        />
      ) : subView === 'wishlist' ? (
        <WishlistSection
          wishlist={wishlist}
          ownedSets={sets}
          onSaveWishlistItem={onSaveWishlistItem}
          onDeleteWishlistItem={onDeleteWishlistItem}
          onMoveToVault={onMoveWishlistToVault}
          onToast={onToast}
        />
      ) : (
        <>
          <div className="toolbar">
        <div className="search-row">
          <div className="search-box">
            <Search size={17} />
            <input
              id="sets-search-input"
              type="search"
              className="search-input"
              placeholder="Search set #, name, theme, notes..."
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
            />
            {queryText && (
              <button
                type="button"
                className="clear-search"
                aria-label="Clear search"
                onClick={() => setQueryText('')}
              >
                <X size={14} />
              </button>
            )}
          </div>
          <select
            id="sets-sort-select"
            className="sort-select"
            aria-label="Sort sets"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
          >
            <option value="value_desc">Worth ↓</option>
            <option value="paid_desc">Paid ↓</option>
            <option value="roi_desc">ROI % ↓</option>
            <option value="parts_desc">Pieces ↓</option>
            <option value="year_desc">Year ↓</option>
            <option value="date_desc">Bought ↓</option>
            <option value="cpp_asc">¢/Piece ↑</option>
            <option value="name_asc">Name A–Z</option>
          </select>
        </div>

        <div className="pill-strip" role="tablist" aria-label="Quick status filters">
          {QUICK_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`filter-pill ${filter === f.id ? 'active' : ''}`}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="pill-strip" role="tablist" aria-label="Theme filters">
          <button
            type="button"
            className={`filter-pill ${themeFilter === 'all' ? 'active' : ''}`}
            onClick={() => setThemeFilter('all')}
          >
            All Themes
          </button>
          {themes.map(([t, cnt]) => (
            <button
              key={t}
              type="button"
              className={`filter-pill ${themeFilter === t ? 'active' : ''}`}
              onClick={() => setThemeFilter(themeFilter === t ? 'all' : t)}
            >
              {t} ({cnt})
            </button>
          ))}
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 10,
          fontSize: 12.5,
          color: 'var(--ink-secondary)',
        }}
      >
        <span>
          Showing <strong className="mono">{filtered.length}</strong> of {sets.length} sets
        </span>
        <span className="mono">
          {formatMoney(filteredTotalValue)} · {formatNumber(filteredTotalPieces)} pcs
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="chart-card" style={{ textAlign: 'center', padding: 36 }}>
          <Package size={36} color="#a8a29e" style={{ marginBottom: 8 }} />
          <div style={{ fontWeight: 700, marginBottom: 4 }}>No matching sets</div>
          <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
            Try clearing your search or switching filters.
          </div>
        </div>
      ) : (
        <div className="set-grid">
          {filtered.map((s) => {
            const val = getSetValue(s, valMode);
            const { roiPct } = getSetRoi(s, valMode, costMode);
            const cpp = getPricePerPiece(s, valMode);
            return (
              <button
                key={s.id}
                type="button"
                className="set-row-card"
                onClick={() => onSelectSet(s)}
              >
                <div className="set-thumb-wrap">
                  {s.imageUrl ? (
                    <img src={s.imageUrl} alt={s.name} className="set-thumb" loading="lazy" />
                  ) : (
                    <Package size={26} color="#a8a29e" />
                  )}
                </div>

                <div className="set-row-body">
                  <div className="set-row-top">
                    <span className="set-num-tag mono">{s.setNumber}</span>
                    <span
                      className="theme-dot"
                      style={{ background: getThemeColor(s.theme) }}
                    />
                    <span className="set-theme-txt">{s.theme}</span>
                    {s.quantity > 1 && (
                      <span className="mini-badge qty-badge mono">×{s.quantity}</span>
                    )}
                    {s.retired && <span className="mini-badge retired">Retired</span>}
                    {s.storageMedium === 'Display' && (
                      <span className="mini-badge display">Display</span>
                    )}
                  </div>
                  <h3 className="set-row-name">{s.name}</h3>
                  <div className="set-row-meta mono">
                    <span>{s.year}</span>
                    <span>{formatNumber(s.partCount)} pcs</span>
                    <span>{formatCents(cpp)}/pc</span>
                  </div>
                </div>

                <div className="set-row-prices">
                  <div className="set-price-main mono">{formatMoney(val)}</div>
                  <div className="set-price-paid mono">
                    {s.actuallyPaid !== null
                      ? s.actuallyPaid === 0
                        ? 'Gift ($0)'
                        : `Paid ${formatMoney(s.actuallyPaid)}`
                      : `MSRP ${formatMoney(s.retailPrice)}`}
                  </div>
                  {roiPct !== null && (
                    <span className={`set-roi-inline mono ${roiPct >= 0 ? 'up' : 'down'}`}>
                      {roiPct >= 0 ? '+' : ''}
                      {Math.round(roiPct)}%
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
        </>
      )}
    </div>
  );
};
