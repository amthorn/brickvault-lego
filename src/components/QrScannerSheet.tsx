import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { Camera, Image as ImageIcon, Loader2, QrCode, X } from 'lucide-react';
import { ScanLookupResult } from '../types';

interface QrScannerSheetProps {
  onClose: () => void;
  onResolved: (result: ScanLookupResult) => void;
}

function buildReader(): BrowserMultiFormatReader {
  const hints = new Map();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.QR_CODE,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.CODE_128,
    BarcodeFormat.DATA_MATRIX,
  ]);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new BrowserMultiFormatReader(hints, {
    delayBetweenScanAttempts: 220,
    delayBetweenScanSuccess: 500,
  });
}

export const QrScannerSheet: React.FC<QrScannerSheetProps> = ({
  onClose,
  onResolved,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const resolvedRef = useRef(false);

  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'error'>('starting');
  const [cameraError, setCameraError] = useState<string>('');
  const [resolvingCode, setResolvingCode] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');

  const stopCamera = useCallback(() => {
    try {
      controlsRef.current?.stop();
      controlsRef.current = null;
    } catch {
      // ignore stop errors
    }
    const video = videoRef.current;
    if (video && video.srcObject) {
      const stream = video.srcObject as MediaStream;
      stream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    }
  }, []);

function extractLocalSetNumber(rawText: string): string | null {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return null;
  if (/^\d{3,6}(-\d)?$/.test(trimmed)) return trimmed;

  const patterns = [
    /\/go\/\d+\/(\d{4,7})(?:\/|$)/i,
    /\/product\/[a-z0-9-]+-(\d{4,7})(?:-\d+)?(?:\/|$)/i,
    /\/building-?instructions\/(\d{4,7})(?:-\d+)?(?:\/|$)/i,
    /\/sets\/(\d{3,7}(?:-\d+)?)(?:\/|$)/i,
    /[?&](?:set|setNumber|productId|item|S)=(\d{3,7}(?:-\d+)?)(?:&|$)/i,
  ];
  for (const rx of patterns) {
    const m = trimmed.match(rx);
    if (m && m[1]) {
      const cleaned = m[1].replace(/^0+/, '');
      if (cleaned.length >= 3) return cleaned;
    }
  }
  return null;
}

  const handleDecodedCode = useCallback(
    async (rawText: string) => {
      if (resolvedRef.current) return;
      resolvedRef.current = true;
      stopCamera();
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(40);
        } catch {
          // ignore on iOS Safari
        }
      }
      setResolvingCode(rawText);

      const isLegoUrl = /^https?:\/\/([^/]*\.)?lego\.com/i.test(rawText);
      const offline = typeof navigator !== 'undefined' && !navigator.onLine;

      if (!offline) {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 4000);
        try {
          const resp = await fetch('/api/resolve-scan', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: rawText }),
            signal: controller.signal,
          });
          window.clearTimeout(timeout);
          if (resp.ok) {
            const data: ScanLookupResult = await resp.json();
            onResolved(data);
            return;
          }
        } catch {
          window.clearTimeout(timeout);
          // fall back to instant local extraction below
        }
      }

      const fallbackSetNum = extractLocalSetNumber(rawText);

      onResolved({
        rawCode: rawText,
        scanType: isLegoUrl ? 'lego_qr' : fallbackSetNum ? 'set_number' : 'unknown',
        insidersUrl: isLegoUrl ? rawText : null,
        setNumber: fallbackSetNum,
        metadata: null,
      });
    },
    [onResolved, stopCamera]
  );

  useEffect(() => {
    let cancelled = false;
    const reader = buildReader();

    async function startCamera() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraState('error');
        setCameraError('Live camera access is unavailable in this browser. Use "Scan from Photo" below.');
        return;
      }

      try {
        const videoEl = videoRef.current;
        if (!videoEl) return;

        const controls = await reader.decodeFromConstraints(
          {
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          },
          videoEl,
          (result) => {
            if (cancelled || resolvedRef.current) return;
            if (result) {
              const text = result.getText();
              if (text) {
                void handleDecodedCode(text);
              }
            }
          }
        );

        if (cancelled) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        setCameraState('active');
      } catch (err) {
        if (cancelled) return;
        setCameraState('error');
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
          setCameraError(
            'Camera permission was denied. Allow camera access in Safari Settings, or use "Scan from Photo" below.'
          );
        } else {
          setCameraError('Could not start rear camera. You can still scan a photo or paste a LEGO QR link below.');
        }
      }
    }

    void startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [handleDecodedCode, stopCamera]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError('');
    const objectUrl = URL.createObjectURL(file);
    try {
      const reader = buildReader();
      const result = await reader.decodeFromImageUrl(objectUrl);
      URL.revokeObjectURL(objectUrl);
      const text = result.getText();
      if (text) {
        await handleDecodedCode(text);
      } else {
        setCameraError('No QR code or barcode was detected in that photo. Try a closer, sharper shot.');
      }
    } catch {
      URL.revokeObjectURL(objectUrl);
      setCameraError('Could not read a QR code or barcode from that photo. Try getting closer with good lighting.');
    }
  };

  const handleManualResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    await handleDecodedCode(manualInput.trim());
  };

  return (
    <div className="sheet-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Scan LEGO QR or Barcode">
      <div className="sheet-panel" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <QrCode size={18} color="var(--brick-red)" />
            <h2 className="sheet-title">Scan Manual QR or Box Barcode</h2>
          </div>
          <button type="button" className="icon-btn" aria-label="Close scanner" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="sheet-body">
          {resolvingCode ? (
            <div className="scanner-resolving">
              <Loader2 size={32} className="spin" color="var(--brick-red)" />
              <div style={{ fontWeight: 800, fontSize: 16 }}>Looking up LEGO set...</div>
              <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-tertiary)', wordBreak: 'break-all', textAlign: 'center' }}>
                {resolvingCode}
              </div>
            </div>
          ) : (
            <>
              <div className="scanner-viewport">
                <video
                  ref={videoRef}
                  className="scanner-video"
                  playsInline
                  muted
                  autoPlay
                />
                {cameraState === 'active' && (
                  <div className="scanner-overlay" aria-hidden="true">
                    <div className="scanner-reticle">
                      <span className="corner tl" />
                      <span className="corner tr" />
                      <span className="corner bl" />
                      <span className="corner br" />
                      <div className="scanner-laser" />
                    </div>
                  </div>
                )}
                {cameraState === 'starting' && (
                  <div className="scanner-status-overlay">
                    <Camera size={26} />
                    <span>Starting iPhone camera...</span>
                  </div>
                )}
                {cameraState === 'error' && (
                  <div className="scanner-status-overlay">
                    <Camera size={26} />
                    <span style={{ maxWidth: 280, textAlign: 'center' }}>{cameraError}</span>
                  </div>
                )}
              </div>

              <p style={{ margin: '10px 0 14px', fontSize: 12.5, color: 'var(--ink-secondary)', textAlign: 'center' }}>
                Scan the <strong>QR code on your instruction booklet cover</strong> to auto-fill the set <em>and</em> get a 1-tap button to claim your 20 LEGO Insiders points.
              </p>

              <div style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
                <label className="btn-secondary" style={{ flex: 1, cursor: 'pointer' }}>
                  <ImageIcon size={16} />
                  <span>Scan from Photo</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handlePhotoUpload}
                    style={{ display: 'none' }}
                  />
                </label>
              </div>

              <form onSubmit={handleManualResolve} style={{ display: 'flex', gap: 8 }}>
                <input
                  type="text"
                  className="search-input"
                  style={{ paddingLeft: 12, paddingRight: 12 }}
                  placeholder="Or paste LEGO QR link / UPC / set #"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                />
                <button type="submit" className="btn-primary" disabled={!manualInput.trim()}>
                  Go
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
