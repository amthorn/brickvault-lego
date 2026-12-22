import React, { useState } from 'react';
import { User } from 'firebase/auth';
import {
  Download,
  Hand,
  HardDriveDownload,
  LogIn,
  LogOut,
  Moon,
  RefreshCw,
  Scale,
  Smartphone,
  Sun,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { CostBasisMode, LegoSet, ThemeMode, ValuationMode } from '../types';
import { getStandaloneUrl, isEmbeddedIframe } from '../firebase';

interface SettingsViewProps {
  user: User | null;
  sets: LegoSet[];
  bagLogCount: number;
  valMode: ValuationMode;
  setValMode: (m: ValuationMode) => void;
  costMode: CostBasisMode;
  setCostMode: (m: CostBasisMode) => void;
  themeMode: ThemeMode;
  setThemeMode: (m: ThemeMode) => void;
  isDark: boolean;
  isOnline: boolean;
  offlineCachedAt: string | null;
  offlineCachedCount: number;
  seeding: boolean;
  onSayHiToChris: () => void;
  onOpenRepack: () => void;
  onPrecacheImages: () => Promise<number>;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onReimport: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  sets,
  bagLogCount,
  valMode,
  setValMode,
  costMode,
  setCostMode,
  themeMode,
  setThemeMode,
  isDark,
  isOnline,
  offlineCachedAt,
  offlineCachedCount,
  seeding,
  onSayHiToChris,
  onOpenRepack,
  onPrecacheImages,
  onSignIn,
  onSignOut,
  onReimport,
  onToast,
}) => {
  const [confirmReimport, setConfirmReimport] = useState(false);
  const [cachingPhotos, setCachingPhotos] = useState(false);

  const handleExportCsv = () => {
    const headers = [
      'Set #',
      'Name',
      'Theme',
      'Year',
      'Pieces',
      'Qty',
      'Actually Paid',
      'Retail MSRP',
      'Est Built Value',
      'Est Sealed Value',
      'Storage',
      'Purchase Date',
      'Build Time',
      'Have Box',
      'Retired',
      'Notes',
    ];
    const escape = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = sets.map((s) =>
      [
        s.setNumber,
        s.name,
        s.theme,
        s.year,
        s.partCount,
        s.quantity,
        s.actuallyPaid ?? '',
        s.retailPrice,
        s.marketValueUsed,
        s.marketValueSealed,
        s.storageMedium,
        s.purchaseDate,
        s.buildTime,
        s.haveBox ? 'TRUE' : 'FALSE',
        s.retired ? 'Yes' : 'No',
        s.notes,
      ]
        .map(escape)
        .join(',')
    );
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brickvault-collection-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(`Exported ${sets.length} sets to CSV`);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(sets, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `brickvault-collection-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(`Exported ${sets.length} sets to JSON`);
  };

  const embedded = isEmbeddedIframe();

  return (
    <div className="form-grid">
      <div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, letterSpacing: '-0.025em' }}>
          Vault Settings & Sync
        </h1>
        <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          Appearance, account sync, valuation methodology, iPhone install, and backups
        </div>
      </div>

      {/* Appearance / Dark Mode */}
      <section className="chart-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          {isDark ? <Moon size={18} color="var(--brick-gold)" /> : <Sun size={18} color="var(--brick-gold)" />}
          <h2 className="chart-title">Appearance</h2>
        </div>

        <div className="toggle-row" style={{ marginBottom: 10 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>Dark Mode</div>
            <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
              Switch the entire app and charts to a dark theme
            </div>
          </div>
          <button
            id="dark-mode-toggle"
            type="button"
            role="switch"
            aria-checked={isDark}
            aria-label="Toggle Dark Mode"
            className={`ios-switch ${isDark ? 'on' : ''}`}
            onClick={() => setThemeMode(isDark ? 'light' : 'dark')}
          >
            <span className="ios-switch-thumb" />
          </button>
        </div>

        <div className="toggle-row">
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>Theme Mode</div>
            <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
              Pin Light, Dark, or follow your iPhone system setting
            </div>
          </div>
          <div className="segmented light" role="group" aria-label="Theme mode">
            <button
              type="button"
              className={themeMode === 'light' ? 'active' : ''}
              onClick={() => setThemeMode('light')}
            >
              Light
            </button>
            <button
              type="button"
              className={themeMode === 'dark' ? 'active' : ''}
              onClick={() => setThemeMode('dark')}
            >
              Dark
            </button>
            <button
              type="button"
              className={themeMode === 'system' ? 'active' : ''}
              onClick={() => setThemeMode('system')}
            >
              Auto
            </button>
          </div>
        </div>
      </section>

      {/* Say Hi to Chris */}
      <section className="chart-card">
        <div className="toggle-row" style={{ padding: 0, border: 'none', background: 'transparent' }}>
          <div>
            <h2 className="chart-title" style={{ marginBottom: 3 }}>
              Say Hi to Chris
            </h2>
            <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
              Summon mini Chris in his hi-vis vest to walk out and wave hello
            </div>
          </div>
          <button
            id="say-hi-chris-btn"
            type="button"
            className="btn-primary"
            style={{ whiteSpace: 'nowrap' }}
            onClick={onSayHiToChris}
          >
            <Hand size={16} /> Say hi to Chris
          </button>
        </div>
      </section>

      {/* Account Card */}
      <section className="chart-card">
        <h2 className="chart-title" style={{ marginBottom: 10 }}>
          Account & Personal Sync
        </h2>
        {user ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {user.photoURL && (
                <img
                  src={user.photoURL}
                  alt=""
                  style={{ width: 40, height: 40, borderRadius: '50%' }}
                />
              )}
              <div>
                <div style={{ fontWeight: 700 }}>{user.displayName || 'Collector'}</div>
                <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>{user.email}</div>
              </div>
            </div>
            <button type="button" className="btn-secondary" onClick={onSignOut}>
              <LogOut size={15} /> Sign Out
            </button>
          </div>
        ) : (
          <div>
            <p style={{ margin: '0 0 12px', fontSize: 13.5, color: 'var(--ink-secondary)' }}>
              Sign in with Google to save your 92 imported sets to your personal vault and sync edits across your iPhone and other devices.
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button type="button" className="btn-primary" onClick={onSignIn}>
                <LogIn size={15} /> Sign in with Google
              </button>
              {embedded && (
                <a
                  href={getStandaloneUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-secondary"
                  style={{ textDecoration: 'none' }}
                >
                  Open in Browser to Sign In
                </a>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Offline Store-Check Cache */}
      <section className="chart-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {isOnline ? (
              <Wifi size={17} color="var(--gain)" />
            ) : (
              <WifiOff size={17} color="var(--brick-gold)" />
            )}
            <h2 className="chart-title">Offline Store-Check Cache</h2>
          </div>
          <span className={`offline-status-pill ${isOnline ? 'online' : 'offline'}`}>
            {isOnline ? 'Online' : 'Offline Mode'}
          </span>
        </div>

        <p style={{ margin: '0 0 12px', fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.45 }}>
          Your vault is automatically cached on this device so you can search sets or scan a box QR/barcode to check if you own it even inside stores with weak or no cell signal.
        </p>

        <div className="toggle-row" style={{ flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 13.5 }}>
              {offlineCachedCount > 0 ? `${offlineCachedCount} sets cached locally` : `${sets.length} sets ready`}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
              {offlineCachedAt
                ? `Last cached ${new Date(offlineCachedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`
                : 'Sign in while online to save a personal offline snapshot'}
            </div>
          </div>
          <button
            type="button"
            className="btn-secondary"
            disabled={!isOnline || cachingPhotos}
            onClick={async () => {
              setCachingPhotos(true);
              try {
                const count = await onPrecacheImages();
                if (count > 0) {
                  onToast(`Caching ${count} set photos for offline store checks`);
                } else {
                  onToast('Service worker is warming up — reload once and try again');
                }
              } finally {
                setCachingPhotos(false);
              }
            }}
          >
            <HardDriveDownload size={15} />
            {cachingPhotos ? 'Caching...' : 'Cache Photos for Offline'}
          </button>
        </div>
      </section>

      {/* Valuation Preferences */}
      <section className="chart-card">
        <h2 className="chart-title" style={{ marginBottom: 12 }}>
          Valuation & Cost Basis
        </h2>

        <div className="toggle-row" style={{ marginBottom: 10 }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>Default Market Condition</div>
            <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
              Built/Used reflects opened complete sets; Sealed reflects mint-in-box prices
            </div>
          </div>
          <div className="segmented light">
            <button
              type="button"
              className={valMode === 'used' ? 'active' : ''}
              onClick={() => setValMode('used')}
            >
              Used
            </button>
            <button
              type="button"
              className={valMode === 'sealed' ? 'active' : ''}
              onClick={() => setValMode('sealed')}
            >
              Sealed
            </button>
          </div>
        </div>

        <div className="toggle-row">
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>ROI Cost Basis</div>
            <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
              Hybrid uses your actual paid price when logged and falls back to original MSRP
            </div>
          </div>
          <select
            className="sort-select"
            value={costMode}
            onChange={(e) => setCostMode(e.target.value as CostBasisMode)}
          >
            <option value="hybrid">Hybrid (Paid + MSRP)</option>
            <option value="paid_only">Logged Paid Only</option>
            <option value="retail">Original MSRP</option>
          </select>
        </div>
      </section>

      {/* Install on iPhone Guide */}
      <section className="chart-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <Smartphone size={18} color="var(--brick-red)" />
          <h2 className="chart-title">Install on Your iPhone Home Screen</h2>
        </div>
        <ol style={{ margin: '0', paddingLeft: 20, fontSize: 13.5, color: 'var(--ink-secondary)', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <li>Open this BrickVault URL in <strong>Safari</strong> on your iPhone.</li>
          <li>Tap the <strong>Share</strong> button (square with up arrow) at the bottom of Safari.</li>
          <li>Scroll down and tap <strong>Add to Home Screen</strong>, then tap <strong>Add</strong>.</li>
          <li>Launch <strong>BrickVault</strong> from your Home Screen for full-screen native app mode.</li>
        </ol>
      </section>

      {/* Bag Weight Repackaging Logs */}
      <section className="chart-card">
        <div className="toggle-row" style={{ padding: 0, border: 'none', background: 'transparent' }}>
          <div>
            <h2 className="chart-title" style={{ marginBottom: 3 }}>
              Bag-Weight Repackaging Logs
            </h2>
            <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
              {bagLogCount} saved weight logs for repacking disassembled sets by bag
            </div>
          </div>
          <button
            type="button"
            className="btn-secondary"
            style={{ whiteSpace: 'nowrap' }}
            onClick={onOpenRepack}
          >
            <Scale size={15} /> Open Logs
          </button>
        </div>
      </section>

      {/* Data Management & Exports */}
      <section className="chart-card">
        <h2 className="chart-title" style={{ marginBottom: 10 }}>
          Backup & Spreadsheet Import
        </h2>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <button type="button" className="btn-secondary" onClick={handleExportCsv}>
            <Download size={15} /> Export CSV
          </button>
          <button type="button" className="btn-secondary" onClick={handleExportJson}>
            <Download size={15} /> Export JSON
          </button>
        </div>

        <div style={{ paddingTop: 12, borderTop: '1px solid var(--border)' }}>
          <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginBottom: 8 }}>
            Need to restore the original 92 sets and 5 bag-weight logs from your imported spreadsheet?
          </div>
          {!confirmReimport ? (
            <button
              type="button"
              className="btn-secondary"
              disabled={seeding}
              onClick={() => setConfirmReimport(true)}
            >
              <RefreshCw size={14} /> Restore 92 Spreadsheet Sets
            </button>
          ) : (
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn-primary"
                disabled={seeding}
                onClick={async () => {
                  await onReimport();
                  setConfirmReimport(false);
                }}
              >
                {seeding ? 'Importing...' : 'Confirm Restore'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setConfirmReimport(false)}
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
