import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Check,
  ExternalLink,
  Heart,
  Package,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import rawUpcomingSets from '../data/comingSoonSets.json';
import { LegoSet, UpcomingLegoSet, WishlistItem } from '../types';
import { formatCents, formatMoney, formatMoneyExact, formatNumber, getThemeColor } from '../utils/stats';

interface ComingSoonViewProps {
  ownedSets: LegoSet[];
  wishlist: WishlistItem[];
  onAddToVault: (upcoming: UpcomingLegoSet) => void;
  onToggleWishlist: (upcoming: UpcomingLegoSet) => Promise<void>;
}

type UpcomingSort = 'date_asc' | 'price_desc' | 'price_asc' | 'parts_desc' | 'cpp_asc';
type WaveFilter = 'all' | 'pre_order' | string; // string like '2027-01', '2027-02', '2027-03'

const ROLLING_WINDOW_DAYS = 90;

function getUtcWindow() {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const end = new Date(start.getTime() + ROLLING_WINDOW_DAYS * 86400000);
  return {
    windowStart: start.toISOString().slice(0, 10),
    windowEnd: end.toISOString().slice(0, 10),
  };
}

function filterUpcomingCatalog(items: UpcomingLegoSet[], windowStart: string, windowEnd: string) {
  return items
    .filter(
      (s) =>
        s.releaseDate >= windowStart &&
        s.releaseDate <= windowEnd &&
        s.retailPrice > 50 &&
        s.minAge >= 12
    )
    .sort((a, b) => {
      if (a.releaseDate !== b.releaseDate) return a.releaseDate.localeCompare(b.releaseDate);
      return b.retailPrice - a.retailPrice;
    });
}

function formatReleaseDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  const dt = new Date(Date.UTC(y, m - 1, 1));
  return dt.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function getDaysUntil(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const targetUtc = Date.UTC(y, m - 1, d);
  return Math.round((targetUtc - todayUtc) / 86400000);
}

function normalizeSetBase(setNum: string): string {
  return setNum.trim().toLowerCase().replace(/-\d+$/, '');
}

const UpcomingThumb: React.FC<{ src: string; alt: string }> = ({ src, alt }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div className="coming-thumb-wrap coming-thumb-fallback">
        <Package size={28} color="var(--ink-tertiary)" />
      </div>
    );
  }

  return (
    <div className="coming-thumb-wrap">
      <img
        src={src}
        alt={alt}
        className="coming-thumb"
        loading="lazy"
        onError={() => setFailed(true)}
      />
    </div>
  );
};

