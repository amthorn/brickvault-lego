import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ExternalLink, Image as ImageIcon, Loader2, QrCode, Search, Sparkles, X } from 'lucide-react';
import { LegoSet, ScanLookupResult, UpcomingLegoSet } from '../types';
import { formatMoney, formatMoneyExact, getLegoComUrl } from '../utils/stats';

interface SetFormSheetProps {
  initial?: LegoSet | null;
  existingSets?: LegoSet[];
  scanResult?: ScanLookupResult | null;
  upcomingPrefill?: UpcomingLegoSet | null;
  onOpenScanner?: () => void;
  onClose: () => void;
  onSave: (
    data: Omit<LegoSet, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
    existingId?: string,
    insidersUrl?: string | null
  ) => Promise<boolean>;
  onIncrementDuplicate?: (existing: LegoSet, insidersUrl?: string | null) => Promise<boolean>;
}

function normalizeSetKey(setNum: string): string {
  return String(setNum || '')
    .trim()
    .toLowerCase()
    .replace(/-\d+$/, '');
}

const THEMES = [
  'Icons',
  'Technic',
  'Star Wars',
  'Star Wars UCS',
  'Ideas',
  'Creator Expert',
  'Creator 3-in-1',
  'Super Mario',
  'Harry Potter',
  'Art',
  'Architecture',
  'City',
  'Botanical',
  'Disney',
  'Speed Champions',
  'NINJAGO',
  'Marvel',
  'DC',
  'Fortnite',
  'Editions F1',
  'Promotional',
  'Other',
];

const STORAGES = ['Display', 'Bags', 'Container', 'Deep Storage', 'Unassigned'];

