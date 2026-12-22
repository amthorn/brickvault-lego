import React, { useMemo, useState } from 'react';
import {
  ExternalLink,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import { LegoSet, MinifigVaultSummary, OwnedMinifig, ValuationMode } from '../types';
import { formatMoney, formatMoneyExact, formatNumber, getThemeColor } from '../utils/stats';

interface MinifigsViewProps {
  minifigs: OwnedMinifig[];
  summary: MinifigVaultSummary;
  sets: LegoSet[];
  portfolioTotalValue: number;
  valMode: ValuationMode;
  loading: boolean;
  complete: boolean;
  isOnline: boolean;
  onSelectSet: (s: LegoSet) => void;
  onRefresh: () => void;
}

type MinifigSort = 'value_desc' | 'rare_asc' | 'qty_desc' | 'year_desc' | 'name_asc';
type MinifigFilter = 'all' | 'exclusive' | 'high_value' | 'duplicates';

const MinifigAvatar: React.FC<{ src: string; alt: string }> = ({ src, alt }) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="minifig-thumb-wrap">
        <UserRound size={24} color="var(--ink-tertiary)" />
      </div>
    );
  }

  return (
    <div className="minifig-thumb-wrap">
      <img
        src={src}
        alt={alt}
        className="minifig-thumb"
        loading="lazy"
        onError={() => setFailed(true)}
      />
    </div>
  );
};

