import React, { useState } from 'react';
import {
  Check,
  ExternalLink,
  Heart,
  Loader2,
  Package,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { LegoSet, UpcomingLegoSet, WishlistItem, WishlistPriority } from '../types';
import { formatMoneyExact, formatNumber, getThemeColor } from '../utils/stats';

interface WishlistSectionProps {
  wishlist: WishlistItem[];
  ownedSets: LegoSet[];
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
  onMoveToVault: (upcomingPrefill: UpcomingLegoSet, wishlistItem: WishlistItem) => void;
  onToast: (msg: string) => void;
}

const PRIORITY_META: Record<WishlistPriority, { label: string; cls: string }> = {
  must_have: { label: 'Must Have', cls: 'priority-must' },
  high: { label: 'High Priority', cls: 'priority-high' },
  nice_to_have: { label: 'Nice to Have', cls: 'priority-nice' },
};

function normalizeSetKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/-\d+$/, '');
}

export const WishlistSection: React.FC<WishlistSectionProps> = ({
  wishlist,
  ownedSets,
  onSaveWishlistItem,
  onDeleteWishlistItem,
  onMoveToVault,
  onToast,
}) => {
  const [showAdd, setShowAdd] = useState(false);
  const [setNumber, setSetNumber] = useState('');
  const [name, setName] = useState('');
  const [theme, setTheme] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [partCount, setPartCount] = useState('');
  const [retailPrice, setRetailPrice] = useState('');
  const [priority, setPriority] = useState<WishlistPriority>('must_have');
  const [notes, setNotes] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [legoUrl, setLegoUrl] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [saving, setSaving] = useState(false);

  const ownedKeys = new Set(ownedSets.map((s) => normalizeSetKey(s.setNumber)));

  const handleLookup = async () => {
    const trimmed = setNumber.trim();
    if (!trimmed) return;
    setLookingUp(true);
    try {
      const resp = await fetch(`/api/resolve-scan?code=${encodeURIComponent(trimmed)}`);
      if (resp.ok) {
        const data = await resp.json();
        if (data?.metadata) {
          const m = data.metadata;
          setSetNumber(m.setNumber || trimmed);
          if (m.name) setName(m.name);
          if (m.theme) setTheme(m.theme);
          if (m.year) setYear(String(m.year));
          if (m.partCount) setPartCount(String(m.partCount));
          if (m.retailPrice) setRetailPrice(String(m.retailPrice));
          if (m.imageUrl) setImageUrl(m.imageUrl);
          if (m.setUrl) setLegoUrl(m.setUrl);
          onToast(`Loaded ${m.name || trimmed}`);
        } else {
          onToast('No catalog match found — enter details manually');
        }
      }
    } catch {
      onToast('Offline or lookup unavailable — enter details manually');
    } finally {
      setLookingUp(false);
    }
  };

  const resetForm = () => {
    setSetNumber('');
    setName('');
    setTheme('');
    setYear(String(new Date().getFullYear()));
    setPartCount('');
    setRetailPrice('');
    setPriority('must_have');
    setNotes('');
    setImageUrl('');
    setLegoUrl('');
    setShowAdd(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setNumber.trim() || !name.trim()) return;
    setSaving(true);
    try {
      const ok = await onSaveWishlistItem({
        setNumber: setNumber.trim(),
        name: name.trim(),
        theme: theme.trim() || 'Other',
        year: Number(year) || new Date().getFullYear(),
        partCount: Number(partCount) || 0,
        retailPrice: Number(retailPrice) || 0,
        priority,
        notes: notes.trim(),
        imageUrl: imageUrl.trim(),
        legoUrl: legoUrl.trim(),
      });
      if (ok) {
        onToast(`Added ${name.trim()} to Gift Wishlist`);
        resetForm();
      }
    } finally {
      setSaving(false);
    }
  };

  const totalWishlistMsrp = wishlist.reduce((sum, w) => sum + (w.retailPrice || 0), 0);

  return (
    <div className="form-grid" style={{ gap: 12 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          <strong className="mono">{wishlist.length}</strong> wishlist{' '}
          {wishlist.length === 1 ? 'set' : 'sets'}
          {totalWishlistMsrp > 0 && (
            <>
              {' '}
              · <span className="mono">{formatMoneyExact(totalWishlistMsrp)}</span> MSRP
            </>
          )}
        </div>
        <button
          type="button"
          className="btn-primary"
          style={{ padding: '8px 13px', fontSize: 12.5 }}
          onClick={() => setShowAdd((v) => !v)}
        >
          <Plus size={14} /> {showAdd ? 'Close Form' : 'Add to Wishlist'}
        </button>
      </div>

      {showAdd && (
        <form className="chart-card form-grid" onSubmit={handleSubmit}>
          <div style={{ fontWeight: 800, fontSize: 14.5 }}>Add Set to Gift Wishlist</div>

          <div className="field">
            <label htmlFor="wish-set-num">Set Number *</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                id="wish-set-num"
                type="text"
                placeholder="e.g. 10318 or 75192"
                value={setNumber}
                onChange={(e) => setSetNumber(e.target.value)}
                required
              />
              <button
                type="button"
                className="btn-secondary"
                style={{ whiteSpace: 'nowrap', padding: '0 13px' }}
                disabled={!setNumber.trim() || lookingUp}
                onClick={handleLookup}
              >
                {lookingUp ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
                Auto-fill
              </button>
            </div>
          </div>

          <div className="field">
            <label htmlFor="wish-name">Set Name *</label>
            <input
              id="wish-name"
              type="text"
              placeholder="e.g. Concorde"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>

          <div className="form-row-2">
            <div className="field">
              <label htmlFor="wish-theme">Theme</label>
              <input
                id="wish-theme"
                type="text"
                placeholder="Icons, Star Wars..."
                value={theme}
                onChange={(e) => setTheme(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="wish-priority">Gift Priority</label>
              <select
                id="wish-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as WishlistPriority)}
              >
                <option value="must_have">Must Have</option>
                <option value="high">High Priority</option>
                <option value="nice_to_have">Nice to Have</option>
              </select>
            </div>
          </div>

          <div className="form-row-2">
            <div className="field">
              <label htmlFor="wish-msrp">Retail Price ($)</label>
              <input
                id="wish-msrp"
                type="number"
                step="0.01"
                min="0"
                placeholder="199.99"
                value={retailPrice}
                onChange={(e) => setRetailPrice(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="wish-parts">Pieces</label>
              <input
                id="wish-parts"
                type="number"
                min="0"
                placeholder="2083"
                value={partCount}
                onChange={(e) => setPartCount(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="wish-notes">Gift Note (shown on shared link)</label>
            <input
              id="wish-notes"
              type="text"
              placeholder="e.g. Dream display set for living room shelf!"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn-primary" disabled={saving} style={{ flex: 1 }}>
              {saving ? 'Saving...' : 'Save to Wishlist'}
            </button>
            <button type="button" className="btn-secondary" onClick={resetForm}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {wishlist.length === 0 ? (
        <div className="chart-card" style={{ textAlign: 'center', padding: 34 }}>
          <Heart size={34} color="var(--brick-red)" style={{ marginBottom: 8, opacity: 0.7 }} />
          <div style={{ fontWeight: 700, marginBottom: 4 }}>Your Gift Wishlist is empty</div>
          <div style={{ fontSize: 13, color: 'var(--ink-secondary)', maxWidth: 340, margin: '0 auto' }}>
            Tap the heart button on any set in Coming Soon or add one above. Share your wishlist link from Settings so family and friends know what to get you!
          </div>
        </div>
      ) : (
        <div className="coming-grid">
          {wishlist.map((item) => {
            const pMeta = PRIORITY_META[item.priority] || PRIORITY_META.high;
            const alreadyOwned = ownedKeys.has(normalizeSetKey(item.setNumber));

            return (
              <article key={item.id} className="coming-card">
                <div className="coming-card-main">
                  <div className="coming-thumb-wrap">
                    {item.imageUrl ? (
                      <img src={item.imageUrl} alt={item.name} className="coming-thumb" loading="lazy" />
                    ) : (
                      <Package size={26} color="var(--ink-tertiary)" />
                    )}
                  </div>

                  <div className="coming-card-body">
                    <div className="set-row-top">
                      <span className="set-num-tag mono">#{item.setNumber}</span>
                      <span
                        className="theme-dot"
                        style={{ background: getThemeColor(item.theme) }}
                      />
                      <span className="set-theme-txt">{item.theme}</span>
                      <span className={`mini-badge ${pMeta.cls}`}>{pMeta.label}</span>
                    </div>
                    <h3 className="coming-card-title">{item.name}</h3>
                    <div className="coming-card-specs mono">
                      <span>{item.year}</span>
                      {item.partCount > 0 && (
                        <>
                          <span>·</span>
                          <span>{formatNumber(item.partCount)} pcs</span>
                        </>
                      )}
                    </div>
                    {item.notes && <p className="coming-card-note">{item.notes}</p>}
                  </div>

                  {item.retailPrice > 0 && (
                    <div className="coming-card-price-col">
                      <div className="coming-price mono">{formatMoneyExact(item.retailPrice)}</div>
                      <div className="coming-msrp-label">MSRP</div>
                    </div>
                  )}
                </div>

                <div className="coming-card-actions">
                  {item.legoUrl && (
                    <a
                      href={item.legoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-secondary coming-action-btn"
                      style={{ textDecoration: 'none' }}
                    >
                      LEGO.com <ExternalLink size={13} />
                    </a>
                  )}

                  {alreadyOwned ? (
                    <span className="coming-in-vault-pill">
                      <Check size={14} /> Already Owned
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="btn-primary coming-action-btn"
                      onClick={() =>
                        onMoveToVault(
                          {
                            setNumber: item.setNumber,
                            name: item.name,
                            theme: item.theme,
                            releaseDate: `${item.year}-01-01`,
                            retailPrice: item.retailPrice,
                            partCount: item.partCount,
                            ageRating: '',
                            minAge: 12,
                            status: 'coming_soon',
                            notes: item.notes,
                            imageUrl: item.imageUrl,
                            legoUrl: item.legoUrl,
                          },
                          item
                        )
                      }
                    >
                      <Plus size={14} /> Move to Vault
                    </button>
                  )}

                  <button
                    type="button"
                    className="btn-danger"
                    style={{ padding: '8px 10px' }}
                    aria-label={`Remove ${item.name} from wishlist`}
                    onClick={async () => {
                      const ok = await onDeleteWishlistItem(item);
                      if (ok) onToast(`Removed ${item.name} from wishlist`);
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
