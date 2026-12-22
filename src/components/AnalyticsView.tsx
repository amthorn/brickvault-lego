import React, { useMemo, useState } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  ArcElement,
  Tooltip,
  Legend,
  Filler,
  ChartOptions,
} from 'chart.js';
import { Bar, Doughnut, Line, Scatter } from 'react-chartjs-2';
import { CostBasisMode, LegoSet, PortfolioSnapshot, ValuationMode } from '../types';
import {
  formatMoney,
  formatNumber,
  getSetCost,
  getSetRoi,
  getSetValue,
  getThemeColor,
} from '../utils/stats';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  ArcElement,
  Tooltip,
  Legend,
  Filler
);

type HistoryRange = '7d' | '30d' | '90d' | '1y' | 'all';

function formatShortDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function formatFullDate(isoDate: string): string {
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

interface AnalyticsViewProps {
  sets: LegoSet[];
  snapshots: PortfolioSnapshot[];
  valMode: ValuationMode;
  setValMode: (m: ValuationMode) => void;
  costMode: CostBasisMode;
  isDark: boolean;
  onSelectSet: (s: LegoSet) => void;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  sets,
  snapshots,
  valMode,
  setValMode,
  costMode,
  isDark,
  onSelectSet,
}) => {
  const [leaderMode, setLeaderMode] = useState<'value' | 'roi' | 'parts'>('value');
  const [historyRange, setHistoryRange] = useState<HistoryRange>('30d');

  const tickColor = isDark ? '#A1A1AA' : '#57534E';
  const legendColor = isDark ? '#E4E4E7' : '#27272A';
  const gridColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(23,23,23,0.06)';
  const cardBorderBg = isDark ? '#1A1C20' : '#FFFFFF';

  // 0. Historical Daily Portfolio Snapshots (Built/Used & New/Sealed)
  const filteredSnapshots = useMemo(() => {
    const sorted = [...snapshots].sort((a, b) => a.date.localeCompare(b.date));
    if (sorted.length === 0 || historyRange === 'all') return sorted;

    const daysMap: Record<Exclude<HistoryRange, 'all'>, number> = {
      '7d': 7,
      '30d': 30,
      '90d': 90,
      '1y': 365,
    };
    const latestDateStr = sorted[sorted.length - 1].date;
    const [y, m, d] = latestDateStr.split('-').map(Number);
    const latestUtc = Date.UTC(y, (m || 1) - 1, d || 1);
    const cutoffIso = new Date(latestUtc - (daysMap[historyRange] - 1) * 86400000)
      .toISOString()
      .slice(0, 10);

    const within = sorted.filter((s) => s.date >= cutoffIso);
    return within.length > 0 ? within : sorted.slice(-1);
  }, [snapshots, historyRange]);

  const historySummary = useMemo(() => {
    if (filteredSnapshots.length === 0) return null;
    const first = filteredSnapshots[0];
    const latest = filteredSnapshots[filteredSnapshots.length - 1];
    const usedDelta = latest.totalValueUsed - first.totalValueUsed;
    const usedDeltaPct =
      first.totalValueUsed > 0 ? (usedDelta / first.totalValueUsed) * 100 : 0;
    const sealedDelta = latest.totalValueSealed - first.totalValueSealed;
    const sealedDeltaPct =
      first.totalValueSealed > 0 ? (sealedDelta / first.totalValueSealed) * 100 : 0;
    return {
      first,
      latest,
      hasRangeDelta: filteredSnapshots.length >= 2,
      usedDelta,
      usedDeltaPct,
      sealedDelta,
      sealedDeltaPct,
    };
  }, [filteredSnapshots]);

  const historyLineData = useMemo(() => {
    const pointRadius = filteredSnapshots.length <= 14 ? 4.5 : 2;
    return {
      labels: filteredSnapshots.map((s) => formatShortDate(s.date)),
      datasets: [
        {
          label: 'New / Sealed ($)',
          data: filteredSnapshots.map((s) => Math.round(s.totalValueSealed)),
          borderColor: isDark ? '#F5B82E' : '#D99100',
          backgroundColor: isDark ? 'rgba(245, 184, 46, 0.14)' : 'rgba(217, 145, 0, 0.12)',
          pointBackgroundColor: isDark ? '#F5B82E' : '#D99100',
          pointBorderColor: cardBorderBg,
          pointBorderWidth: 1.5,
          pointRadius,
          pointHoverRadius: 6,
          borderWidth: 2.5,
          tension: 0.28,
          fill: true,
        },
        {
          label: 'Built / Used ($)',
          data: filteredSnapshots.map((s) => Math.round(s.totalValueUsed)),
          borderColor: isDark ? '#EF3E3E' : '#D62828',
          backgroundColor: isDark ? 'rgba(239, 62, 62, 0.16)' : 'rgba(214, 40, 40, 0.12)',
          pointBackgroundColor: isDark ? '#EF3E3E' : '#D62828',
          pointBorderColor: cardBorderBg,
          pointBorderWidth: 1.5,
          pointRadius,
          pointHoverRadius: 6,
          borderWidth: 2.5,
          tension: 0.28,
          fill: true,
        },
      ],
    };
  }, [filteredSnapshots, isDark, cardBorderBg]);

  const historyLineOpts: ChartOptions<'line'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'bottom',
          labels: { boxWidth: 10, color: legendColor, font: { size: 11 } },
        },
        tooltip: {
          callbacks: {
            title: (items) => {
              const idx = items[0]?.dataIndex ?? 0;
              const snap = filteredSnapshots[idx];
              return snap ? formatFullDate(snap.date) : '';
            },
            label: (ctx) => {
              const val = Number(ctx.parsed.y || 0);
              return ` ${ctx.dataset.label}: ${formatMoney(val)}`;
            },
            afterBody: (items) => {
              const idx = items[0]?.dataIndex ?? 0;
              const snap = filteredSnapshots[idx];
              if (!snap) return '';
              return `\nSets: ${snap.totalSets} · Cost Basis: ${formatMoney(snap.totalCostBasis)}`;
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            color: tickColor,
            font: { size: 10.5 },
            maxTicksLimit: 7,
          },
        },
        y: {
          grid: { color: gridColor },
          ticks: {
            color: tickColor,
            callback: (v) => `$${Number(v).toLocaleString()}`,
            font: { size: 10.5 },
          },
        },
      },
    }),
    [filteredSnapshots, legendColor, tickColor, gridColor]
  );

  // 1. Theme Cost vs Market Value
  const themeBreakdown = useMemo(() => {
    const map: Record<string, { retail: number; cost: number; value: number; parts: number; count: number }> = {};
    for (const s of sets) {
      const t = s.theme || 'Other';
      if (!map[t]) map[t] = { retail: 0, cost: 0, value: 0, parts: 0, count: 0 };
      const qty = Math.max(1, s.quantity || 1);
      map[t].retail += (s.retailPrice || 0) * qty;
      map[t].cost += getSetCost(s, 'hybrid') || 0;
      map[t].value += getSetValue(s, valMode);
      map[t].parts += (s.partCount || 0) * qty;
      map[t].count += qty;
    }
    return Object.entries(map).sort((a, b) => b[1].value - a[1].value);
  }, [sets, valMode]);

  const themeBarData = useMemo(() => {
    const top = themeBreakdown.slice(0, 10);
    return {
      labels: top.map(([t]) => t),
      datasets: [
        {
          label: 'Cost Basis ($)',
          data: top.map(([, v]) => Math.round(v.cost)),
          backgroundColor: isDark ? 'rgba(161, 161, 170, 0.35)' : 'rgba(120, 113, 108, 0.35)',
          borderRadius: 6,
        },
        {
          label: valMode === 'sealed' ? 'Est. Sealed Value ($)' : 'Est. Built/Used Value ($)',
          data: top.map(([, v]) => Math.round(v.value)),
          backgroundColor: isDark ? '#EF3E3E' : '#D62828',
          borderRadius: 6,
        },
      ],
    };
  }, [themeBreakdown, valMode, isDark]);

  // 2. Value Share Doughnut
  const themeDoughnutData = useMemo(() => {
    const top7 = themeBreakdown.slice(0, 7);
    const otherVal = themeBreakdown.slice(7).reduce((acc, [, v]) => acc + v.value, 0);
    const labels = [...top7.map(([t]) => t), ...(otherVal > 0 ? ['Other Themes'] : [])];
    const values = [...top7.map(([, v]) => Math.round(v.value)), ...(otherVal > 0 ? [Math.round(otherVal)] : [])];
    const colors = [...top7.map(([t]) => getThemeColor(t)), ...(otherVal > 0 ? ['#71717A'] : [])];
    return {
      labels,
      datasets: [
        {
          data: values,
          backgroundColor: colors,
          borderColor: cardBorderBg,
          borderWidth: 2,
        },
      ],
    };
  }, [themeBreakdown, cardBorderBg]);

  // 3. Sets & Pieces by Release Year
  const yearStats = useMemo(() => {
    const map: Record<number, { count: number; parts: number; value: number }> = {};
    for (const s of sets) {
      if (!s.year) continue;
      if (!map[s.year]) map[s.year] = { count: 0, parts: 0, value: 0 };
      map[s.year].count += Math.max(1, s.quantity || 1);
      map[s.year].parts += (s.partCount || 0) * Math.max(1, s.quantity || 1);
      map[s.year].value += getSetValue(s, valMode);
    }
    return Object.entries(map)
      .map(([y, v]) => ({ year: Number(y), ...v }))
      .sort((a, b) => a.year - b.year);
  }, [sets, valMode]);

  const yearBarData = useMemo(
    () => ({
      labels: yearStats.map((y) => String(y.year)),
      datasets: [
        {
          label: 'Total Pieces',
          data: yearStats.map((y) => y.parts),
          backgroundColor: isDark ? '#4A90E2' : '#1D5FA7',
          borderRadius: 6,
          yAxisID: 'y',
        },
        {
          label: 'Sets Released',
          data: yearStats.map((y) => y.count),
          backgroundColor: isDark ? '#F5B82E' : '#E9A825',
          borderRadius: 6,
          yAxisID: 'y1',
        },
      ],
    }),
    [yearStats, isDark]
  );

  // 4. Value vs. Part Count Scatter
  const scatterData = useMemo(() => {
    const retiredPts = sets
      .filter((s) => s.retired && s.partCount > 0)
      .map((s) => ({ x: s.partCount, y: Math.round(getSetValue(s, valMode)), label: `${s.name} (${s.setNumber})` }));
    const activePts = sets
      .filter((s) => !s.retired && s.partCount > 0)
      .map((s) => ({ x: s.partCount, y: Math.round(getSetValue(s, valMode)), label: `${s.name} (${s.setNumber})` }));
    return {
      datasets: [
        {
          label: 'Retired Sets',
          data: retiredPts,
          backgroundColor: isDark ? 'rgba(239, 62, 62, 0.85)' : 'rgba(214, 40, 40, 0.78)',
          pointRadius: 5.5,
          pointHoverRadius: 7.5,
        },
        {
          label: 'Active Sets',
          data: activePts,
          backgroundColor: isDark ? 'rgba(74, 144, 226, 0.82)' : 'rgba(29, 95, 167, 0.72)',
          pointRadius: 5,
          pointHoverRadius: 7,
        },
      ],
    };
  }, [sets, valMode, isDark]);

  // 5. Spend by Purchase Year
  const purchaseTimeline = useMemo(() => {
    const map: Record<string, { spend: number; value: number; count: number }> = {};
    for (const s of sets) {
      const m = (s.purchaseDate || '').match(/^(\d{4})/);
      if (!m) continue;
      const yr = m[1];
      if (!map[yr]) map[yr] = { spend: 0, value: 0, count: 0 };
      map[yr].spend += getSetCost(s, 'hybrid') || 0;
      map[yr].value += getSetValue(s, valMode);
      map[yr].count += 1;
    }
    return Object.entries(map).sort((a, b) => a[0].localeCompare(b[0]));
  }, [sets, valMode]);

  const spendTimelineData = useMemo(
    () => ({
      labels: purchaseTimeline.map(([y]) => y),
      datasets: [
        {
          label: 'Est. Spend ($)',
          data: purchaseTimeline.map(([, v]) => Math.round(v.spend)),
          backgroundColor: isDark ? '#52525B' : '#27272A',
          borderRadius: 6,
        },
        {
          label: 'Current Worth ($)',
          data: purchaseTimeline.map(([, v]) => Math.round(v.value)),
          backgroundColor: isDark ? '#22C55E' : '#15803D',
          borderRadius: 6,
        },
      ],
    }),
    [purchaseTimeline, isDark]
  );

  // 6. Leaderboard
  const leaders = useMemo(() => {
    if (leaderMode === 'value') {
      return [...sets]
        .sort((a, b) => getSetValue(b, valMode) - getSetValue(a, valMode))
        .slice(0, 10);
    }
    if (leaderMode === 'parts') {
      return [...sets].sort((a, b) => (b.partCount || 0) - (a.partCount || 0)).slice(0, 10);
    }
    return [...sets]
      .filter((s) => s.retailPrice > 0)
      .sort(
        (a, b) =>
          (getSetRoi(b, valMode, 'retail').roiPct ?? -999) -
          (getSetRoi(a, valMode, 'retail').roiPct ?? -999)
      )
      .slice(0, 10);
  }, [sets, leaderMode, valMode]);

  // 7. Build Speed & Complexity
  const timedBuilds = useMemo(
    () =>
      sets
        .filter((s) => s.buildMinutes && s.buildMinutes > 0 && s.partCount > 0)
        .map((s) => ({
          set: s,
          hours: (s.buildMinutes || 0) / 60,
          pcsPerHour: Math.round(s.partCount / ((s.buildMinutes || 1) / 60)),
        }))
        .sort((a, b) => b.hours - a.hours),
    [sets]
  );

  const repetitivenessCounts = useMemo(() => {
    const order = ['None', 'Minor', 'Moderate', 'Severe'];
    const map: Record<string, number> = { None: 0, Minor: 0, Moderate: 0, Severe: 0 };
    for (const s of sets) {
      if (s.repetitiveness && map[s.repetitiveness] !== undefined) {
        map[s.repetitiveness] += 1;
      }
    }
    const total = Object.values(map).reduce((a, b) => a + b, 0);
    return { items: order.map((k) => ({ label: k, count: map[k] })), total };
  }, [sets]);

  const horizontalBarOpts: ChartOptions<'bar'> = {
    indexAxis: 'y',
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { position: 'bottom', labels: { boxWidth: 10, color: legendColor, font: { size: 11 } } },
    },
    scales: {
      x: {
        grid: { color: gridColor },
        ticks: { color: tickColor, callback: (v) => `$${Number(v).toLocaleString()}`, font: { size: 11 } },
      },
      y: { grid: { display: false }, ticks: { color: tickColor, font: { size: 11 } } },
    },
  };

  const dualAxisOpts: ChartOptions<'bar'> = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { position: 'bottom', labels: { boxWidth: 10, color: legendColor, font: { size: 11 } } },
    },
    scales: {
      x: { grid: { display: false }, ticks: { color: tickColor, font: { size: 10.5 } } },
      y: {
        position: 'left',
        grid: { color: gridColor },
        ticks: { color: tickColor, callback: (v) => `${Math.round(Number(v) / 1000)}k`, font: { size: 10.5 } },
      },
      y1: {
        position: 'right',
        grid: { drawOnChartArea: false },
        ticks: { color: tickColor, precision: 0, font: { size: 10.5 } },
      },
    },
  };

  const scatterOpts: ChartOptions<'scatter'> = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { position: 'bottom', labels: { boxWidth: 10, color: legendColor, font: { size: 11 } } },
      tooltip: {
        callbacks: {
          label: (ctx) => {
            const raw = ctx.raw as { x: number; y: number; label: string };
            const cpp = raw.x > 0 ? ((raw.y / raw.x) * 100).toFixed(1) : '0';
            return `${raw.label}: ${raw.x.toLocaleString()} pcs · $${raw.y} (${cpp}¢/pc)`;
          },
        },
      },
    },
    scales: {
      x: {
        title: { display: true, text: 'Piece Count', color: tickColor, font: { size: 11 } },
        grid: { color: gridColor },
        ticks: { color: tickColor, font: { size: 10.5 } },
      },
      y: {
        title: { display: true, text: 'Est. Value ($)', color: tickColor, font: { size: 11 } },
        grid: { color: gridColor },
        ticks: { color: tickColor, callback: (v) => `$${v}`, font: { size: 10.5 } },
      },
    },
  };

  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 14,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: '-0.025em' }}>
            Collection Analytics
          </h1>
          <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
            Interactive charts across all {sets.length} LEGO sets
          </div>
        </div>
        <div className="segmented light">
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

      <div className="chart-grid">
        {/* 0. Daily Historical Portfolio Value (Built/Used & New/Sealed) */}
        <section className="chart-card wide">
          <div className="chart-card-head" style={{ flexWrap: 'wrap' }}>
            <div>
              <h2 className="chart-title">Portfolio Value Over Time</h2>
              <p className="chart-subtitle">
                Daily end-of-day snapshots — Built/Used vs. New/Sealed
              </p>
            </div>
            <div className="segmented light" role="group" aria-label="History timeframe">
              {(
                [
                  ['7d', '7D'],
                  ['30d', '30D'],
                  ['90d', '90D'],
                  ['1y', '1Y'],
                  ['all', 'All'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={historyRange === key ? 'active' : ''}
                  onClick={() => setHistoryRange(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {historySummary && (
            <div className="history-kpi-row">
              <div className="history-kpi-box">
                <div className="history-kpi-top">
                  <span className="history-dot used" />
                  <span>Built / Used</span>
                </div>
                <div className="history-kpi-val mono">
                  {formatMoney(historySummary.latest.totalValueUsed)}
                </div>
                <div
                  className={`history-kpi-delta mono ${
                    historySummary.hasRangeDelta
                      ? historySummary.usedDelta >= 0
                        ? 'up'
                        : 'down'
                      : ''
                  }`}
                >
                  {historySummary.hasRangeDelta
                    ? `${historySummary.usedDelta >= 0 ? '+' : ''}${formatMoney(historySummary.usedDelta)} (${historySummary.usedDeltaPct >= 0 ? '+' : ''}${historySummary.usedDeltaPct.toFixed(1)}%)`
                    : `Baseline · ${formatShortDate(historySummary.latest.date)}`}
                </div>
              </div>

              <div className="history-kpi-box">
                <div className="history-kpi-top">
                  <span className="history-dot sealed" />
                  <span>New / Sealed</span>
                </div>
                <div className="history-kpi-val mono">
                  {formatMoney(historySummary.latest.totalValueSealed)}
                </div>
                <div
                  className={`history-kpi-delta mono ${
                    historySummary.hasRangeDelta
                      ? historySummary.sealedDelta >= 0
                        ? 'up'
                        : 'down'
                      : ''
                  }`}
                >
                  {historySummary.hasRangeDelta
                    ? `${historySummary.sealedDelta >= 0 ? '+' : ''}${formatMoney(historySummary.sealedDelta)} (${historySummary.sealedDeltaPct >= 0 ? '+' : ''}${historySummary.sealedDeltaPct.toFixed(1)}%)`
                    : `Baseline · ${formatShortDate(historySummary.latest.date)}`}
                </div>
              </div>
            </div>
          )}

          <div className="chart-wrap">
            <Line data={historyLineData} options={historyLineOpts} />
          </div>

          <div className="history-caption">
            <span className="mono">
              {filteredSnapshots.length}{' '}
              {filteredSnapshots.length === 1 ? 'daily snapshot' : 'daily snapshots'}
            </span>
            <span>Auto-saved nightly at 11:55 PM PT</span>
          </div>
        </section>

        {/* 1. Theme Cost vs Market Value */}
        <section className="chart-card wide">
          <div className="chart-card-head">
            <div>
              <h2 className="chart-title">Cost Basis vs. Market Value by Theme</h2>
              <p className="chart-subtitle">Top 10 themes ranked by estimated collection worth</p>
            </div>
          </div>
          <div className="chart-wrap tall">
            <Bar data={themeBarData} options={horizontalBarOpts} />
          </div>
        </section>

        {/* 2. Sets & Pieces by Release Year */}
        <section className="chart-card">
          <div className="chart-card-head">
            <div>
              <h2 className="chart-title">Pieces & Sets by Release Year</h2>
              <p className="chart-subtitle">Bricks owned (blue) vs. set count (gold)</p>
            </div>
          </div>
          <div className="chart-wrap">
            <Bar data={yearBarData} options={dualAxisOpts} />
          </div>
        </section>

        {/* 3. Value Share Doughnut */}
        <section className="chart-card">
          <div className="chart-card-head">
            <div>
              <h2 className="chart-title">Portfolio Value Share</h2>
              <p className="chart-subtitle">Breakdown across major LEGO themes</p>
            </div>
          </div>
          <div className="chart-wrap">
            <Doughnut
              data={themeDoughnutData}
              options={{
                responsive: true,
                maintainAspectRatio: false,
                cutout: '62%',
                plugins: {
                  legend: { position: 'right', labels: { boxWidth: 10, color: legendColor, font: { size: 11 } } },
                },
              }}
            />
          </div>
        </section>

        {/* 4. Value vs Part Count Scatter */}
        <section className="chart-card wide">
          <div className="chart-card-head">
            <div>
              <h2 className="chart-title">Market Value vs. Piece Count</h2>
              <p className="chart-subtitle">
                Tap any dot to inspect value-per-piece efficiency (retired in red, active in blue)
              </p>
            </div>
          </div>
          <div className="chart-wrap">
            <Scatter data={scatterData} options={scatterOpts} />
          </div>
        </section>

        {/* 5. Spend & Value by Purchase Year */}
        {purchaseTimeline.length > 0 && (
          <section className="chart-card">
            <div className="chart-card-head">
              <div>
                <h2 className="chart-title">Spend vs. Worth by Purchase Year</h2>
                <p className="chart-subtitle">Sets with recorded purchase dates</p>
              </div>
            </div>
            <div className="chart-wrap">
              <Bar
                data={spendTimelineData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: {
                    legend: { position: 'bottom', labels: { boxWidth: 10, color: legendColor, font: { size: 11 } } },
                  },
                  scales: {
                    x: { grid: { display: false }, ticks: { color: tickColor } },
                    y: {
                      grid: { color: gridColor },
                      ticks: { color: tickColor, callback: (v) => `$${Number(v).toLocaleString()}`, font: { size: 10.5 } },
                    },
                  },
                }}
              />
            </div>
          </section>
        )}

        {/* 6. Build Time & Repetitiveness */}
        <section className="chart-card">
          <div className="chart-card-head">
            <div>
              <h2 className="chart-title">Build Pace & Repetitiveness</h2>
              <p className="chart-subtitle">Logged build durations and build feel ratings</p>
            </div>
          </div>

          {timedBuilds.length > 0 && (
            <div className="leader-list" style={{ marginBottom: 16 }}>
              {timedBuilds.map(({ set, hours, pcsPerHour }) => (
                <div key={set.id} className="leader-row" onClick={() => onSelectSet(set)}>
                  <div className="leader-info">
                    <div className="leader-name">{set.name}</div>
                    <div className="leader-meta mono">
                      {formatNumber(set.partCount)} pcs · {set.buildTime}
                    </div>
                  </div>
                  <div className="leader-stat mono" style={{ color: 'var(--brick-blue)' }}>
                    {pcsPerHour} pcs/hr
                    <div style={{ fontSize: 10.5, color: 'var(--ink-tertiary)', fontWeight: 600 }}>
                      {hours.toFixed(1)}h
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {repetitivenessCounts.total > 0 && (
            <div className="bar-list">
              {repetitivenessCounts.items.map((item) => {
                const pct = (item.count / repetitivenessCounts.total) * 100;
                const col =
                  item.label === 'None'
                    ? '#15803D'
                    : item.label === 'Minor'
                      ? '#1D5FA7'
                      : item.label === 'Moderate'
                        ? '#D99100'
                        : '#D62828';
                return (
                  <div key={item.label}>
                    <div className="bar-item-top">
                      <span>{item.label} Repetitiveness</span>
                      <span className="mono">{item.count} sets</span>
                    </div>
                    <div className="bar-track">
                      <div className="bar-fill" style={{ width: `${pct}%`, background: col }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 7. Top 10 Leaderboards */}
        <section className="chart-card wide">
          <div className="chart-card-head" style={{ flexWrap: 'wrap' }}>
            <div>
              <h2 className="chart-title">Collection Leaderboards</h2>
              <p className="chart-subtitle">Tap any set to open full valuation & build sheet</p>
            </div>
            <div className="segmented light">
              <button
                type="button"
                className={leaderMode === 'value' ? 'active' : ''}
                onClick={() => setLeaderMode('value')}
              >
                Top Value
              </button>
              <button
                type="button"
                className={leaderMode === 'roi' ? 'active' : ''}
                onClick={() => setLeaderMode('roi')}
              >
                Best ROI
              </button>
              <button
                type="button"
                className={leaderMode === 'parts' ? 'active' : ''}
                onClick={() => setLeaderMode('parts')}
              >
                Most Pieces
              </button>
            </div>
          </div>

          <div className="leader-list">
            {leaders.map((s, idx) => {
              const val = getSetValue(s, valMode);
              const { roiPct } = getSetRoi(s, valMode, leaderMode === 'roi' ? 'retail' : costMode);
              return (
                <div
                  key={s.id}
                  className="leader-row"
                  onClick={() => onSelectSet(s)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => e.key === 'Enter' && onSelectSet(s)}
                >
                  <div className={`leader-rank mono ${idx < 3 ? 'top' : ''}`}>{idx + 1}</div>
                  <div className="leader-info">
                    <div className="leader-name">{s.name}</div>
                    <div className="leader-meta mono">
                      {s.setNumber} · {s.theme} · {s.year} · {formatNumber(s.partCount)} pcs
                    </div>
                  </div>
                  <div className="leader-stat mono">
                    {leaderMode === 'parts' ? (
                      <span>{formatNumber(s.partCount)} pcs</span>
                    ) : leaderMode === 'roi' ? (
                      <span style={{ color: (roiPct ?? 0) >= 0 ? 'var(--gain)' : 'var(--loss)' }}>
                        {(roiPct ?? 0) >= 0 ? '+' : ''}
                        {Math.round(roiPct ?? 0)}%
                      </span>
                    ) : (
                      <span>{formatMoney(val)}</span>
                    )}
                    <div style={{ fontSize: 10.5, color: 'var(--ink-tertiary)', fontWeight: 600 }}>
                      {leaderMode === 'roi'
                        ? `${formatMoney(s.retailPrice)} → ${formatMoney(val)}`
                        : formatMoney(val)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