export const ComingSoonView: React.FC<ComingSoonViewProps> = ({
  ownedSets,
  wishlist,
  onAddToVault,
  onToggleWishlist,
}) => {
  const initialWindow = useMemo(() => getUtcWindow(), []);
  const [windowStart, setWindowStart] = useState(initialWindow.windowStart);
  const [windowEnd, setWindowEnd] = useState(initialWindow.windowEnd);
  const [items, setItems] = useState<UpcomingLegoSet[]>(() =>
    filterUpcomingCatalog(
      rawUpcomingSets as UpcomingLegoSet[],
      initialWindow.windowStart,
      initialWindow.windowEnd
    )
  );
  const [syncSource, setSyncSource] = useState<'loading' | 'live' | 'cached' | 'fallback'>('loading');
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [totalScanned, setTotalScanned] = useState<number>(0);
  const [refreshing, setRefreshing] = useState(false);

  const [query, setQuery] = useState('');
  const [waveFilter, setWaveFilter] = useState<WaveFilter>('all');
  const [themeFilter, setThemeFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<UpcomingSort>('date_asc');

  const loadUpcoming = useCallback(async (forceRefresh = false) => {
    setRefreshing(true);
    try {
      const url = forceRefresh ? '/api/coming-soon?refresh=1' : '/api/coming-soon';
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data && Array.isArray(data.sets)) {
        if (data.windowStart) setWindowStart(data.windowStart);
        if (data.windowEnd) setWindowEnd(data.windowEnd);
        setItems(data.sets);
        setSyncSource(data.source === 'live' ? 'live' : data.source === 'cached' ? 'cached' : 'fallback');
        if (data.syncedAt) setSyncedAt(data.syncedAt);
        if (typeof data.totalCatalogScanned === 'number') {
          setTotalScanned(data.totalCatalogScanned);
        }
      }
    } catch {
      setSyncSource((prev) => (prev === 'loading' ? 'fallback' : prev));
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadUpcoming(false);
  }, [loadUpcoming]);

  const ownedBaseSetNums = useMemo(() => {
    const set = new Set<string>();
    for (const s of ownedSets) {
      set.add(normalizeSetBase(s.setNumber));
    }
    return set;
  }, [ownedSets]);

  const wishlistedBaseSetNums = useMemo(() => {
    const set = new Set<string>();
    for (const w of wishlist) {
      set.add(normalizeSetBase(w.setNumber));
    }
    return set;
  }, [wishlist]);

  const months = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of items) {
      const ym = s.releaseDate.slice(0, 7);
      counts.set(ym, (counts.get(ym) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [items]);

  const themes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of items) {
      counts.set(s.theme, (counts.get(s.theme) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [items]);

  const preOrderCount = useMemo(
    () => items.filter((s) => s.status === 'pre_order').length,
    [items]
  );

  const totalMsrp = useMemo(
    () => items.reduce((sum, s) => sum + (s.retailPrice || 0), 0),
    [items]
  );

  const nextDropDays = useMemo(() => {
    if (items.length === 0) return null;
    const earliest = items[0].releaseDate;
    return {
      date: earliest,
      days: getDaysUntil(earliest),
    };
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = items.filter((s) => {
      if (waveFilter === 'pre_order' && s.status !== 'pre_order') return false;
      if (waveFilter !== 'all' && waveFilter !== 'pre_order' && !s.releaseDate.startsWith(waveFilter)) {
        return false;
      }
      if (themeFilter !== 'all' && s.theme !== themeFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.setNumber.toLowerCase().includes(q) ||
        s.theme.toLowerCase().includes(q) ||
        s.notes.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      switch (sortBy) {
        case 'price_desc':
          return b.retailPrice - a.retailPrice;
        case 'price_asc':
          return a.retailPrice - b.retailPrice;
        case 'parts_desc':
          return b.partCount - a.partCount;
        case 'cpp_asc': {
          const ca = a.partCount > 0 ? a.retailPrice / a.partCount : 99;
          const cb = b.partCount > 0 ? b.retailPrice / b.partCount : 99;
          return ca - cb;
        }
        case 'date_asc':
        default:
          if (a.releaseDate !== b.releaseDate) return a.releaseDate.localeCompare(b.releaseDate);
          return b.retailPrice - a.retailPrice;
      }
    });

    return list;
  }, [items, query, waveFilter, themeFilter, sortBy]);

  const syncLabel = useMemo(() => {
    if (refreshing && syncSource === 'loading') return 'Scanning live catalog…';
    if (syncSource === 'live' || syncSource === 'cached') {
      const timeStr = syncedAt
        ? new Date(syncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
        : '';
      return totalScanned > 0
        ? `Live 90-day scan · ${formatNumber(totalScanned)} catalog sets checked${timeStr ? ` · ${timeStr}` : ''}`
        : `Live 90-day scan${timeStr ? ` · ${timeStr}` : ''}`;
    }
    return 'Cached catalog (tap refresh to retry live scan)';
  }, [refreshing, syncSource, syncedAt, totalScanned]);

  return (
    <div>
      {/* Header Hero Banner */}
      <section className="coming-hero">
        <div className="coming-hero-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div className="coming-hero-icon">
              <CalendarClock size={20} />
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: 21, fontWeight: 800, letterSpacing: '-0.025em' }}>
                Coming Soon
              </h1>
              <div style={{ fontSize: 12.5, opacity: 0.78 }}>
                Rolling 90 days · Over $50 · Ages 12+
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <span className="coming-window-pill mono">
              {formatReleaseDate(windowStart).replace(/, \d{4}$/, '')} – {formatReleaseDate(windowEnd)}
            </span>
            <button
              type="button"
              className="coming-refresh-btn"
              onClick={() => void loadUpcoming(true)}
              disabled={refreshing}
              aria-label="Refresh live 90-day scan"
              title="Refresh live 90-day LEGO catalog scan"
            >
              <RefreshCw size={13} className={refreshing ? 'spin' : ''} />
              <span>{refreshing ? 'Scanning' : 'Refresh'}</span>
            </button>
          </div>
        </div>

        <div className="coming-sync-strip">
          <span
            className={`coming-sync-dot ${
              syncSource === 'live' || syncSource === 'cached' ? 'live' : ''
            }`}
          />
          <span>{syncLabel}</span>
        </div>

        <div className="coming-kpi-row">
          <div className="coming-kpi">
            <div className="coming-kpi-label">Upcoming</div>
            <div className="coming-kpi-val mono">{items.length}</div>
            <div className="coming-kpi-sub">Sets &gt;$50 · 12+</div>
          </div>
          <div className="coming-kpi">
            <div className="coming-kpi-label">Next Drop</div>
            <div className="coming-kpi-val mono">
              {nextDropDays
                ? nextDropDays.days <= 0
                  ? 'Today'
                  : `In ${nextDropDays.days}d`
                : '—'}
            </div>
            <div className="coming-kpi-sub">
              {nextDropDays ? formatReleaseDate(nextDropDays.date).replace(/, \d{4}$/, '') : 'None'}
            </div>
          </div>
          <div className="coming-kpi">
            <div className="coming-kpi-label">Pre-Orders</div>
            <div className="coming-kpi-val mono">{preOrderCount}</div>
            <div className="coming-kpi-sub">Open on LEGO.com</div>
          </div>
          <div className="coming-kpi">
            <div className="coming-kpi-label">Wave MSRP</div>
            <div className="coming-kpi-val mono">{formatMoney(totalMsrp)}</div>
            <div className="coming-kpi-sub">
              Avg {items.length ? formatMoney(totalMsrp / items.length) : '$0'}
            </div>
          </div>
        </div>
      </section>

      {/* Search & Controls */}
      <div className="controls-stack">
        <div className="search-row">
          <div className="search-input-wrap">
            <Search size={16} className="search-icon" />
            <input
              type="search"
              className="search-input"
              placeholder="Search upcoming sets, themes, #..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button
                type="button"
                className="clear-search"
                aria-label="Clear search"
                onClick={() => setQuery('')}
              >
                <X size={13} />
              </button>
            )}
          </div>

          <select
            className="sort-select"
            aria-label="Sort upcoming sets"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as UpcomingSort)}
          >
            <option value="date_asc">Release Date ↑</option>
            <option value="price_desc">Price ↓</option>
            <option value="price_asc">Price ↑</option>
            <option value="parts_desc">Most Pieces</option>
            <option value="cpp_asc">Best ¢/Piece</option>
          </select>
        </div>

        {/* Month & Status Pills */}
        <div className="pill-strip" role="tablist" aria-label="Filter by release wave">
          <button
            type="button"
            className={`filter-pill ${waveFilter === 'all' ? 'active' : ''}`}
            onClick={() => setWaveFilter('all')}
          >
            All ({items.length})
          </button>
          {preOrderCount > 0 && (
            <button
              type="button"
              className={`filter-pill ${waveFilter === 'pre_order' ? 'active' : ''}`}
              onClick={() => setWaveFilter('pre_order')}
            >
              Pre-Order ({preOrderCount})
            </button>
          )}
          {months.map(([ym, count]) => (
            <button
              key={ym}
              type="button"
              className={`filter-pill ${waveFilter === ym ? 'active' : ''}`}
              onClick={() => setWaveFilter(ym)}
            >
              {formatMonthLabel(ym)} ({count})
            </button>
          ))}
        </div>

        {/* Theme Pills */}
        <div className="pill-strip" role="tablist" aria-label="Filter by theme">
          <button
            type="button"
            className={`filter-pill ${themeFilter === 'all' ? 'active' : ''}`}
            onClick={() => setThemeFilter('all')}
          >
            All Themes
          </button>
          {themes.map(([t, count]) => (
            <button
              key={t}
              type="button"
              className={`filter-pill ${themeFilter === t ? 'active' : ''}`}
              onClick={() => setThemeFilter(t)}
            >
              <span
                className="theme-dot"
                style={{ background: getThemeColor(t), marginRight: 6 }}
              />
              {t} ({count})
            </button>
          ))}
        </div>
      </div>

      {/* Results Count */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          margin: '12px 2px 10px',
          fontSize: 12.5,
          color: 'var(--ink-secondary)',
        }}
      >
        <span>
          Showing <strong>{filtered.length}</strong> of {items.length} qualifying sets
        </span>
        <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-tertiary)' }}>
          &gt;$50 · 12+ · 90d
        </span>
      </div>

      {/* Upcoming Set Cards */}
      {filtered.length === 0 ? (
        <div className="empty-state">
          <CalendarClock size={32} color="var(--ink-tertiary)" />
          <p style={{ margin: '10px 0 0', fontWeight: 700 }}>No upcoming sets match your filters</p>
          <p style={{ margin: '4px 0 12px', fontSize: 13, color: 'var(--ink-secondary)' }}>
            Try clearing the search or switching back to all release waves.
          </p>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => {
              setQuery('');
              setWaveFilter('all');
              setThemeFilter('all');
            }}
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="coming-grid">
          {filtered.map((item) => {
            const days = getDaysUntil(item.releaseDate);
            const cpp = item.partCount > 0 ? item.retailPrice / item.partCount : null;
            const baseNum = normalizeSetBase(item.setNumber);
            const inVault = ownedBaseSetNums.has(baseNum);
            const isWishlisted = wishlistedBaseSetNums.has(baseNum);

            return (
              <article key={item.setNumber} className="coming-card">
                <div className="coming-card-main">
                  <UpcomingThumb src={item.imageUrl} alt={item.name} />

                  <div className="coming-card-body">
                    <div className="set-row-top">
                      <span className="set-num-tag mono">
                        #{item.setNumber.replace(/-\d+$/, '')}
                      </span>
                      <span
                        className="theme-dot"
                        style={{ background: getThemeColor(item.theme) }}
                      />
                      <span className="set-theme-txt">{item.theme}</span>
                      <span className="mini-badge age-badge">{item.ageRating}</span>
                      {item.status === 'pre_order' ? (
                        <span className="mini-badge preorder-badge">Pre-Order</span>
                      ) : item.status === 'insiders_early' ? (
                        <span className="mini-badge insiders-badge">
                          <Sparkles size={9} style={{ marginRight: 3, verticalAlign: '-1px' }} />
                          Insiders Jan 1
                        </span>
                      ) : (
                        <span className="mini-badge countdown-badge mono">
                          {days <= 0 ? 'Out Now' : `In ${days}d`}
                        </span>
                      )}
                    </div>

                    <h2 className="coming-card-title">{item.name}</h2>

                    <div className="coming-card-specs mono">
                      <span>{formatReleaseDate(item.releaseDate)}</span>
                      <span>·</span>
                      <span>{formatNumber(item.partCount)} pcs</span>
                      {cpp !== null && (
                        <>
                          <span>·</span>
                          <span>{formatCents(cpp)}/pc</span>
                        </>
                      )}
                    </div>

                    {item.notes && <p className="coming-card-note">{item.notes}</p>}
                  </div>

                  <div className="coming-card-price-col">
                    <div className="coming-price mono">{formatMoneyExact(item.retailPrice)}</div>
                    <div className="coming-msrp-label">
                      <Tag size={10} /> MSRP
                    </div>
                  </div>
                </div>

                <div className="coming-card-actions">
                  <a
                    href={item.legoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary coming-action-btn"
                  >
                    LEGO.com <ExternalLink size={13} />
                  </a>

                  {!inVault && (
                    <button
                      type="button"
                      className={`wish-heart-btn ${isWishlisted ? 'active' : ''}`}
                      aria-label={isWishlisted ? `Remove ${item.name} from wishlist` : `Add ${item.name} to wishlist`}
                      onClick={() => void onToggleWishlist(item)}
                    >
                      <Heart size={14} fill={isWishlisted ? 'currentColor' : 'none'} />
                      <span>{isWishlisted ? 'Saved' : 'Wishlist'}</span>
                    </button>
                  )}

                  {inVault ? (
                    <span className="coming-in-vault-pill">
                      <Check size={14} /> In Your Vault
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="btn-primary coming-action-btn"
                      onClick={() => onAddToVault(item)}
                    >
                      <Plus size={14} /> Add to Vault
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
