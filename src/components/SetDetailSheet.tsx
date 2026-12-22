import React, { useState } from 'react';
import {
  Check,
  ExternalLink,
  Loader2,
  Package,
  Pencil,
  Sparkles,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { CostBasisMode, LegoSet, OwnedMinifig, ValuationMode } from '../types';
import {
  formatCents,
  formatMoney,
  formatMoneyExact,
  formatNumber,
  getLegoComUrl,
  getPaidPerPiece,
  getPricePerPiece,
  getSetRoi,
  getSetValue,
  getThemeColor,
} from '../utils/stats';

interface SetDetailSheetProps {
  setItem: LegoSet;
  minifigs?: OwnedMinifig[];
  valMode: ValuationMode;
  costMode: CostBasisMode;
  livePricesLoading?: boolean;
  onClose: () => void;
  onEdit: (s: LegoSet) => void;
  onQuickStorageChange: (s: LegoSet, nextStorage: string) => Promise<void>;
  onDelete: (s: LegoSet) => Promise<void>;
}

const STORAGE_OPTIONS = ['Display', 'Bags', 'Container', 'Deep Storage', 'Unassigned'];

export const SetDetailSheet: React.FC<SetDetailSheetProps> = ({
  setItem,
  minifigs = [],
  valMode,
  costMode,
  livePricesLoading = false,
  onClose,
  onEdit,
  onQuickStorageChange,
  onDelete,
}) => {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const currentVal = getSetValue(setItem, valMode);
  const { gain, roiPct } = getSetRoi(setItem, valMode, costMode);
  const valCpp = getPricePerPiece(setItem, valMode);
  const paidCpp = getPaidPerPiece(setItem);

  const brickEconomyUrl = `https://www.brickeconomy.com/set/${encodeURIComponent(setItem.setNumber)}/`;
  const brickLinkUrl = `https://www.bricklink.com/v2/catalog/catalogitem.page?S=${encodeURIComponent(setItem.setNumber)}`;
  const isLegoSetUrl = Boolean(
    setItem.setUrl && /^https?:\/\/([^/]*\.)?lego\.com(\/|$)/i.test(setItem.setUrl)
  );
  const legoComUrl = !setItem.retired
    ? isLegoSetUrl
      ? setItem.setUrl
      : getLegoComUrl(setItem.setNumber, false)
    : null;

  const handleStorage = async (medium: string) => {
    if (medium === setItem.storageMedium || busy) return;
    setBusy(true);
    await onQuickStorageChange(setItem, medium);
    setBusy(false);
  };

  const handleDelete = async () => {
    setBusy(true);
    await onDelete(setItem);
    setBusy(false);
  };

  return (
    <div className="sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-header">
          <div>
            <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-tertiary)', fontWeight: 700 }}>
              {setItem.setNumber} · {setItem.year}
            </div>
            <h2 className="sheet-title">{setItem.name}</h2>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="icon-btn"
              aria-label="Edit set"
              onClick={() => onEdit(setItem)}
            >
              <Pencil size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close"
              onClick={onClose}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="sheet-body">
          <div className="detail-hero">
            <span
              className="rank-badge"
              style={{
                background: getThemeColor(setItem.theme),
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              {setItem.theme}
            </span>
            {setItem.retired && (
              <span
                className="roi-badge"
                style={{ background: 'var(--brick-gold-soft)', color: '#9a6700' }}
              >
                Retired
              </span>
            )}
            {setItem.imageUrl ? (
              <img src={setItem.imageUrl} alt={setItem.name} />
            ) : (
              <Package size={56} color="#a8a29e" />
            )}
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 8,
              gap: 8,
            }}
          >
            <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ink-secondary)' }}>
              LIVE VALUATION &amp; MSRP
            </span>
            <span
              className="mono"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 10.5,
                fontWeight: 700,
                padding: '2px 8px',
                borderRadius: 999,
                color: livePricesLoading ? 'var(--ink-secondary)' : 'var(--gain)',
                background: livePricesLoading ? 'var(--surface-muted)' : 'var(--gain-soft)',
              }}
            >
              {livePricesLoading && <Loader2 size={11} className="spin" />}
              {livePricesLoading ? 'Updating live…' : 'Live'}
            </span>
          </div>

          {/* 4-Way Price & Valuation Grid */}
          <div className="price-compare-grid">
            <div className="price-box">
              <div className="price-box-lbl">Paid</div>
              <div className="price-box-val mono">
                {setItem.actuallyPaid !== null
                  ? setItem.actuallyPaid === 0
                    ? '$0 (Gift)'
                    : formatMoneyExact(setItem.actuallyPaid)
                  : '—'}
              </div>
            </div>
            <div className="price-box">
              <div className="price-box-lbl">Retail MSRP</div>
              <div className="price-box-val mono">{formatMoneyExact(setItem.retailPrice)}</div>
            </div>
            <div className="price-box" style={valMode === 'used' ? { borderColor: 'var(--brick-red)' } : undefined}>
              <div className="price-box-lbl">Est. Built/Used</div>
              <div className="price-box-val mono">{formatMoney(setItem.marketValueUsed)}</div>
            </div>
            <div className="price-box" style={valMode === 'sealed' ? { borderColor: 'var(--brick-red)' } : undefined}>
              <div className="price-box-lbl">Est. Sealed</div>
              <div className="price-box-val mono">{formatMoney(setItem.marketValueSealed)}</div>
            </div>
          </div>

          {/* Net Return Banner */}
          <div
            className="toggle-row"
            style={{
              marginBottom: 14,
              background: gain >= 0 ? 'var(--gain-soft)' : 'var(--loss-soft)',
              borderColor: 'transparent',
            }}
          >
            <div>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ink-secondary)' }}>
                Est. Net Position ({valMode === 'sealed' ? 'Sealed' : 'Built/Used'})
              </div>
              <div
                className="mono"
                style={{
                  fontSize: 18,
                  fontWeight: 800,
                  color: gain >= 0 ? 'var(--gain)' : 'var(--loss)',
                }}
              >
                {gain >= 0 ? '+' : ''}
                {formatMoney(gain)}{' '}
                {roiPct !== null && (
                  <span style={{ fontSize: 13 }}>
                    ({roiPct >= 0 ? '+' : ''}
                    {roiPct.toFixed(1)}%)
                  </span>
                )}
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>Value / Piece</div>
              <div className="mono" style={{ fontSize: 15, fontWeight: 800 }}>
                {formatCents(valCpp)}
              </div>
              {paidCpp !== null && (
                <div className="mono" style={{ fontSize: 11, color: 'var(--ink-tertiary)' }}>
                  Cost {formatCents(paidCpp)}/pc
                </div>
              )}
            </div>
          </div>

          {/* Quick Storage Switcher */}
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-secondary)', marginBottom: 7 }}>
              Storage Location (tap to update)
            </div>
            <div className="pill-strip">
              {STORAGE_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  disabled={busy}
                  className={`filter-pill ${setItem.storageMedium === opt ? 'active' : ''}`}
                  onClick={() => handleStorage(opt)}
                >
                  {setItem.storageMedium === opt && <Check size={12} style={{ marginRight: 4 }} />}
                  {opt}
                </button>
              ))}
            </div>
          </div>

          {/* Build & Collector Specs */}
          <div className="spec-grid">
            <div>
              <div className="spec-item-lbl">Pieces</div>
              <div className="spec-item-val mono">{formatNumber(setItem.partCount)}</div>
            </div>
            <div>
              <div className="spec-item-lbl">Quantity</div>
              <div className="spec-item-val mono">{setItem.quantity}</div>
            </div>
            <div>
              <div className="spec-item-lbl">Original Box</div>
              <div className="spec-item-val">{setItem.haveBox ? 'Yes, kept' : 'No box'}</div>
            </div>
            <div>
              <div className="spec-item-lbl">Age Rating</div>
              <div className="spec-item-val mono">{setItem.ageRating || '—'}</div>
            </div>
            <div>
              <div className="spec-item-lbl">Purchase Date</div>
              <div className="spec-item-val mono">
                {setItem.purchaseDate || setItem.purchaseApproxDate || '—'}
              </div>
            </div>
            <div>
              <div className="spec-item-lbl">Build Time</div>
              <div className="spec-item-val mono">{setItem.buildTime || '—'}</div>
            </div>
            <div>
              <div className="spec-item-lbl">Steps / Books</div>
              <div className="spec-item-val mono">
                {setItem.steps ?? '—'} steps · {setItem.books ?? '—'} books
              </div>
            </div>
            <div>
              <div className="spec-item-lbl">Models / Sections</div>
              <div className="spec-item-val mono">
                {setItem.models ?? '—'} models · {setItem.sections ?? '—'} bags
              </div>
            </div>
            <div>
              <div className="spec-item-lbl">Repetitiveness</div>
              <div className="spec-item-val">{setItem.repetitiveness || '—'}</div>
            </div>
            <div>
              <div className="spec-item-lbl">Total Est. Value</div>
              <div className="spec-item-val mono">{formatMoney(currentVal)}</div>
            </div>
          </div>

          {minifigs.length > 0 && (
            <div
              className="chart-card"
              style={{ marginBottom: 14, padding: '12px 14px', borderRadius: 14 }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: 'var(--ink-tertiary)',
                  }}
                >
                  <UserRound size={13} /> MINIFIGURES ({minifigs.length})
                </span>
                <span className="mono" style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ink-secondary)' }}>
                  Est.{' '}
                  {formatMoneyExact(
                    minifigs.reduce(
                      (sum, mf) =>
                        sum +
                        (valMode === 'sealed'
                          ? mf.priceNew ?? mf.priceUsed ?? 0
                          : mf.priceUsed ?? mf.priceNew ?? 0),
                      0
                    )
                  )}
                </span>
              </div>

              <div className="detail-minifig-strip">
                {minifigs.map((mf) => {
                  const price =
                    valMode === 'sealed'
                      ? mf.priceNew ?? mf.priceUsed
                      : mf.priceUsed ?? mf.priceNew;
                  return (
                    <a
                      key={mf.id}
                      href={mf.brickLinkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="detail-minifig-item"
                    >
                      <img src={mf.imageUrl} alt={mf.name} loading="lazy" />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontSize: 12,
                            fontWeight: 700,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {mf.characterName || mf.name}
                        </div>
                        <div
                          className="mono"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                            fontSize: 10.5,
                            color: 'var(--ink-secondary)',
                          }}
                        >
                          <span>{price ? formatMoneyExact(price) : mf.id}</span>
                          {mf.exclusive && (
                            <span style={{ color: 'var(--brick-gold)', display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                              <Sparkles size={9} /> Excl.
                            </span>
                          )}
                        </div>
                      </div>
                    </a>
                  );
                })}
              </div>
            </div>
          )}

          {setItem.notes && (
            <div
              className="chart-card"
              style={{ marginBottom: 14, padding: '12px 14px', borderRadius: 14 }}
            >
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ink-tertiary)', marginBottom: 4 }}>
                NOTES
              </div>
              <div style={{ fontSize: 14, color: 'var(--ink)' }}>{setItem.notes}</div>
            </div>
          )}

          {/* External Price & Store Links */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
            {legoComUrl && (
              <a
                href={legoComUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary"
                style={{ textDecoration: 'none', flex: '1 1 130px' }}
              >
                LEGO.com <ExternalLink size={14} />
              </a>
            )}
            {setItem.setUrl && !isLegoSetUrl && (
              <a
                href={setItem.setUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary"
                style={{ textDecoration: 'none', flex: '1 1 130px' }}
              >
                {setItem.setUrl.includes('brickset.com') ? 'Brickset' : 'Rebrickable'}{' '}
                <ExternalLink size={14} />
              </a>
            )}
            <a
              href={brickEconomyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary"
              style={{ textDecoration: 'none', flex: '1 1 130px' }}
            >
              BrickEconomy <ExternalLink size={14} />
            </a>
            <a
              href={brickLinkUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary"
              style={{ textDecoration: 'none', flex: '1 1 130px' }}
            >
              BrickLink <ExternalLink size={14} />
            </a>
          </div>

          {/* Actions */}
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              className="btn-primary"
              style={{ flex: 1 }}
              onClick={() => onEdit(setItem)}
            >
              <Pencil size={15} /> Edit Set
            </button>
            {!confirmDelete ? (
              <button
                type="button"
                className="btn-danger"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 size={15} />
              </button>
            ) : (
              <button
                type="button"
                className="btn-danger"
                disabled={busy}
                onClick={handleDelete}
              >
                Confirm Delete
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
