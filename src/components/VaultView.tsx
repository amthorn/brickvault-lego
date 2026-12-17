import React, { useMemo } from 'react';
import { ArrowUpRight, ArrowDownRight, Box, Layers, Package, Sparkles, TrendingUp } from 'lucide-react';
import { CostBasisMode, LegoSet, ValuationMode } from '../types';
import {
  computePortfolioSummary,
  formatMoney,
  formatNumber,
  getSetCost,
  getSetRoi,
  getSetValue,
} from '../utils/stats';

interface VaultViewProps {
  sets: LegoSet[];
  valMode: ValuationMode;
  setValMode: (m: ValuationMode) => void;
  costMode: CostBasisMode;
  onSelectSet: (s: LegoSet) => void;
  onGoToSets: (filter?: string) => void;
  onGoToAnalytics: () => void;
}

export const VaultView: React.FC<VaultViewProps> = ({
  sets,
  valMode,
  setValMode,
  costMode,
  onSelectSet,
  onGoToSets,
  onGoToAnalytics,
}) => {
  const summary = useMemo(
    () => computePortfolioSummary(sets, valMode, costMode),
    [sets, valMode, costMode]
  );

  const crownJewels = useMemo(
    () =>
      [...sets]
        .sort((a, b) => getSetValue(b, valMode) - getSetValue(a, valMode))
        .slice(0, 8),
    [sets, valMode]
  );

  const topAppreciators = useMemo(
    () =>
      sets
        .map((s) => ({ set: s, ...getSetRoi(s, valMode, 'retail') }))
        .filter((x) => x.roiPct !== null && x.set.retailPrice > 0)
        .sort((a, b) => (b.roiPct ?? 0) - (a.roiPct ?? 0))
        .slice(0, 8),
    [sets, valMode]
  );

  const recentAcquisitions = useMemo(
    () =>
      [...sets]
        .filter((s) => Boolean(s.purchaseDate))
        .sort((a, b) => (b.purchaseDate || '').localeCompare(a.purchaseDate || ''))
        .slice(0, 6),
    [sets]
  );

  const storageCounts = useMemo(() => {
    const map: Record<string, { count: number; value: number }> = {};
    for (const s of sets) {
      const k = s.storageMedium || 'Unassigned';
      if (!map[k]) map[k] = { count: 0, value: 0 };
      map[k].count += 1;
      map[k].value += getSetValue(s, valMode);
    }
    return Object.entries(map).sort((a, b) => b[1].count - a[1].count);
  }, [sets, valMode]);

  const gainPositive = summary.netGain >= 0;

  return (
    <div>
      {/* Hero Valuation Card */}
      <section className="hero-card" aria-label="Portfolio valuation summary">
        <div className="hero-top-row">
          <span className="hero-label">Estimated Collection Value</span>
          <div className="segmented" role="group" aria-label="Valuation condition mode">
            <button
              type="button"
              className={valMode === 'used' ? 'active' : ''}
              onClick={() => setValMode('used')}
            >
              Built / Used
            </button>
            <button
              type="button"
              className={valMode === 'sealed' ? 'active' : ''}
              onClick={() => setValMode('sealed')}
            >
              New / Sealed
            </button>
          </div>
        </div>

        <h1 className="hero-value mono">{formatMoney(summary.totalValue)}</h1>

        <div className="hero-delta-row">
          <span className={`delta-pill mono ${gainPositive ? 'up' : 'down'}`}>
            {gainPositive ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}
            {gainPositive ? '+' : ''}
            {formatMoney(summary.netGain)} ({gainPositive ? '+' : ''}
            {summary.roiPct.toFixed(1)}%)
          </span>
          <span className="hero-sub-note">
            vs. {costMode === 'retail' ? 'original MSRP' : costMode === 'paid_only' ? `${summary.loggedPaidCount} logged purchases` : 'cost basis'} ({formatMoney(summary.totalCostBasis)})
          </span>
        </div>

        <div className="hero-metrics">
          <div>
            <div className="hero-metric-label">Sets</div>
            <div className="hero-metric-val mono">{summary.totalSets}</div>
          </div>
          <div>
            <div className="hero-metric-label">Pieces</div>
            <div className="hero-metric-val mono">{formatNumber(summary.totalPieces)}</div>
          </div>
          <div>
            <div className="hero-metric-label">Retail MSRP</div>
            <div className="hero-metric-val mono">{formatMoney(summary.totalRetail, true)}</div>
          </div>
          <div>
            <div className="hero-metric-label">Logged Paid</div>
            <div className="hero-metric-val mono">{formatMoney(summary.totalLoggedPaid, true)}</div>
          </div>
        </div>
      </section>

      {/* Secondary KPI Grid */}
      <section className="kpi-grid" aria-label="Key collection metrics">
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Avg / Median Set</span>
            <Sparkles size={14} color="#d99100" />
          </div>
          <div className="kpi-value mono">{formatMoney(summary.avgValuePerSet)}</div>
          <div className="kpi-sub mono">Median {formatMoney(summary.medianSetValue)}</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Value / Piece</span>
            <Layers size={14} color="#1d5fa7" />
          </div>
          <div className="kpi-value mono">{summary.avgCentsPerPiece.toFixed(1)}¢</div>
          <div className="kpi-sub mono">{formatNumber(summary.avgPartsPerSet)} avg pcs/set</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Retired Sets</span>
            <TrendingUp size={14} color="#15803d" />
          </div>
          <div className="kpi-value mono">
            {summary.retiredCount}{' '}
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-tertiary)' }}>
              / {summary.uniqueSets}
            </span>
          </div>
          <div className="kpi-sub">
            {summary.uniqueSets > 0 ? Math.round((summary.retiredCount / summary.uniqueSets) * 100) : 0}% retired vault
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <span>Original Boxes</span>
            <Box size={14} color="#d62828" />
          </div>
          <div className="kpi-value mono">
            {summary.boxCount}{' '}
            <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-tertiary)' }}>
              / {summary.uniqueSets}
            </span>
          </div>
          <div className="kpi-sub">
            {summary.uniqueSets > 0 ? Math.round((summary.boxCount / summary.uniqueSets) * 100) : 0}% with box kept
          </div>
        </div>
      </section>

      {/* Crown Jewels Carousel */}
      <div className="section-header">
        <h2 className="section-title">Most Valuable Sets</h2>
        <button type="button" className="section-action" onClick={() => onGoToSets()}>
          See all {sets.length} →
        </button>
      </div>
      <div className="h-scroll">
        {crownJewels.map((s, idx) => {
          const val = getSetValue(s, valMode);
          const cost = getSetCost(s, costMode);
          const { roiPct } = getSetRoi(s, valMode, costMode);
          return (
            <button
              key={s.id}
              type="button"
              className="spotlight-card"
              onClick={() => onSelectSet(s)}
            >
              <div className="spotlight-img-wrap">
                <span className="rank-badge mono">#{idx + 1}</span>
                {roiPct !== null && (
                  <span className={`roi-badge mono ${roiPct >= 0 ? 'up' : 'down'}`}>
                    {roiPct >= 0 ? '+' : ''}
                    {Math.round(roiPct)}%
                  </span>
                )}
                {s.imageUrl ? (
                  <img src={s.imageUrl} alt={s.name} className="spotlight-img" loading="lazy" />
                ) : (
                  <Package size={36} color="#a8a29e" />
                )}
              </div>
              <div className="spotlight-body">
                <div className="spotlight-setnum mono">
                  {s.setNumber} · {formatNumber(s.partCount)} pcs
                </div>
                <div className="spotlight-name">{s.name}</div>
                <div className="spotlight-footer">
                  <span className="spotlight-val mono">{formatMoney(val)}</span>
                  <span className="spotlight-sub mono">
                    {s.actuallyPaid !== null ? `Paid ${formatMoney(s.actuallyPaid)}` : cost !== null ? `MSRP ${formatMoney(s.retailPrice)}` : ''}
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Biggest Appreciators vs MSRP */}
      <div className="section-header">
        <h2 className="section-title">Top Gainers vs. Retail</h2>
        <button type="button" className="section-action" onClick={onGoToAnalytics}>
          Full charts →
        </button>
      </div>
      <div className="h-scroll">
        {topAppreciators.map(({ set: s, roiPct }) => {
          const val = getSetValue(s, valMode);
          return (
            <button
              key={s.id}
              type="button"
              className="spotlight-card"
              onClick={() => onSelectSet(s)}
            >
              <div className="spotlight-img-wrap">
                <span className={`roi-badge mono ${(roiPct ?? 0) >= 0 ? 'up' : 'down'}`}>
                  {(roiPct ?? 0) >= 0 ? '+' : ''}
                  {Math.round(roiPct ?? 0)}%
                </span>
                {s.imageUrl ? (
                  <img src={s.imageUrl} alt={s.name} className="spotlight-img" loading="lazy" />
                ) : (
                  <Package size={36} color="#a8a29e" />
                )}
              </div>
              <div className="spotlight-body">
                <div className="spotlight-setnum mono">
                  {s.setNumber} · {s.year}
                </div>
                <div className="spotlight-name">{s.name}</div>
                <div className="spotlight-footer">
                  <span className="spotlight-val mono">{formatMoney(val)}</span>
                  <span className="spotlight-sub mono">MSRP {formatMoney(s.retailPrice)}</span>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Storage Overview */}
      <div className="section-header">
        <h2 className="section-title">Where Everything Lives</h2>
      </div>
      <div className="chart-card" style={{ marginBottom: 16 }}>
        <div className="bar-list">
          {storageCounts.map(([medium, info]) => {
            const pct = sets.length > 0 ? (info.count / sets.length) * 100 : 0;
            const color =
              medium === 'Display'
                ? '#1d5fa7'
                : medium === 'Bags'
                  ? '#d62828'
                  : medium === 'Container'
                    ? '#d99100'
                    : medium === 'Deep Storage'
                      ? '#475569'
                      : '#a8a29e';
            return (
              <div
                key={medium}
                onClick={() => onGoToSets(medium)}
                style={{ cursor: 'pointer' }}
              >
                <div className="bar-item-top">
                  <span>{medium}</span>
                  <span className="mono" style={{ color: 'var(--ink-secondary)' }}>
                    {info.count} sets · {formatMoney(info.value)}
                  </span>
                </div>
                <div className="bar-track">
                  <div className="bar-fill" style={{ width: `${pct}%`, background: color }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Recent Acquisitions */}
      {recentAcquisitions.length > 0 && (
        <>
          <div className="section-header">
            <h2 className="section-title">Latest Acquisitions</h2>
            <button type="button" className="section-action" onClick={() => onGoToSets()}>
              Browse →
            </button>
          </div>
          <div className="leader-list">
            {recentAcquisitions.map((s) => (
              <div
                key={s.id}
                className="leader-row"
                onClick={() => onSelectSet(s)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && onSelectSet(s)}
              >
                <div className="set-thumb-wrap" style={{ width: 46, height: 46, borderRadius: 9 }}>
                  {s.imageUrl ? (
                    <img src={s.imageUrl} alt={s.name} className="set-thumb" loading="lazy" />
                  ) : (
                    <Package size={20} color="#a8a29e" />
                  )}
                </div>
                <div className="leader-info">
                  <div className="leader-name">{s.name}</div>
                  <div className="leader-meta mono">
                    {s.setNumber} · Bought {s.purchaseDate} · {formatNumber(s.partCount)} pcs
                  </div>
                </div>
                <div className="leader-stat mono">
                  {formatMoney(getSetValue(s, valMode))}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
