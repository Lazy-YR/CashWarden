<div align="center">

# 🛡️ CashWarden

**Offline-first consumer protection vault for Indian households.**  
Scan bills & warranties, catch hidden fine-print traps, detect billing errors, and generate ready-to-send claim kits — all encrypted on your device with zero mandatory servers.

[![Platform](https://img.shields.io/badge/Platform-Android%20(Capacitor%209)-14452F?style=for-the-badge&logo=android&logoColor=white)](https://capacitorjs.com/)
[![Stack](https://img.shields.io/badge/React%20%2B%20TypeScript-Vite%20%2B%20Tailwind-2B3F6B?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)
[![OCR](https://img.shields.io/badge/On--Device%20OCR-Google%20ML%20Kit-A06407?style=for-the-badge&logo=google&logoColor=white)](https://developers.google.com/ml-kit)
[![Offline](https://img.shields.io/badge/Offline--First-100%25%20Local%20Vault-14452F?style=for-the-badge)](#privacy--security)

</div>

---

## Why CashWarden?

Indian households lose thousands of rupees every year to faded thermal receipts, forgotten warranty expiries, silent auto-renewing UPI mandates, duplicate billing charges, and buried return-policy fine print. Existing expense trackers demand cloud accounts, bank logins, or paid subscriptions.

**CashWarden** solves this completely on-device:
- **Zero cloud lock-in, zero OPEX:** Your bills, warranty cards, and statements stay encrypted on your phone.
- **Built for India:** Understands `₹` / `Rs.` / `INR`, `DD/MM/YYYY` dates, GST vs. Grand Total rows, English + Devanagari (Hindi/Marathi) bills, 17 languages, and links directly to the **National Consumer Helpline (1915)**.
- **Works in Airplane Mode:** Scanning, OCR, red-flag detection, anomaly alerts, claim kits, and dispute drafting all run offline.

---

## Key Features

### 📄 Smart Capture & Multi-Format Import
- **Native Document Scanner:** Uses Google ML Kit Document Scanner on Android for automatic edge detection, perspective flattening, finger/stain removal, and multi-page scanning (up to 5 pages per scan), with a native hardware camera fallback (`saveToGallery: false` so receipts never clutter your photo gallery).
- **In-App Crop, Rotate & Local Shadow Removal:** Imported photos open in a 4-corner touch editor with an **Enhance Ink** filter using integral-image local illumination normalization to clean up desk shadows, yellow room lighting, and faint thermal/pencil bills.
- **Multi-Page PDFs & Bank Statements:** Extracts text from digital PDFs, runs offline ML Kit OCR across up to 5 pages of scanned-image PDFs, and parses CSV/XLSX bank statements and UPI screenshots.
- **Share Sheet & Manual Entry:** Share SMS or WhatsApp purchase messages straight into CashWarden or log items manually.

### 🗂️ Automated Indian Document Parser (8 Categories)
Automatically classifies and populates structured fields across **Warranties, Subscriptions, Return Windows, Gift Cards, Insurance, AMCs, Medicines, and Renewals/Bills**:
- Separates **Grand Total** from GST, labour charges, and sub-totals.
- Repairs common OCR date/decimal glitches (`DD/MM/YYYY` Indian ordering) and calculates expiry dates from warranty durations.
- Context-aware brand detection prevents spare parts or addresses from false-matching appliance brands.
- Captures serial numbers, IMEI, chassis/engine numbers, invoice numbers, and customer care phone/email contacts.

### 🚨 Guard: Fine-Print Red Flags & Billing Alerts
- **12 Localized Red-Flag Rules:** Detects *No return/refund*, *Short return windows*, *Auto-renewal / UPI mandates*, *Free trial traps*, *Advance cancellation notice*, *Physical/liquid damage exclusions*, *Unauthorized repair voiding*, *Registration deadlines*, *Original box/invoice rules*, *Restocking/handling fees*, *Hidden extra charges*, and *Short gift card validity*.
- **Offline Action Plan:** Prioritizes the highest-risk clauses across all saved items in your chosen language.
- **Statement Anomaly Engine:** Automatically flags **duplicate charges**, **repeated same-month charges**, and **sudden bill spikes** against historical averages, and tracks total money saved as alerts are resolved.
- **1-Tap Billing Dispute Drafter:** Generates an editable, ready-to-copy or share refund/dispute message offline for any open alert.

### 🧰 Instant Warranty Claim Kits
- Combines product details, serial/chassis ID, purchase date, invoice amount, remaining warranty days, linked bill/PDF previews, and tap-to-call/email support links in one view.
- **Tailored Claim Letter Generator:** Enter a short description of what broke to generate a firm, polite claim message referencing the **National Consumer Helpline (`1915` / `consumerhelpline.gov.in`)**, ready to copy, share natively, or export as a `.txt` Claim Packet.

---

## Architecture: Unified 2-Tier AI & OCR Engine

```mermaid
flowchart TD
    A[Camera / ML Kit Doc Scanner / Gallery / PDF / CSV / Share] --> B{File Type}
    B -->|Image / Scanned PDF| C[Tier 1: Native Google ML Kit OCR<br/>Latin + Devanagari · Zero Double-JPEG]
    B -->|Digital PDF / CSV / XLSX| D[Local PDF.js & Spreadsheet Extractor]
    C --> E[Indian Document Parser<br/>8 Categories · Dates · GST vs Grand Total]
    D --> E
    E --> F[Guard Engine<br/>12 Red-Flag Rules + Duplicate/Spike Alerts]
    F --> G[Offline Claim Kit & Billing Dispute Drafter]
    G --> H[(AES Encrypted Local Vault<br/>PIN + Biometrics)]
    A -. Optional Opt-In BYOK Key .-> I[Tier 2: Cloud Vision & AI<br/>Gemini / OpenAI / Anthropic]
    I -. Direct Structured Extraction<br/>for Handwritten Bills .-> E
```

| Tier | Mode | Powered By | Best For |
| :--- | :--- | :--- | :--- |
| **Tier 1 · Built-in On-Device Engine** | Always active, 100% offline, zero extra downloads | Google ML Kit Document Scanner, ML Kit OCR (Latin + Devanagari), local illumination filter, deterministic Indian parser, Guard engine, offline claim & dispute drafter | Printed invoices, thermal receipts, PDFs, bank statements, UPI screenshots, red flags, and instant offline claims on every Android device |
| **Tier 2 · Cloud Vision & AI (BYOK)** | Strictly optional; user brings their own API key | Google Gemini (`gemini-2.5-flash`), OpenAI (`gpt-4.1-mini`), Anthropic (`claude-sonnet-4-5`), or custom OpenAI-compatible endpoint | Direct structured Vision extraction from messy handwritten *kachcha* bills (with optional **Auto-use Vision on photos** + automatic offline fallback) and deep fine-print explanations |

### Engineering Note: Why 2 Tiers Instead of an In-WebView Local LLM?
Earlier development builds tested running quantized local LLMs (`WebLLM` / `Transformers.js` with `Qwen2.5-0.5B` and `SmolLM2-360M`) directly inside Android System WebView. Real-device testing on a flagship **Samsung Galaxy S23 (Snapdragon 8 Gen 2, Adreno 740, 8 GB RAM)** revealed two hard platform bottlenecks:
1. WebGPU compute shaders inside Android System WebView trigger Qualcomm Adreno Vulkan driver faults.
2. CPU WebAssembly inference inside WebView creates heavy RAM spikes and latency unsuitable for everyday mobile UX.

Consolidating around **native Android ML Kit neural models + deterministic offline drafting + optional BYOK Vision** eliminated all crashes, reduced bundle bloat, kept the app 100% zero-OPEX, and preserved smooth offline performance across both budget and flagship devices. True local LLM support is scoped cleanly for v2 via a native Kotlin **MediaPipe / LiteRT** bridge outside WebView.

---

## Privacy & Security

- **Local-Only Encrypted Storage:** All documents, parsed items, alerts, and optional BYOK keys stay on-device.
- **App Lock:** 4- or 6-digit PIN with KDF key wrapping, native Android **Biometric unlock**, and configurable auto-lock (default 5 minutes).
- **Encrypted Snapshots:** Scheduled local encrypted backups (`24h`, `weekly`, or `monthly`).
- **Multi-Profile Support:** Separate encrypted spaces for family members with Indian-themed avatar presets.
- **No Gallery Leakage:** Native camera captures keep receipts strictly inside app storage.

---

## Localization & Accessibility

- **17 Languages:** English plus Hindi, Telugu, Tamil, Marathi, Kannada, Bengali, Gujarati, Malayalam, Punjabi, Odia, Urdu, Sanskrit, Maithili, Bhili, Santali, and Assamese (with localized red-flag titles and explanations).
- **Customizable UI:** Light, Dark, and System themes, 5 accent palettes (*Forest, Terracotta, Indigo, Marigold, Slate*), 4 text-size scales, 3 motion presets, native Android back-gesture navigation, and category-aware local deadline reminder notifications.

---

## Screenshots

> Add your phone screenshots inside `docs/screenshots/` and update the filenames below.

| Home & Vault | Document Scanner & Review | Guard Red Flags & Alerts | Warranty Claim Kit |
| :---: | :---: | :---: | :---: |
| ![Home](docs/screenshots/home.png) | ![Scan](docs/screenshots/scan.png) | ![Guard](docs/screenshots/guard.png) | ![Claim Kit](docs/screenshots/claim-kit.png) |

---

## Tech Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Framer Motion, Lucide Icons
- **Mobile Runtime:** Capacitor 9 (Android)
- **Native Plugins:**
  - `@capgo/capacitor-document-scanner` (Google ML Kit Document Scanner)
  - `@capgo/capacitor-ocr` + `com.google.mlkit:text-recognition-devanagari:16.0.1`
  - `@capacitor/camera` (hardware camera fallback)
  - Native Biometrics, Local Notifications, File Export, and Android Share bridges
- **Document Processing:** `pdfjs-dist` (PDF text + canvas rendering), spreadsheet CSV/XLSX reader, `tesseract.js` (browser fallback)

---

## Getting Started

### Prerequisites
- Node.js 20+ and npm
- Android Studio (with Android SDK & JDK 17+) for building the Android APK

### 1. Clone & Install
```bash
git clone https://github.com/<your-username>/<your-repo>.git
cd <your-repo>
npm install
```

### 2. Run in Browser (Web Dev Mode)
```bash
npm run dev
```

### 3. Build & Sync Android APK
```bash
npm run build
npx cap sync
```
Then open the `android/` folder in **Android Studio**, let Gradle sync, and run:  
**Build -> Build App Bundle(s) / APK(s) -> Build APK(s)**  
The output APK will be located at `android/app/build/outputs/apk/debug/app-debug.apk`.

---

## Project Structure

```text
src/
├── components/        # Reusable UI primitives, ItemForm, ItemCard, RedFlagCard
├── lib/
│   ├── ai.ts          # Tier 2 optional BYOK Cloud AI & structured Vision extraction
│   ├── alerts.ts      # Duplicate, repeat, and bill-spike anomaly engine
│   ├── capacitorBridge.ts # Native Android bridges (share, save, biometrics, notifications)
│   ├── ocr.ts         # Native ML Kit OCR (Latin + Devanagari) & local illumination filter
│   ├── offlineAssistant.ts # Instant offline Claim Kit, Dispute, and Action Plan drafters
│   ├── parsers.ts     # Indian receipt, warranty, UPI, and bank statement parsers
│   ├── pdf.ts         # Digital PDF extraction & multi-page canvas renderer
│   ├── redFlags.ts    # 12 localized consumer fine-print red-flag rules
│   └── sheets.ts      # CSV / XLSX statement reader
├── screens/           # Home, Vault, Guard, AddFlow, ClaimKit, DocumentViewer, Settings
├── state/             # Encrypted local AppContext & vault persistence
└── types.ts           # Core TypeScript data models
```

---

## Roadmap (v2)

- [ ] Native Kotlin **MediaPipe / LiteRT** local LLM plugin (running outside WebView for true offline generative Q&A)
- [ ] **"Ask This Document"** semantic Q&A on multi-page insurance & warranty PDFs
- [ ] Automatic bank statement merchant normalization for messy UPI narrations
- [ ] Signed Play Store release bundle (`.aab`)

---

## License

This project is open source under the [MIT License](LICENSE).
