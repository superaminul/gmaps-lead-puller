# Google Maps Lead Puller

[![Download Website](https://img.shields.io/badge/Download%20Website-Open%20Live%20Page-10b981?style=for-the-badge)](https://superaminul.github.io/gmaps-lead-puller/)
[![Latest Release](https://img.shields.io/github/v/release/superaminul/gmaps-lead-puller?style=for-the-badge&color=0284c7&label=Latest%20ZIP)](https://github.com/superaminul/gmaps-lead-puller/releases/latest)
![Browser Support](https://img.shields.io/badge/Browser-Chrome%20%7C%20Opera%20GX%20%7C%20Edge%20%7C%20Brave-334155?style=for-the-badge)

A Manifest V3 browser extension that searches **Google Maps** by niche & strict location, opens each shop's **website first** to pull **Phone, Email & Facebook link** (with Google Maps fallback), removes duplicate multi-city branches of the same company, runs silently in the background, and copies cleanly in 1 click into **Google Sheets (`Ctrl+V`)**.

| Column | Field | Requirement |
| :---: | :--- | :--- |
| **A** | **Name** | Business name |
| **B** | **Phone Number** | **100% Must** (Website first → Maps fallback) |
| **C** | **Email** | Pulled from website & Contact/About page |
| **D** | **Facebook Link** | Pulled from website → Maps fallback |
| **E** | **Address** | **100% Must** (Strict location verified) |

---

## Quick Install (No Git Required — 30 Seconds)

### Option 1: Download Ready-to-Use ZIP (Easiest)
1. Click **[Download Latest Release (.zip)](https://github.com/superaminul/gmaps-lead-puller/releases/latest)** and download `gmaps-lead-puller-v*.zip`.
2. Extract the ZIP to a permanent folder (e.g. `Documents\gmaps-lead-puller`).
3. Open **Chrome** (`chrome://extensions`) or **Opera GX** (`opera://extensions`).
4. Turn **ON** **Developer mode** (top-right toggle).
5. Click **Load unpacked** → select the extracted `gmaps-lead-puller` folder.
6. Pin **Google Maps Lead Puller** to your toolbar and click it to start!

### Option 2: 1-Line Windows PowerShell Install
Open **PowerShell** and paste this single line—it downloads and extracts straight into `Documents\gmaps-lead-puller`:
```powershell
$d="$HOME\Documents\gmaps-lead-puller"; New-Item -ItemType Directory -Force $d | Out-Null; $z="$env:TEMP\gmlp.zip"; Invoke-WebRequest "https://github.com/superaminul/gmaps-lead-puller/releases/latest/download/gmaps-lead-puller.zip" -OutFile $z; Expand-Archive $z $d -Force; Remove-Item $z; explorer $d
```
Then load `Documents\gmaps-lead-puller` via **Load unpacked** in `chrome://extensions` or `opera://extensions`.

---

## 1-Click Future Updates (Built-In!)

The dashboard automatically checks GitHub and shows an **`⬆ Update Available`** badge whenever a new version is released.

To update in **2 seconds** (works **with or without Git**):
1. Double-click **`UPDATE.bat`** inside your `gmaps-lead-puller` folder.
2. Open `chrome://extensions` (or `opera://extensions`) and click **Reload (↻)** on **Google Maps Lead Puller**.

No reinstalling, no losing your saved leads, and no need to resend files!

---

## Features
- **Website-First Enrichment**: Checks each shop's website (and Contact/About page if Email/Facebook is missing on the homepage) before falling back to Google Maps.
- **Strict Toronto / GTA & Multi-City Filter**: Automatically recognizes all Toronto & GTA municipalities, neighbourhoods, and official GTA postal codes (`M*`, `L1*`, `L3P–Z`, `L4*`, `L5*`, `L6*`, `L7*`, `L9*`, `L0*`) while blocking out-of-area results.
- **Cross-City Brand Deduplication**: Picks only **1 branch per company** across GTA cities (e.g. skips `"Super Car Shop Mississauga"` if `"Super Car Shop Toronto"` is already saved, plus shared company domain & phone deduplication).
- **Smart Continuation**: Remembers previously pulled shops so running again skips straight to fresh **NEW** leads (use **Reset Seen** to start over from #1).
- **Background-Safe Mode**: Runs smoothly without stealing focus while you work in other tabs or apps.
- **Priority List (Batch) + 1-Click Google Sheets Copy**: Paste multiple `category | location` lines, copy clean TSV straight into Google Sheets (`Ctrl+V`), or export CSV.