export const SetFormSheet: React.FC<SetFormSheetProps> = ({
  initial,
  existingSets = [],
  scanResult,
  upcomingPrefill,
  onOpenScanner,
  onClose,
  onSave,
  onIncrementDuplicate,
}) => {
  const [setNumber, setSetNumber] = useState(
    initial?.setNumber ||
      upcomingPrefill?.setNumber ||
      scanResult?.metadata?.setNumber ||
      scanResult?.setNumber ||
      ''
  );
  const [name, setName] = useState(
    initial?.name || upcomingPrefill?.name || scanResult?.metadata?.name || ''
  );
  const [year, setYear] = useState(
    String(
      initial?.year ||
        (upcomingPrefill?.releaseDate ? Number(upcomingPrefill.releaseDate.slice(0, 4)) : null) ||
        scanResult?.metadata?.year ||
        new Date().getFullYear()
    )
  );
  const [partCount, setPartCount] = useState(
    String(initial?.partCount ?? upcomingPrefill?.partCount ?? scanResult?.metadata?.partCount ?? '')
  );
  const [theme, setTheme] = useState(
    initial?.theme || upcomingPrefill?.theme || scanResult?.metadata?.theme || 'Icons'
  );
  const themeOptions = theme && !THEMES.includes(theme) ? [theme, ...THEMES] : THEMES;
  const [duplicateCandidate, setDuplicateCandidate] = useState<LegoSet | null>(null);
  const [actuallyPaid, setActuallyPaid] = useState(
    initial?.actuallyPaid !== null && initial?.actuallyPaid !== undefined
      ? String(initial.actuallyPaid)
      : ''
  );
  const [retailPrice, setRetailPrice] = useState<number | null>(
    initial?.retailPrice ??
      upcomingPrefill?.retailPrice ??
      scanResult?.metadata?.retailPrice ??
      null
  );
  const [marketValueUsed, setMarketValueUsed] = useState<number | null>(
    initial?.marketValueUsed ?? scanResult?.metadata?.marketValueUsed ?? null
  );
  const [marketValueSealed, setMarketValueSealed] = useState<number | null>(
    initial?.marketValueSealed ??
      upcomingPrefill?.retailPrice ??
      scanResult?.metadata?.marketValueSealed ??
      null
  );
  const [livePricingSetNum, setLivePricingSetNum] = useState<string | null>(() => {
    if (scanResult?.metadata?.setNumber) return scanResult.metadata.setNumber;
    if (upcomingPrefill?.setNumber) return upcomingPrefill.setNumber;
    if (initial?.setNumber) return initial.setNumber;
    return null;
  });
  const [storageMedium, setStorageMedium] = useState(
    initial?.storageMedium || 'Bags'
  );
  const [purchaseDate, setPurchaseDate] = useState(
    initial?.purchaseDate || (scanResult ? new Date().toISOString().slice(0, 10) : '')
  );
  const [buildTime, setBuildTime] = useState(initial?.buildTime || '');
  const [models, setModels] = useState(
    initial?.models !== null && initial?.models !== undefined ? String(initial.models) : ''
  );
  const [sections, setSections] = useState(
    initial?.sections !== null && initial?.sections !== undefined ? String(initial.sections) : ''
  );
  const [steps, setSteps] = useState(
    initial?.steps !== null && initial?.steps !== undefined ? String(initial.steps) : ''
  );
  const [books, setBooks] = useState(
    initial?.books !== null && initial?.books !== undefined ? String(initial.books) : ''
  );
  const [haveBox, setHaveBox] = useState(initial?.haveBox ?? true);
  const [retired, setRetired] = useState(
    initial?.retired ?? scanResult?.metadata?.retired ?? false
  );
  const [repetitiveness, setRepetitiveness] = useState(initial?.repetitiveness || '');
  const [ageRating, setAgeRating] = useState(
    initial?.ageRating || upcomingPrefill?.ageRating || scanResult?.metadata?.ageRating || '18+'
  );
  const [notes, setNotes] = useState(
    initial?.notes ||
      (upcomingPrefill ? `Releases ${upcomingPrefill.releaseDate}. ${upcomingPrefill.notes}` : '')
  );
  const [imageUrl, setImageUrl] = useState(
    initial?.imageUrl || upcomingPrefill?.imageUrl || scanResult?.metadata?.imageUrl || ''
  );
  const [setUrl, setSetUrl] = useState(
    initial?.setUrl || upcomingPrefill?.legoUrl || scanResult?.metadata?.setUrl || ''
  );
  const [insidersUrl, setInsidersUrl] = useState<string | null>(
    scanResult?.insidersUrl || null
  );

  const [lookingUp, setLookingUp] = useState(false);
  const [lookupMsg, setLookupMsg] = useState(() => {
    if (upcomingPrefill) {
      return `Pre-filled from Coming Soon (releases ${upcomingPrefill.releaseDate}).`;
    }
    if (!scanResult) return '';
    if (scanResult.metadata) {
      return `Scanned & auto-filled ${scanResult.metadata.name} (${scanResult.metadata.setNumber})`;
    }
    if (scanResult.insidersUrl) {
      return 'Manual QR scanned! Enter the 5-digit set number & tap Auto-Fill — your Insiders link is saved.';
    }
    if (scanResult.setNumber) {
      return `Detected set ${scanResult.setNumber}. Tap Auto-Fill or complete details below.`;
    }
    return `Scanned code (${scanResult.rawCode}). Enter the set number below to auto-fill.`;
  });
  const [saving, setSaving] = useState(false);

  const trimmedImageUrl = imageUrl.trim();
  const isValidImageUrl = /^https?:\/\/\S+$/i.test(trimmedImageUrl);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [imgPreviewStatus, setImgPreviewStatus] = useState<'idle' | 'loading' | 'loaded' | 'error'>(
    () => (/^https?:\/\/\S+$/i.test(imageUrl.trim()) ? 'loading' : 'idle')
  );

  useEffect(() => {
    if (!trimmedImageUrl) {
      setImgPreviewStatus('idle');
    } else if (!isValidImageUrl) {
      setImgPreviewStatus('error');
    } else if (
      imgRef.current &&
      imgRef.current.getAttribute('src') === trimmedImageUrl &&
      imgRef.current.complete
    ) {
      setImgPreviewStatus(imgRef.current.naturalWidth > 0 ? 'loaded' : 'error');
    } else {
      setImgPreviewStatus('loading');
    }
  }, [trimmedImageUrl, isValidImageUrl]);

  // Sync if a new scanResult arrives while the form is open
  useEffect(() => {
    if (!scanResult) return;
    if (scanResult.metadata?.setNumber || scanResult.setNumber) {
      setSetNumber(scanResult.metadata?.setNumber || scanResult.setNumber || '');
    }
    if (scanResult.metadata?.name) setName(scanResult.metadata.name);
    if (scanResult.metadata?.year) setYear(String(scanResult.metadata.year));
    if (scanResult.metadata?.partCount) setPartCount(String(scanResult.metadata.partCount));
    if (scanResult.metadata?.theme) setTheme(scanResult.metadata.theme);
    if (scanResult.metadata?.retailPrice !== null && scanResult.metadata?.retailPrice !== undefined) {
      setRetailPrice(scanResult.metadata.retailPrice);
    }
    if (scanResult.metadata?.marketValueUsed !== null && scanResult.metadata?.marketValueUsed !== undefined) {
      setMarketValueUsed(scanResult.metadata.marketValueUsed);
    }
    if (scanResult.metadata?.marketValueSealed !== null && scanResult.metadata?.marketValueSealed !== undefined) {
      setMarketValueSealed(scanResult.metadata.marketValueSealed);
    }
    if (scanResult.metadata?.setNumber) {
      setLivePricingSetNum(scanResult.metadata.setNumber);
    }
    if (scanResult.metadata?.ageRating) setAgeRating(scanResult.metadata.ageRating);
    if (typeof scanResult.metadata?.retired === 'boolean') setRetired(scanResult.metadata.retired);
    if (scanResult.metadata?.imageUrl) setImageUrl(scanResult.metadata.imageUrl);
    if (scanResult.metadata?.setUrl) setSetUrl(scanResult.metadata.setUrl);
    if (scanResult.insidersUrl) setInsidersUrl(scanResult.insidersUrl);

    if (scanResult.metadata) {
      setLookupMsg(`Scanned & auto-filled ${scanResult.metadata.name} (${scanResult.metadata.setNumber})`);
    } else if (scanResult.insidersUrl) {
      setLookupMsg(
        scanResult.setNumber
          ? `Manual QR scanned (${scanResult.setNumber}). Tap Auto-Fill or complete details below — your Insiders link is saved.`
          : 'Manual QR scanned! Enter the 5-digit set number & tap Auto-Fill — your Insiders link is saved.'
      );
    } else if (scanResult.setNumber) {
      setLookupMsg(`Detected set ${scanResult.setNumber}. Tap Auto-Fill or complete details below.`);
    } else {
      setLookupMsg(`Scanned code (${scanResult.rawCode}). Enter the set number below to auto-fill.`);
    }
  }, [scanResult]);

  const handleLookup = async () => {
    const clean = setNumber.trim();
    if (!clean) return;
    setLookingUp(true);
    setLookupMsg('');
    try {
      const resp = await fetch(`/api/lookup-set/${encodeURIComponent(clean)}`);
      if (!resp.ok) {
        setLookupMsg('No online match found — enter details manually below.');
      } else {
        const data = await resp.json();
        setSetNumber(data.setNumber || clean);
        if (data.name) setName(data.name);
        if (data.year) setYear(String(data.year));
        if (data.partCount) setPartCount(String(data.partCount));
        if (data.theme) setTheme(data.theme);
        setRetailPrice(
          data.retailPrice !== null && data.retailPrice !== undefined ? Number(data.retailPrice) : null
        );
        setMarketValueUsed(
          data.marketValueUsed !== null && data.marketValueUsed !== undefined
            ? Number(data.marketValueUsed)
            : null
        );
        setMarketValueSealed(
          data.marketValueSealed !== null && data.marketValueSealed !== undefined
            ? Number(data.marketValueSealed)
            : null
        );
        setLivePricingSetNum(data.setNumber || clean);
        if (data.ageRating) setAgeRating(data.ageRating);
        if (typeof data.retired === 'boolean') setRetired(data.retired);
        if (data.imageUrl) setImageUrl(data.imageUrl);
        if (data.setUrl) setSetUrl(data.setUrl);
        setLookupMsg(`Auto-filled ${data.name || clean} & live market values`);
      }
    } catch {
      setLookupMsg('Could not reach lookup service — enter details manually.');
    } finally {
      setLookingUp(false);
    }
  };

  const matchedExisting = useMemo(() => {
    if (initial) return null;
    const key = normalizeSetKey(setNumber);
    if (!key) return null;
    return existingSets.find((s) => normalizeSetKey(s.setNumber) === key) || null;
  }, [initial, setNumber, existingSets]);

  const handleConfirmDuplicate = async () => {
    if (!duplicateCandidate || saving) return;
    setSaving(true);
    const nextQty = Math.max(1, duplicateCandidate.quantity || 1) + 1;
    const ok = onIncrementDuplicate
      ? await onIncrementDuplicate(duplicateCandidate, insidersUrl)
      : await onSave(
          {
            setNumber: duplicateCandidate.setNumber,
            name: duplicateCandidate.name,
            year: duplicateCandidate.year,
            partCount: duplicateCandidate.partCount,
            theme: duplicateCandidate.theme,
            quantity: nextQty,
            actuallyPaid: duplicateCandidate.actuallyPaid,
            retailPrice: duplicateCandidate.retailPrice,
            marketValueUsed: duplicateCandidate.marketValueUsed,
            marketValueSealed: duplicateCandidate.marketValueSealed,
            condition: duplicateCandidate.condition,
            storageMedium: duplicateCandidate.storageMedium,
            purchaseDate: duplicateCandidate.purchaseDate,
            purchaseApproxDate: duplicateCandidate.purchaseApproxDate,
            buildTime: duplicateCandidate.buildTime,
            buildMinutes: duplicateCandidate.buildMinutes,
            models: duplicateCandidate.models,
            sections: duplicateCandidate.sections,
            steps: duplicateCandidate.steps,
            books: duplicateCandidate.books,
            haveBox: duplicateCandidate.haveBox,
            repetitiveness: duplicateCandidate.repetitiveness,
            ageRating: duplicateCandidate.ageRating,
            retired: duplicateCandidate.retired,
            notes: duplicateCandidate.notes,
            imageUrl: duplicateCandidate.imageUrl,
            setUrl: duplicateCandidate.setUrl,
          },
          duplicateCandidate.id,
          insidersUrl
        );
    setSaving(false);
    setDuplicateCandidate(null);
    if (ok) onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNum = setNumber.trim();
    if (!/^[A-Za-z0-9-]+$/.test(cleanNum)) {
      setLookupMsg('Set number may only contain letters, numbers, and hyphens (e.g. 10318-1).');
      return;
    }

    // If adding a set that already exists in the vault, ask for confirmation before incrementing quantity
    if (!initial && matchedExisting) {
      setDuplicateCandidate(matchedExisting);
      return;
    }

    if (!name.trim()) return;

    setSaving(true);

    // Automatically fetch live MSRP and market values if not yet pulled for this set number
    let resolvedRetail = retailPrice;
    let resolvedUsed = marketValueUsed;
    let resolvedSealed = marketValueSealed;
    let resolvedImage = imageUrl.trim();
    let resolvedSetUrl = setUrl.trim();
    let resolvedRetired = retired;

    const normalizedForCompare = cleanNum.includes('-') ? cleanNum : `${cleanNum}-1`;
    const needsLivePricing =
      !livePricingSetNum ||
      (livePricingSetNum !== cleanNum && livePricingSetNum !== normalizedForCompare) ||
      (resolvedRetail === null && resolvedUsed === null && resolvedSealed === null);

    if (needsLivePricing) {
      try {
        const resp = await fetch(`/api/lookup-set/${encodeURIComponent(cleanNum)}`);
        if (resp.ok) {
          const live = await resp.json();
          if (live.retailPrice !== null && live.retailPrice !== undefined) {
            resolvedRetail = Number(live.retailPrice);
          }
          if (live.marketValueUsed !== null && live.marketValueUsed !== undefined) {
            resolvedUsed = Number(live.marketValueUsed);
          }
          if (live.marketValueSealed !== null && live.marketValueSealed !== undefined) {
            resolvedSealed = Number(live.marketValueSealed);
          }
          if (!resolvedImage && live.imageUrl) resolvedImage = live.imageUrl;
          if (!resolvedSetUrl && live.setUrl) resolvedSetUrl = live.setUrl;
          if (!initial && typeof live.retired === 'boolean') resolvedRetired = live.retired;
        }
      } catch {
        // Proceed gracefully with existing values if offline
      }
    }

    const retail = resolvedRetail !== null && Number.isFinite(resolvedRetail) ? resolvedRetail : 0;
    const paid = actuallyPaid.trim() === '' ? null : Number(actuallyPaid);
    const used =
      resolvedUsed !== null && Number.isFinite(resolvedUsed)
        ? resolvedUsed
        : retail > 0
          ? Math.round(retail * 0.85)
          : 0;
    const sealed =
      resolvedSealed !== null && Number.isFinite(resolvedSealed) ? resolvedSealed : retail;

    const ok = await onSave(
      {
        setNumber: cleanNum,
        name: name.trim(),
        year: Number(year) || new Date().getFullYear(),
        partCount: Number(partCount) || 0,
        theme,
        quantity: initial ? Math.max(1, initial.quantity || 1) : 1,
        actuallyPaid: paid !== null && Number.isFinite(paid) ? paid : null,
        retailPrice: retail,
        marketValueUsed: Number.isFinite(used) ? used : 0,
        marketValueSealed: Number.isFinite(sealed) ? sealed : 0,
        condition: storageMedium === 'Display' ? 'Displayed' : 'Built/Complete',
        storageMedium,
        purchaseDate: purchaseDate.trim(),
        purchaseApproxDate: initial?.purchaseApproxDate || '',
        buildTime: buildTime.trim(),
        buildMinutes: null,
        models: models.trim() === '' ? null : Number(models),
        sections: sections.trim() === '' ? null : Number(sections),
        steps: steps.trim() === '' ? null : Number(steps),
        books: books.trim() === '' ? null : Number(books),
        haveBox,
        repetitiveness,
        ageRating: ageRating.trim(),
        retired: resolvedRetired,
        notes: notes.trim(),
        imageUrl: resolvedImage,
        setUrl: resolvedSetUrl || `https://brickset.com/sets/${encodeURIComponent(normalizedForCompare)}`,
      },
      initial?.id,
      insidersUrl
    );
    setSaving(false);
    if (ok) onClose();
  };

  const legoComUrl = !initial && scanResult ? getLegoComUrl(setNumber, retired) : null;

  return (
    <div className="sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-header">
          <h2 className="sheet-title">{initial ? `Edit ${initial.setNumber}` : 'Add LEGO Set'}</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            {!initial && onOpenScanner && (
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: '6px 11px', fontSize: 12.5 }}
                onClick={onOpenScanner}
              >
                <QrCode size={15} /> Scan QR
              </button>
            )}
            <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
        </div>

        <form className="sheet-body" onSubmit={handleSubmit}>
          <div className="form-grid">
            {insidersUrl && (
              <div className="insiders-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <Sparkles size={16} color="var(--brick-gold)" />
                  <strong style={{ fontSize: 13.5 }}>LEGO Insiders QR Captured</strong>
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginBottom: 10 }}>
                  Save this set to your vault, then tap below to open LEGO and claim your 20 Insiders points with the exact QR code you scanned.
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <a
                    href={insidersUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary"
                    style={{ textDecoration: 'none', width: '100%' }}
                  >
                    Open in LEGO to Claim 20 Insiders Points <ExternalLink size={14} />
                  </a>
                  {legoComUrl && (
                    <a
                      href={legoComUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-secondary"
                      style={{ textDecoration: 'none', width: '100%' }}
                    >
                      View Set on LEGO.com <ExternalLink size={14} />
                    </a>
                  )}
                </div>
              </div>
            )}

            {!insidersUrl && legoComUrl && (
              <a
                href={legoComUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary"
                style={{ textDecoration: 'none', width: '100%' }}
              >
                View Set on LEGO.com <ExternalLink size={14} />
              </a>
            )}

            <div className="field">
              <label htmlFor="f-setnum">LEGO Set Number *</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="f-setnum"
                  type="text"
                  placeholder="e.g. 10318-1"
                  value={setNumber}
                  onChange={(e) => setSetNumber(e.target.value)}
                  required
                  maxLength={32}
                  style={{ flex: 1 }}
                />
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={lookingUp || !setNumber.trim()}
                  onClick={handleLookup}
                >
                  {lookingUp ? <Loader2 size={15} className="spin" /> : <Search size={15} />}
                  Auto-Fill
                </button>
              </div>
              {lookupMsg && (
                <div style={{ fontSize: 12, color: 'var(--brick-blue)', fontWeight: 600 }}>
                  {lookupMsg}
                </div>
              )}
              {!initial && matchedExisting && (
                <div style={{ fontSize: 12, color: 'var(--loss)', fontWeight: 700 }}>
                  Already in your vault: {matchedExisting.name} (Qty {matchedExisting.quantity || 1})
                </div>
              )}
            </div>

            <div className="field">
              <label htmlFor="f-name">Set Name *</label>
              <input
                id="f-name"
                type="text"
                placeholder="e.g. Concorde"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required={!matchedExisting}
                maxLength={160}
              />
            </div>

            <div className="form-row-2">
              <div className="field">
                <label htmlFor="f-theme">Theme</label>
                <select id="f-theme" value={theme} onChange={(e) => setTheme(e.target.value)}>
                  {themeOptions.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="f-storage">Storage Medium</label>
                <select
                  id="f-storage"
                  value={storageMedium}
                  onChange={(e) => setStorageMedium(e.target.value)}
                >
                  {STORAGES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-row-2">
              <div className="field">
                <label htmlFor="f-year">Release Year</label>
                <input
                  id="f-year"
                  type="number"
                  min={1950}
                  max={2035}
                  value={year}
                  onChange={(e) => setYear(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="f-parts">Piece Count</label>
                <input
                  id="f-parts"
                  type="number"
                  min={0}
                  value={partCount}
                  onChange={(e) => setPartCount(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="f-paid">Actually Paid ($)</label>
              <input
                id="f-paid"
                type="number"
                step="0.01"
                min={0}
                placeholder="Blank if unknown, 0 for gift"
                value={actuallyPaid}
                onChange={(e) => setActuallyPaid(e.target.value)}
              />
            </div>

            <div className="live-valuation-box" aria-live="polite">
              <div className="live-valuation-head">
                <span>Live Market Valuation</span>
                <span className="mono">Auto-populated</span>
              </div>
              {retailPrice !== null || marketValueUsed !== null || marketValueSealed !== null ? (
                <div className="live-valuation-grid">
                  <div>
                    <div className="live-val-lbl">Retail MSRP</div>
                    <div className="live-val-num mono">
                      {retailPrice !== null ? formatMoneyExact(retailPrice) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="live-val-lbl">Est. Built/Used</div>
                    <div className="live-val-num mono">
                      {marketValueUsed !== null
                        ? formatMoney(marketValueUsed)
                        : retailPrice !== null
                          ? formatMoney(Math.round(retailPrice * 0.85))
                          : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="live-val-lbl">Est. Sealed</div>
                    <div className="live-val-num mono">
                      {marketValueSealed !== null
                        ? formatMoney(marketValueSealed)
                        : retailPrice !== null
                          ? formatMoney(retailPrice)
                          : '—'}
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                  MSRP and estimated Built/Used &amp; Sealed values populate automatically from live data when you scan, tap Auto-Fill, or save.
                </div>
              )}
            </div>

            <div className="field">
              <label htmlFor="f-date">Purchase Date</label>
              <input
                id="f-date"
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
              />
            </div>

            <div className="form-row-2">
              <div className="field">
                <label htmlFor="f-bt">Build Time (H:MM:SS)</label>
                <input
                  id="f-bt"
                  type="text"
                  placeholder="e.g. 4:15:00"
                  value={buildTime}
                  onChange={(e) => setBuildTime(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="f-rep">Repetitiveness</label>
                <select
                  id="f-rep"
                  value={repetitiveness}
                  onChange={(e) => setRepetitiveness(e.target.value)}
                >
                  <option value="">Not rated</option>
                  <option value="None">None</option>
                  <option value="Minor">Minor</option>
                  <option value="Moderate">Moderate</option>
                  <option value="Severe">Severe</option>
                </select>
              </div>
            </div>

            <div className="form-row-2">
              <div className="field">
                <label htmlFor="f-steps">Steps / Books</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    id="f-steps"
                    type="number"
                    min={0}
                    placeholder="Steps"
                    value={steps}
                    onChange={(e) => setSteps(e.target.value)}
                  />
                  <input
                    type="number"
                    min={0}
                    placeholder="Books"
                    value={books}
                    onChange={(e) => setBooks(e.target.value)}
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="f-sections">Models / Sections</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    type="number"
                    min={0}
                    placeholder="Models"
                    value={models}
                    onChange={(e) => setModels(e.target.value)}
                  />
                  <input
                    id="f-sections"
                    type="number"
                    min={0}
                    placeholder="Bags"
                    value={sections}
                    onChange={(e) => setSections(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="form-row-2">
              <div className="field">
                <label htmlFor="f-age">Age Rating</label>
                <input
                  id="f-age"
                  type="text"
                  placeholder="18+"
                  value={ageRating}
                  onChange={(e) => setAgeRating(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="f-img">Image URL (optional)</label>
                <input
                  id="f-img"
                  type="url"
                  placeholder="https://..."
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                />
              </div>
            </div>

            <div className="image-preview-box" aria-live="polite">
              <div className="image-preview-head">
                <span>Image Preview</span>
                <div className="image-preview-actions">
                  {trimmedImageUrl && (
                    <span
                      className={`image-preview-badge mono ${
                        imgPreviewStatus === 'loaded'
                          ? 'ok'
                          : imgPreviewStatus === 'error'
                            ? 'err'
                            : ''
                      }`}
                    >
                      {!isValidImageUrl
                        ? 'Invalid URL'
                        : imgPreviewStatus === 'loaded'
                          ? 'Loaded'
                          : imgPreviewStatus === 'error'
                            ? 'Failed to load'
                            : 'Loading...'}
                    </span>
                  )}
                  {trimmedImageUrl && (
                    <button
                      type="button"
                      className="image-preview-clear"
                      onClick={() => setImageUrl('')}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {!trimmedImageUrl ? (
                <div className="image-preview-empty">
                  <ImageIcon size={18} style={{ flexShrink: 0 }} />
                  <span>Paste an image URL above or use Scan / Auto-Fill to preview the set photo.</span>
                </div>
              ) : !isValidImageUrl ? (
                <div className="image-preview-empty err">
                  <AlertCircle size={17} style={{ flexShrink: 0 }} />
                  <span>Enter a full http:// or https:// image URL to preview.</span>
                </div>
              ) : imgPreviewStatus === 'error' ? (
                <div className="image-preview-empty err">
                  <AlertCircle size={17} style={{ flexShrink: 0 }} />
                  <span>Could not load image from this URL. Check that it links directly to an image.</span>
                </div>
              ) : (
                <div className="image-preview-stage">
                  {imgPreviewStatus === 'loading' && (
                    <div className="image-preview-loading">
                      <Loader2 size={15} className="spin" />
                      <span>Loading preview...</span>
                    </div>
                  )}
                  <img
                    ref={imgRef}
                    key={trimmedImageUrl}
                    src={trimmedImageUrl}
                    alt={name ? `${name} preview` : 'LEGO set image preview'}
                    referrerPolicy="no-referrer"
                    onLoad={() => setImgPreviewStatus('loaded')}
                    onError={() => setImgPreviewStatus('error')}
                  />
                </div>
              )}
            </div>

            <div className="form-row-2">
              <label className="toggle-row" style={{ cursor: 'pointer' }}>
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>Have Box?</span>
                <input
                  type="checkbox"
                  checked={haveBox}
                  onChange={(e) => setHaveBox(e.target.checked)}
                />
              </label>
              <label className="toggle-row" style={{ cursor: 'pointer' }}>
                <span style={{ fontWeight: 700, fontSize: 13.5 }}>Retired Set?</span>
                <input
                  type="checkbox"
                  checked={retired}
                  onChange={(e) => setRetired(e.target.checked)}
                />
              </label>
            </div>

            <div className="field">
              <label htmlFor="f-notes">Personal Notes</label>
              <textarea
                id="f-notes"
                rows={3}
                maxLength={1000}
                placeholder="Where bought, display spot, gift info, missing parts..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? 'Saving...' : initial ? 'Save Changes' : 'Add to Vault'}
            </button>
          </div>
        </form>
      </div>

      {duplicateCandidate && (
        <div
          className="confirm-dialog-backdrop"
          onClick={(e) => {
            e.stopPropagation();
            if (!saving) setDuplicateCandidate(null);
          }}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="dup-dialog-title"
        >
          <div className="confirm-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="confirm-dialog-head">
              <AlertCircle size={20} color="var(--brick-red)" style={{ flexShrink: 0 }} />
              <h3 id="dup-dialog-title" className="confirm-dialog-title">
                Set Already in Vault
              </h3>
            </div>
            <p className="confirm-dialog-body">
              <strong>{duplicateCandidate.name}</strong> ({duplicateCandidate.setNumber}) is already
              in your vault with quantity{' '}
              <strong className="mono">{Math.max(1, duplicateCandidate.quantity || 1)}</strong>. Did
              you mean to add another copy and increase its quantity to{' '}
              <strong className="mono">{Math.max(1, duplicateCandidate.quantity || 1) + 1}</strong>?
            </p>
            <div className="confirm-dialog-actions">
              <button
                type="button"
                className="btn-secondary"
                disabled={saving}
                onClick={() => setDuplicateCandidate(null)}
              >
                No
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={saving}
                onClick={handleConfirmDuplicate}
              >
                {saving
                  ? 'Updating...'
                  : `Yes (Qty ${Math.max(1, duplicateCandidate.quantity || 1) + 1})`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
