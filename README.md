<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/logo-light.svg" />
  <img alt="CashWarden" src="docs/logo-light.svg" width="320" />
</picture>

**Offline-first consumer protection vault for Android.**  
Scan bills and warranties, catch hidden fine-print traps, detect billing errors, and generate ready-to-send claim kits, all encrypted on your device with zero mandatory servers.

[![Website](https://img.shields.io/badge/Website-Live%20Page-14452F?style=for-the-badge)](https://lazy-yr.github.io/CashWarden/)
[![Platform](https://img.shields.io/badge/Platform-Android%20(Capacitor%209)-14452F?style=for-the-badge&logo=android&logoColor=white)](https://github.com/Lazy-YR/CashWarden/releases/latest)
[![Stack](https://img.shields.io/badge/React%20%2B%20TypeScript-Vite%20%2B%20Tailwind-2B3F6B?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)
[![OCR](https://img.shields.io/badge/On--Device%20OCR-Google%20ML%20Kit-A06407?style=for-the-badge&logo=google&logoColor=white)](https://developers.google.com/ml-kit)
[![License](https://img.shields.io/badge/License-MIT%20FOSS-16794B?style=for-the-badge)](LICENSE)

</div>

---

## Why CashWarden?

Indian households lose thousands of rupees every year to faded thermal receipts, forgotten warranty expiries, silent auto-renewing UPI mandates, duplicate billing charges, and buried return-policy fine print. Most existing expense trackers require cloud accounts, bank logins, or paid subscriptions just to store basic records.

**CashWarden** handles this directly on your phone:
- **Zero cloud lock-in, zero OPEX:** Your bills, warranty cards, and statements stay encrypted locally on your device.
- **Built for India first:** Understands `₹` / `Rs.` / `INR`, `DD/MM/YYYY` dates, GST vs. Grand Total rows, English and Devanagari (Hindi/Marathi) bills, 17 languages, and links directly to the **National Consumer Helpline (1915)**.
- **Works in Airplane Mode:** Scanning, OCR, red-flag detection, anomaly alerts, claim kits, and dispute drafting all run offline.

---

## Key Features

### Smart Capture & Multi-Format Import
- **Native Document Scanner:** Uses Google ML Kit Document Scanner on Android for automatic edge detection, perspective flattening, finger/stain removal, and multi-page scanning (up to 5 pages per scan), with a native hardware camera fallback (`saveToGallery: false` so receipts never clutter your photo gallery).
- **In-App Crop, Rotate & Local Shadow Removal:** Imported photos open in a 4-corner touch editor with an **Enhance Ink** filter using integral-image local illumination normalization to clean up desk shadows, yellow room lighting, and faint thermal or pencil bills.
- **Multi-Page PDFs & Bank Statements:** Extracts text from digital PDFs, runs offline ML Kit OCR across up to 5 pages of scanned-image PDFs, and parses CSV/XLSX bank statements and UPI screenshots.
- **Share Sheet & Manual Entry:** Share SMS or WhatsApp purchase messages straight into CashWarden or log items manually.

### Automated Indian Document Parser (8 Categories)
Automatically classifies and fills structured fields across **Warranties, Subscriptions, Return Windows, Gift Cards, Insurance, AMCs, Medicines, and Renewals/Bills**:
- Separates **Grand Total** from GST, labour charges, and sub-totals.
- Repairs common OCR date and decimal glitches (`DD/MM/YYYY` Indian ordering) and calculates expiry dates from warranty durations.
- Context-aware brand detection prevents spare parts or addresses from false-matching appliance brands.
- Captures serial numbers, IMEI, chassis/engine numbers, invoice numbers, and customer care phone or email contacts.

### Guard: Fine-Print Red Flags & Billing Alerts
- **12 Localized Red-Flag Rules:** Detects *No return/refund*, *Short return windows*, *Auto-renewal / UPI mandates*, *Free trial traps*, *Advance cancellation notice*, *Physical/liquid damage exclusions*, *Unauthorized repair voiding*, *Registration deadlines*, *Original box/invoice rules*, *Restocking/handling fees*, *Hidden extra charges*, and *Short gift card validity*.
- **Offline Action Plan:** Prioritizes the highest-risk clauses across all saved items in your chosen language.
- **Statement Anomaly Engine:** Automatically flags **duplicate charges**, **repeated same-month charges**, and **sudden bill spikes** against historical averages, and tracks total money saved as alerts are resolved.
- **1-Tap Billing Dispute Drafter:** Generates an editable, ready-to-copy or share refund/dispute message offline for any open alert.

### Instant Warranty Claim Kits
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
| **Tier 2 · Cloud Vision & AI (BYOK)** | Strictly optional; user brings their own API key | Google Gemini (`gemini-2.5-flash`), OpenAI (`gpt-4.1-mini`), Anthropic (`claude-sonnet-4-5`), or custom OpenAI-compatible endpoint | Direct structured Vision extraction from messy handwritten *kachcha* bills (with optional **Auto-use Vision on photos** and automatic offline fallback) and deep fine-print explanations |

### Engineering Note: Why 2 Tiers Instead of an In-WebView Local LLM?
Earlier development builds tested running quantized local LLMs (`WebLLM` and `Transformers.js` with `Qwen2.5-0.5B` and `SmolLM2-360M`) directly inside Android System WebView. Real-device testing on a flagship **Samsung Galaxy S23 (Snapdragon 8 Gen 2, Adreno 740, 8 GB RAM)** revealed two hard platform bottlenecks:
1. WebGPU compute shaders inside Android System WebView trigger Qualcomm Adreno Vulkan driver faults.
2. CPU WebAssembly inference inside WebView creates heavy RAM spikes and latency unsuitable for everyday mobile UX.

Consolidating around **native Android ML Kit neural models, deterministic offline drafting, and optional BYOK Vision** eliminated all crashes, reduced bundle bloat, kept the app 100% zero-OPEX, and preserved smooth offline performance across both budget and flagship devices. True local LLM support is scoped cleanly for v2 via a native Kotlin **MediaPipe / LiteRT** bridge outside WebView.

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

| Home & Vault | Document Scanner & Review | Guard Red Flags & Alerts | Warranty Claim Kit |
| :---: | :---: | :---: | :---: |
| ![Home](docs/screenshots/home.png) | ![Scan](docs/screenshots/scan.png) | ![Guard](docs/screenshots/guard.png) | ![Claim Kit](docs/screenshots/claim-kit.png) |

---

## Tech Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Framer Motion, Lucide Icons
- **Mobile Runtime:** Capacitor 9 (Android, with iOS planned)
- **Native Plugins:**
  - `@capgo/capacitor-document-scanner` (Google ML Kit Document Scanner)
  - `@capgo/capacitor-ocr` + `com.google.mlkit:text-recognition-devanagari:16.0.1`
  - `@capacitor/camera` (hardware camera fallback)
  - Native Biometrics, Local Notifications, File Export, and Android Share bridges
- **Document Processing:** `pdfjs-dist` (PDF text and canvas rendering), spreadsheet CSV/XLSX reader, `tesseract.js` (browser fallback)

---

## Getting Started

### Prerequisites
- Node.js 20+ and npm
- Android Studio (with Android SDK & JDK 17+) for building the Android APK

### 1. Clone & Install
```bash
git clone https://github.com/Lazy-YR/CashWarden.git
cd CashWarden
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
├── components/           # Reusable UI primitives, ItemForm, ItemCard, RedFlagCard
├── lib/
│   ├── ai.ts             # Tier 2 optional BYOK Cloud AI & structured Vision extraction
│   ├── alerts.ts         # Duplicate, repeat, and bill-spike anomaly engine
│   ├── capacitorBridge.ts # Native Android bridges (share, save, biometrics, notifications)
│   ├── ocr.ts            # Native ML Kit OCR (Latin + Devanagari) & local illumination filter
│   ├── offlineAssistant.ts # Instant offline Claim Kit, Dispute, and Action Plan drafters
│   ├── parsers.ts        # Indian receipt, warranty, UPI, and bank statement parsers
│   ├── pdf.ts            # Digital PDF extraction & multi-page canvas renderer
│   ├── redFlags.ts       # 12 localized consumer fine-print red-flag rules
│   └── sheets.ts         # CSV / XLSX statement reader
├── screens/              # Home, Vault, Guard, AddFlow, ClaimKit, DocumentViewer, Settings
├── state/                # Encrypted local AppContext & vault persistence
└── types.ts              # Core TypeScript data models
```

---

## Future Roadmap & Open-Source Commitment

CashWarden follows an **open-core, FOSS-first model** inspired by privacy projects like Bitwarden and Standard Notes. Every core offline feature (document scanning, on-device OCR, parsing, red-flag detection, anomaly alerts, claim kits, local encrypted backups, and Bring-Your-Own-Key Vision) will remain **100% free, open-source under the MIT License, and fully usable without an account or internet connection**.

Nothing currently free will ever be moved behind a paywall. Planned future additions focus on platform expansion and optional hosted infrastructure that genuinely carries ongoing server costs:

- [ ] **iOS Support (iPhone & iPad):** Bring the same offline-first Capacitor 9 app to iOS using Apple VisionKit Document Scanner, native Apple Vision OCR, and Face ID / Keychain vault encryption.
- [ ] **Global Localization Settings:** Add selectable region presets inside Settings for currency (`₹`, `$`, `€`, `£`), date formats (`DD/MM/YYYY` or `MM/DD/YYYY`), regional statement templates, and built-in local consumer protection helplines (such as 1915 in India, FTC/CFPB in the US, and Citizens Advice in the UK).
- [ ] **Optional CashWarden Pro (Hosted Convenience Tier):** An affordable, strictly opt-in subscription that pays only for real cloud infrastructure costs:
  - End-to-end encrypted multi-device sync and shared family vaults (zero-knowledge: CashWarden servers never see your unencrypted bills or keys).
  - Managed Cloud Vision credits for messy handwritten bills so non-technical users do not have to set up or manage their own API keys (while power users can always keep using BYOK or self-hosted options for free).
- [ ] **Native On-Device Local LLM (v2):** Run a local language model natively in Kotlin/Swift via **MediaPipe / LiteRT** (outside WebView) for offline "Ask This Document" Q&A on multi-page insurance and warranty PDFs.
- [ ] **Smart Merchant Normalization & Store Releases:** Clean up raw UPI/bank narrations automatically and publish signed builds on the Google Play Store and Apple App Store.

---

## License

This project is open source under the [MIT License](LICENSE).
