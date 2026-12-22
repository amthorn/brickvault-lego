import React, { useEffect, useMemo, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Gift,
  Heart,
  Loader2,
  Moon,
  Package,
  Search,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { db } from '../firebase';
import {
  PublicShareDoc,
  SharedSetSummary,
  SharedWishlistSummary,
  WishlistPriority,
} from '../types';
import { formatMoney, formatMoneyExact, formatNumber, getThemeColor } from '../utils/stats';

interface SharedShowcaseViewProps {
  shareId: string;
  isDark: boolean;
  onToggleDark: () => void;
}

const PRIORITY_META: Record<WishlistPriority, { label: string; cls: string }> = {
  must_have: { label: 'Must Have', cls: 'priority-must' },
  high: { label: 'High Priority', cls: 'priority-high' },
  nice_to_have: { label: 'Nice to Have', cls: 'priority-nice' },
};

function normalizeSetKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/-\d+$/, '');
}

export const SharedShowcaseView: React.FC<SharedShowcaseViewProps> = ({
  shareId,
  isDark,
  onToggleDark,
}) => {
  const [loading, setLoading] = useState(true);
  const [shareDoc, setShareDoc] = useState<PublicShareDoc | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [activeSection, setActiveSection] = useState<'wishlist' | 'collection'>('wishlist');
  const [queryText, setQueryText] = useState('');
  const [themeFilter, setThemeFilter] = useState('all');

  useEffect(() => {
    let active = true;
    const loadShare = async () => {
      setLoading(true);
      setNotFound(false);
      try {
        const snap = await getDoc(doc(db, 'public_shares', shareId));
        if (!active) return;
        if (!snap.exists()) {
          setNotFound(true);
          setShareDoc(null);
        } else {
          const data = snap.data() as PublicShareDoc;
          setShareDoc(data);
          // Default to wishlist if included & non-empty, else collection
          let parsedWishCount = 0;
          try {
            const parsedW = JSON.parse(data.wishlistJson || '[]');
            parsedWishCount = Array.isArray(parsedW) ? parsedW.length : 0;
          } catch {
            parsedWishCount = 0;
          }
          if (data.includeWishlist && (parsedWishCount > 0 || !data.includeCollection)) {
            setActiveSection('wishlist');
          } else {
            setActiveSection('collection');
          }
        }
      } catch {
        if (active) setNotFound(true);
      } finally {
        if (active) setLoading(false);
      }
    };
    void loadShare();
    return () => {
      active = false;
    };
  }, [shareId]);

  const sets: SharedSetSummary[] = useMemo(() => {
    if (!shareDoc?.includeCollection) return [];
    try {
      const parsed = JSON.parse(shareDoc.setsJson || '[]');
      return Array.isArray(parsed) ? (parsed as SharedSetSummary[]) : [];
    } catch {
      return [];
    }
  }, [shareDoc]);

  const wishlist: SharedWishlistSummary[] = useMemo(() => {
    if (!shareDoc?.includeWishlist) return [];
    try {
      const parsed = JSON.parse(shareDoc.wishlistJson || '[]');
      return Array.isArray(parsed) ? (parsed as SharedWishlistSummary[]) : [];
    } catch {
      return [];
    }
  }, [shareDoc]);

  const duplicateCheck = useMemo(() => {
    const q = queryText.trim();
    if (q.length < 2) return null;
    const qLower = q.toLowerCase();
    const qKey = normalizeSetKey(q);

    const ownedMatches = sets.filter(
      (s) =>
        normalizeSetKey(s.setNumber) === qKey ||
        s.setNumber.toLowerCase().includes(qLower) ||
        s.name.toLowerCase().includes(qLower)
    );
    const wishMatches = wishlist.filter(
      (w) =>
        normalizeSetKey(w.setNumber) === qKey ||
        w.setNumber.toLowerCase().includes(qLower) ||
        w.name.toLowerCase().includes(qLower)
    );
    return { ownedMatches, wishMatches };
  }, [queryText, sets, wishlist]);

  const themes = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const s of sets) {
      counts[s.theme] = (counts[s.theme] || 0) + 1;
    }
    return Object.entries(counts).sort((a, b) => b[1] - a[1]);
  }, [sets]);

  const filteredSets = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    return sets.filter((s) => {
      if (themeFilter !== 'all' && s.theme !== themeFilter) return false;
      if (!q) return true;
      return `${s.setNumber} ${s.name} ${s.theme} ${s.year}`.toLowerCase().includes(q);
    });
  }, [sets, themeFilter, queryText]);

  const filteredWishlist = useMemo(() => {
    const q = queryText.trim().toLowerCase();
    if (!q) return wishlist;
    return wishlist.filter((w) =>
      `${w.setNumber} ${w.name} ${w.theme} ${w.notes}`.toLowerCase().includes(q)
    );
  }, [wishlist, queryText]);

  return (
    <div className="app-shell">
      <header className="top-bar">
        <div className="top-bar-inner">
          <div className="brand-lockup">
            <img src="/apple-touch-icon.png" alt="BrickVault" className="brand-icon" />
            <div>
              <div className="brand-title">BrickVault</div>
              <div className="brand-sub mono">SHARED SHOWCASE · READ ONLY</div>
            </div>
          </div>

          <div className="top-actions">
            <button
              type="button"
              className="scan-btn-sm"
              aria-label="Toggle dark mode"
              onClick={onToggleDark}
            >
              {isDark ? <Sun size={15} /> : <Moon size={15} />}
            </button>
            <a
              href={window.location.origin}
              className="auth-chip"
              style={{ textDecoration: 'none' }}
            >
              Open App
            </a>
          </div>
        </div>
      </header>

      <main className="main-content" style={{ paddingBottom: 40 }}>
        {loading ? (
          <div className="chart-card" style={{ textAlign: 'center', padding: 42 }}>
            <Loader2 size={28} className="spin" color="var(--brick-red)" style={{ marginBottom: 10 }} />
            <div style={{ fontWeight: 700 }}>Loading shared LEGO showcase...</div>
          </div>
        ) : notFound || !shareDoc ? (
          <div className="chart-card" style={{ textAlign: 'center', padding: 38 }}>
            <AlertCircle size={34} color="var(--brick-red)" style={{ marginBottom: 10 }} />
            <h1 style={{ margin: '0 0 6px', fontSize: 19, fontWeight: 800 }}>
              Showcase Link Unavailable
            </h1>
            <p style={{ margin: '0 0 16px', fontSize: 13.5, color: 'var(--ink-secondary)' }}>
              This shared link may have been revoked or mistyped. Ask the collector for a fresh BrickVault share link.
            </p>
            <a href={window.location.origin} className="btn-primary" style={{ textDecoration: 'none' }}>
              Go to BrickVault
            </a>
          </div>
        ) : (
          <div className="form-grid" style={{ gap: 14 }}>
            {/* Collector Showcase Hero */}
            <section className="coming-hero">
              <div className="coming-hero-top">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div className="coming-hero-icon">
                    <Gift size={20} />
                  </div>
                  <div>
                    <h1 style={{ margin: 0, fontSize: 21, fontWeight: 800, letterSpacing: '-0.025em' }}>
                      {shareDoc.title}
                    </h1>
                    <div style={{ fontSize: 12, opacity: 0.8 }}>
                      Updated{' '}
                      {new Date(shareDoc.updatedAt).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </div>
                  </div>
                </div>
                <span className="coming-window-pill mono">Read-Only</span>
              </div>

              <div className="coming-kpi-row">
                {shareDoc.includeCollection && (
                  <>
                    <div className="coming-kpi">
                      <div className="coming-kpi-label">Owned Sets</div>
                      <div className="coming-kpi-val mono">{formatNumber(shareDoc.totalSets)}</div>
                      <div className="coming-kpi-sub">{sets.length} unique</div>
                    </div>
                    <div className="coming-kpi">
                      <div className="coming-kpi-label">Total Pieces</div>
                      <div className="coming-kpi-val mono">{formatNumber(shareDoc.totalPieces)}</div>
                      <div className="coming-kpi-sub">Bricks logged</div>
                    </div>
                  </>
                )}
                {shareDoc.includeWishlist && (
                  <div className="coming-kpi">
                    <div className="coming-kpi-label">Gift Wishlist</div>
                    <div className="coming-kpi-val mono">{wishlist.length}</div>
                    <div className="coming-kpi-sub">
                      {wishlist.filter((w) => w.priority === 'must_have').length} Must Have
                    </div>
                  </div>
                )}
                {shareDoc.showPrices && shareDoc.totalValueUsed !== null && (
                  <div className="coming-kpi">
                    <div className="coming-kpi-label">Est. Value</div>
                    <div className="coming-kpi-val mono">{formatMoney(shareDoc.totalValueUsed)}</div>
                    <div className="coming-kpi-sub">Built / Complete</div>
                  </div>
                )}
              </div>
            </section>

            {/* Instant Gift Duplicate Checker */}
            <section className="chart-card" style={{ padding: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 8 }}>
                <Sparkles size={15} color="var(--brick-gold)" />
                <strong style={{ fontSize: 13.5 }}>Quick Gift Checker</strong>
                <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                  — avoid buying duplicates
                </span>
              </div>
              <div className="search-box">
                <Search size={16} />
                <input
                  type="search"
                  className="search-input"
                  placeholder="Type a LEGO set # or name (e.g. 75192, Concorde)..."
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

              {duplicateCheck && (
                <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {duplicateCheck.ownedMatches.length > 0 ? (
                    <div className="share-check-pill owned">
                      <CheckCircle2 size={15} />
                      <span>
                        <strong>Already owned!</strong> Matches {duplicateCheck.ownedMatches.length}{' '}
                        {duplicateCheck.ownedMatches.length === 1 ? 'set' : 'sets'} in collection (
                        {duplicateCheck.ownedMatches
                          .slice(0, 2)
                          .map((m) => `#${m.setNumber} ${m.name}`)
                          .join(', ')}
                        ).
                      </span>
                    </div>
                  ) : shareDoc.includeCollection ? (
                    <div className="share-check-pill safe">
                      <Gift size={15} />
                      <span>
                        <strong>Not in their collection yet!</strong> Safe gift idea for &ldquo;{queryText.trim()}&rdquo;.
                      </span>
                    </div>
                  ) : null}

                  {duplicateCheck.wishMatches.length > 0 && (
                    <div className="share-check-pill wish">
                      <Heart size={15} />
                      <span>
                        <strong>On their Gift Wishlist!</strong> ({duplicateCheck.wishMatches[0].name})
                      </span>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Section Switcher */}
            {shareDoc.includeCollection && shareDoc.includeWishlist && (
              <div className="subtab-bar" role="tablist" aria-label="Showcase sections">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeSection === 'wishlist'}
                  className={`subtab-btn ${activeSection === 'wishlist' ? 'active' : ''}`}
                  onClick={() => setActiveSection('wishlist')}
                >
                  <Heart size={14} /> Gift Wishlist ({wishlist.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeSection === 'collection'}
                  className={`subtab-btn ${activeSection === 'collection' ? 'active' : ''}`}
                  onClick={() => setActiveSection('collection')}
                >
                  <Package size={14} /> Owned Sets ({sets.length})
                </button>
              </div>
            )}

            {/* Gift Wishlist Tab */}
            {activeSection === 'wishlist' && shareDoc.includeWishlist && (
              <div>
                {filteredWishlist.length === 0 ? (
                  <div className="chart-card" style={{ textAlign: 'center', padding: 34 }}>
                    <Heart size={32} color="var(--ink-tertiary)" style={{ marginBottom: 8 }} />
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>
                      {wishlist.length === 0 ? 'No wishlist sets added yet' : 'No matching wishlist sets'}
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
                      {shareDoc.includeCollection
                        ? 'Switch to Owned Sets to browse their collection and avoid duplicate gifts.'
                        : 'Check back soon for gift ideas!'}
                    </div>
                  </div>
                ) : (
                  <div className="coming-grid">
                    {filteredWishlist.map((w) => {
                      const pMeta = PRIORITY_META[w.priority] || PRIORITY_META.high;
                      return (
                        <article key={w.setNumber} className="coming-card">
                          <div className="coming-card-main">
                            <div className="coming-thumb-wrap">
                              {w.imageUrl ? (
                                <img src={w.imageUrl} alt={w.name} className="coming-thumb" loading="lazy" />
                              ) : (
                                <Package size={26} color="var(--ink-tertiary)" />
                              )}
                            </div>
                            <div className="coming-card-body">
                              <div className="set-row-top">
                                <span className="set-num-tag mono">#{w.setNumber}</span>
                                <span
                                  className="theme-dot"
                                  style={{ background: getThemeColor(w.theme) }}
                                />
                                <span className="set-theme-txt">{w.theme}</span>
                                <span className={`mini-badge ${pMeta.cls}`}>{pMeta.label}</span>
                              </div>
                              <h2 className="coming-card-title">{w.name}</h2>
                              <div className="coming-card-specs mono">
                                <span>{w.year}</span>
                                {w.partCount > 0 && (
                                  <>
                                    <span>·</span>
                                    <span>{formatNumber(w.partCount)} pcs</span>
                                  </>
                                )}
                              </div>
                              {w.notes && <p className="coming-card-note">{w.notes}</p>}
                            </div>
                            {w.retailPrice > 0 && (
                              <div className="coming-card-price-col">
                                <div className="coming-price mono">{formatMoneyExact(w.retailPrice)}</div>
                                <div className="coming-msrp-label">MSRP</div>
                              </div>
                            )}
                          </div>
                          {w.legoUrl && (
                            <div className="coming-card-actions">
                              <a
                                href={w.legoUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="btn-primary coming-action-btn"
                                style={{ textDecoration: 'none' }}
                              >
                                View on LEGO.com <ExternalLink size={13} />
                              </a>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Owned Collection Tab */}
            {activeSection === 'collection' && shareDoc.includeCollection && (
              <div>
                {themes.length > 1 && (
                  <div className="pill-strip" style={{ marginBottom: 10 }}>
                    <button
                      type="button"
                      className={`filter-pill ${themeFilter === 'all' ? 'active' : ''}`}
                      onClick={() => setThemeFilter('all')}
                    >
                      All Themes ({sets.length})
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

                {filteredSets.length === 0 ? (
                  <div className="chart-card" style={{ textAlign: 'center', padding: 34 }}>
                    <Package size={32} color="var(--ink-tertiary)" style={{ marginBottom: 8 }} />
                    <div style={{ fontWeight: 700 }}>No matching sets in collection</div>
                  </div>
                ) : (
                  <div className="set-grid">
                    {filteredSets.map((s) => (
                      <div key={s.setNumber} className="set-row-card" style={{ cursor: 'default' }}>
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
                          </div>
                          <h3 className="set-row-name">{s.name}</h3>
                          <div className="set-row-meta mono">
                            <span>{s.year}</span>
                            <span>{formatNumber(s.partCount)} pcs</span>
                          </div>
                        </div>
                        {shareDoc.showPrices && (
                          <div className="set-row-prices">
                            <div className="set-price-main mono">
                              {formatMoney(s.marketValueUsed || s.retailPrice || 0)}
                            </div>
                            <div className="set-price-paid mono">
                              MSRP {formatMoney(s.retailPrice || 0)}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