export const MinifigsView: React.FC<MinifigsViewProps> = ({
  minifigs,
  summary,
  sets,
  portfolioTotalValue,
  valMode,
  loading,
  complete,
  isOnline,
  onSelectSet,
  onRefresh,
}) => {
  const [queryText, setQueryText] = useState('');
  const [quickFilter, setQuickFilter] = useState<MinifigFilter>('all');
  const [themeFilter, setThemeFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<MinifigSort>('value_desc');

  const getUnitVal = (mf: OwnedMinifig) =>
    valMode === 'sealed'
      ? mf.priceNew ?? mf.priceUsed ?? 0
      : mf.priceUsed ?? mf.priceNew ?? 0;

  const totalMinifigValue =
    valMode === 'sealed' ? summary.totalValueNew : summary.totalValueUsed;
  const pctOfPortfolio =
    portfolioTotalValue > 0 ? Math.min(100, (totalMinifigValue / portfolioTotalValue) * 100) : 0;

  const themes = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const mf of minifigs) {
      counts[mf.theme] = (counts[mf.theme] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [minifigs]);

  const filtered = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    const list = minifigs.filter((mf) => {
      if (quickFilter === 'exclusive' && !mf.exclusive) return false;
      if (quickFilter === 'high_value' && getUnitVal(mf) < 15) return false;
      if (quickFilter === 'duplicates' && mf.ownedQty < 2) return false;
      if (themeFilter !== 'all' && mf.theme !== themeFilter) return false;
      if (!q) return true;
      const setNames = mf.sets.map((s) => `${s.setNumber} ${s.name}`).join(' ');
      return `${mf.id} ${mf.name} ${mf.characterName} ${mf.theme} ${mf.category} ${setNames}`
        .toLowerCase()
        .includes(q);
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'rare_asc': {
          if (a.setCount !== b.setCount) return a.setCount - b.setCount;
          return getUnitVal(b) - getUnitVal(a);
        }
        case 'qty_desc':
          if (b.ownedQty !== a.ownedQty) return b.ownedQty - a.ownedQty;
          return getUnitVal(b) - getUnitVal(a);
        case 'year_desc':
          return (b.year || 0) - (a.year || 0);
        case 'name_asc':
          return (a.characterName || a.name).localeCompare(b.characterName || b.name);
        case 'value_desc':
        default: {
          const va = getUnitVal(a) * a.ownedQty;
          const vb = getUnitVal(b) * b.ownedQty;
          if (vb !== va) return vb - va;
          return a.setCount - b.setCount;
        }
      }
    });
  }, [minifigs, queryText, quickFilter, themeFilter, sortBy, valMode]);

  const openOwnedSet = (setNumber: string) => {
    const clean = setNumber.trim().toLowerCase().replace(/-\d+$/, '');
    const match = sets.find(
      (s) => s.setNumber.trim().toLowerCase().replace(/-\d+$/, '') === clean
    );
    if (match) onSelectSet(match);
  };

  return (
    <div className="form-grid" style={{ gap: 12 }}>
      {/* Hero Summary */}
      <section className="coming-hero">
        <div className="coming-hero-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div className="coming-hero-icon">
              <UserRound size={20} />
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800, letterSpacing: '-0.025em' }}>
                Minifigure Vault
              </h1>
              <div style={{ fontSize: 12, opacity: 0.8 }}>
                Live Brickset &amp; BrickLink values across your sets
              </div>
            </div>
          </div>

          <button
            type="button"
            className="coming-refresh-btn"
            disabled={loading || !isOnline}
            onClick={onRefresh}
            aria-label="Refresh minifigure catalog"
          >
            <RefreshCw size={13} className={loading || !complete ? 'spin' : ''} />
            <span>{!complete ? 'Syncing…' : loading ? 'Loading' : 'Refresh'}</span>
          </button>
        </div>

        <div className="coming-kpi-row">
          <div className="coming-kpi">
            <div className="coming-kpi-label">Minifigs</div>
            <div className="coming-kpi-val mono">{formatNumber(summary.totalOwnedMinifigs)}</div>
            <div className="coming-kpi-sub">{formatNumber(summary.uniqueMinifigs)} unique</div>
          </div>
          <div className="coming-kpi">
            <div className="coming-kpi-label">Est. Value</div>
            <div className="coming-kpi-val mono">{formatMoney(totalMinifigValue)}</div>
            <div className="coming-kpi-sub">
              {pctOfPortfolio > 0 ? `${pctOfPortfolio.toFixed(1)}% of vault` : valMode === 'sealed' ? 'New' : 'Used'}
            </div>
          </div>
          <div className="coming-kpi">
            <div className="coming-kpi-label">Exclusive</div>
            <div className="coming-kpi-val mono">{formatNumber(summary.exclusiveMinifigs)}</div>
            <div className="coming-kpi-sub">1-set only figures</div>
          </div>
          <div className="coming-kpi">
            <div className="coming-kpi-label">New Value</div>
            <div className="coming-kpi-val mono">{formatMoney(summary.totalValueNew)}</div>
            <div className="coming-kpi-sub">Used {formatMoney(summary.totalValueUsed)}</div>
          </div>
        </div>
      </section>

      {/* Search, Sort & Filters */}
      <div className="toolbar" style={{ marginBottom: 0 }}>
        <div className="search-row">
          <div className="search-box">
            <Search size={16} />
            <input
              type="search"
              className="search-input"
              placeholder="Search character, ID (sw0714), set..."
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
            />
            {queryText && (
              <button
                type="button"
                className="clear-search"
                aria-label="Clear minifig search"
                onClick={() => setQueryText('')}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <select
            className="sort-select"
            aria-label="Sort minifigures"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as MinifigSort)}
          >
            <option value="value_desc">Value ↓</option>
            <option value="rare_asc">Most Rare</option>
            <option value="qty_desc">Qty ↓</option>
            <option value="year_desc">Year ↓</option>
            <option value="name_asc">Name A–Z</option>
          </select>
        </div>

        <div className="pill-strip" role="tablist" aria-label="Minifigure quick filters">
          <button
            type="button"
            className={`filter-pill ${quickFilter === 'all' ? 'active' : ''}`}
            onClick={() => setQuickFilter('all')}
          >
            All ({minifigs.length})
          </button>
          <button
            type="button"
            className={`filter-pill ${quickFilter === 'exclusive' ? 'active' : ''}`}
            onClick={() => setQuickFilter('exclusive')}
          >
            Exclusive ({summary.exclusiveMinifigs})
          </button>
          <button
            type="button"
            className={`filter-pill ${quickFilter === 'high_value' ? 'active' : ''}`}
            onClick={() => setQuickFilter('high_value')}
          >
            $15+ Gems
          </button>
          <button
            type="button"
            className={`filter-pill ${quickFilter === 'duplicates' ? 'active' : ''}`}
            onClick={() => setQuickFilter('duplicates')}
          >
            Duplicates (2+)
          </button>
        </div>

        {themes.length > 1 && (
          <div className="pill-strip" role="tablist" aria-label="Minifigure themes">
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
        )}
      </div>

      {/* Results Count */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          fontSize: 12.5,
          color: 'var(--ink-secondary)',
        }}
      >
        <span>
          Showing <strong className="mono">{filtered.length}</strong> of {minifigs.length} unique minifigs
        </span>
        {!complete && (
          <span className="mono" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11.5 }}>
            <Loader2 size={12} className="spin" /> Loading remaining years…
          </span>
        )}
      </div>

      {/* Minifig Cards */}
      {minifigs.length === 0 && (loading || !complete) ? (
        <div className="chart-card" style={{ textAlign: 'center', padding: 38 }}>
          <Loader2 size={28} className="spin" color="var(--brick-red)" style={{ marginBottom: 10 }} />
          <div style={{ fontWeight: 700, marginBottom: 4 }}>Scanning minifigures in your sets…</div>
          <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
            Matching your {sets.length} sets against the live Brickset &amp; BrickLink minifigure catalog.
          </div>
        </div>
      ) : filtered.length === 0 ? (
        <div className="chart-card" style={{ textAlign: 'center', padding: 34 }}>
          <UserRound size={34} color="var(--ink-tertiary)" style={{ marginBottom: 8 }} />
          <div style={{ fontWeight: 700, marginBottom: 4 }}>No matching minifigures</div>
          <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
            Try clearing your search or switching theme/rarity filters.
          </div>
        </div>
      ) : (
        <div className="minifig-grid">
          {filtered.map((mf) => {
            const unitVal = getUnitVal(mf);
            const totalVal = unitVal * mf.ownedQty;
            return (
              <article key={mf.id} className="minifig-card">
                <div className="minifig-card-top">
                  <MinifigAvatar src={mf.imageUrl} alt={mf.name} />

                  <div className="minifig-card-body">
                    <div className="set-row-top">
                      <span className="set-num-tag mono">{mf.id}</span>
                      <span
                        className="theme-dot"
                        style={{ background: getThemeColor(mf.theme) }}
                      />
                      <span className="set-theme-txt">{mf.theme}</span>
                      {mf.exclusive && (
                        <span className="mini-badge minifig-exclusive">
                          <Sparkles size={9} style={{ marginRight: 2, verticalAlign: '-1px' }} />
                          Exclusive
                        </span>
                      )}
                      {mf.ownedQty > 1 && (
                        <span className="mini-badge qty-badge mono">×{mf.ownedQty}</span>
                      )}
                    </div>

                    <h3 className="minifig-name">{mf.characterName || mf.name}</h3>
                    {mf.characterName && mf.name !== mf.characterName && (
                      <div className="minifig-subname">{mf.name}</div>
                    )}

                    <div className="set-row-meta mono" style={{ marginTop: 4 }}>
                      {mf.year && <span>{mf.year}</span>}
                      <span>
                        In {mf.setCount} {mf.setCount === 1 ? 'LEGO set' : 'LEGO sets'}
                      </span>
                    </div>
                  </div>

                  <div className="set-row-prices">
                    <div className="set-price-main mono">
                      {totalVal > 0 ? formatMoneyExact(totalVal) : '—'}
                    </div>
                    <div className="set-price-paid mono">
                      {mf.priceNew ? `New ${formatMoneyExact(mf.priceNew)}` : mf.priceUsed ? `Used ${formatMoneyExact(mf.priceUsed)}` : 'Est. N/A'}
                    </div>
                    <a
                      href={mf.brickLinkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="minifig-bl-link"
                    >
                      BrickLink <ExternalLink size={10} />
                    </a>
                  </div>
                </div>

                {/* Owned source set chips */}
                <div className="minifig-sets-row">
                  {mf.sets.map((ref) => (
                    <button
                      key={`${mf.id}_${ref.setNumber}`}
                      type="button"
                      className="minifig-set-chip"
                      onClick={() => openOwnedSet(ref.setNumber)}
                    >
                      <span className="mono">#{ref.setNumber.replace(/-\d+$/, '')}</span>
                      <span>{ref.name}</span>
                      {ref.quantity > 1 && <span className="mono">×{ref.quantity}</span>}
                    </button>
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
