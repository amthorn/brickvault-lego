# BrickVault

An installable iPhone Progressive Web App (PWA) for tracking a personal LEGO collection, portfolio valuation, analytics, QR/barcode set registration, and upcoming LEGO releases.

## Features

- **Vault Dashboard**: Portfolio valuation (Built/Used vs. New/Sealed), cost basis & ROI tracking, Crown Jewels and Top Gainers carousels, storage breakdown, and recent acquisitions.
- **Collection Catalog**: Search, filter, and sort across all sets with 4-way pricing comparison (Actually Paid, Retail MSRP, Used Value, Sealed Value), quick storage updates, and online set lookup.
- **Analytics & Charts**: 7 interactive Chart.js visualizations plus Top 10 leaderboards (dark-mode aware).
- **Coming Soon (Rolling 90-Day Scanner)**: Automatically scans upcoming LEGO releases within the next 90 days priced over $50 for ages 12+, with wave/theme filters, LEGO.com links, and 1-tap Add to Vault pre-fill.
- **QR & Barcode Scanner**: Camera scanner for LEGO instruction manual QR codes (with 1-tap LEGO Insiders points passthrough) and box UPC/EAN barcodes.
- **Dark Mode & Settings**: Light / Dark / Auto theme modes, CSV/JSON collection export, Bag-Weight Repackaging Logs, and a "Say hi to Chris" animated minifigure cameo.
- **Cloud Sync**: Google Sign-In via Firebase Auth and per-user Firestore persistence with security rules.

## Local Development

```bash
bun install
bun run dev
```

To run the production build locally:

```bash
bun run build
npm start
```

The Express server (`server.js`) serves the built Vite app from `dist/` and exposes:
- `GET /api/health` — service health check
- `GET /api/coming-soon` — rolling 90-day live release scanner (`?refresh=1` to force rescan)
- `GET /api/lookup-set/:setNum` — set metadata lookup
- `POST /api/resolve-scan` — LEGO QR / UPC / set number resolver

## Tech Stack

- **Frontend**: React 18, TypeScript, Vite, Chart.js (`react-chartjs-2`), Lucide Icons, `@zxing/browser`
- **Backend**: Node.js 22, Express
- **Auth & Database**: Firebase Auth (Google Sign-In) & Cloud Firestore (`firestore.rules`)
