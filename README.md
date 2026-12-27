# Google Maps Lead Puller (Chrome / Opera GX Extension)

A Manifest V3 browser extension that searches **Google Maps** by niche & strict location (including full Toronto & GTA postal-code/city detection), opens each shop's **website first** to extract **Phone, Email & Facebook link** (with Google Maps fallback), deduplicates multi-city branches of the same company, streams leads live one-by-one, and copies cleanly in 1 click for **Google Sheets (`Ctrl+V`)**.

## Extracted Columns (Google Sheets Order)
1. **Name**
2. **Phone Number** *(100% Must)*
3. **Email**
4. **Facebook Link**
5. **Address** *(100% Must)*

---

## First-Time Setup (Recommended: Git — Easy Future Updates)

1. Install [Git](https://git-scm.com/downloads) (one-time) and run in Command Prompt / PowerShell:
   ```bash
   git clone https://github.com/superaminul/gmaps-lead-puller.git
   ```
2. Open **Chrome** (`chrome://extensions`) or **Opera GX** (`opera://extensions`).
3. Turn **ON** **Developer mode** (top-right toggle).
4. Click **Load unpacked** (top-left) and select the cloned `gmaps-lead-puller` folder.
5. Pin **Google Maps Lead Puller** to your browser toolbar, click it, and press **Open Dashboard / Priority List** or **Start Pulling Now**.

*(Without Git: Click the green **Code → Download ZIP** button on GitHub, extract the folder, and load it via **Load unpacked**.)*

---

## How to Get Future Updates (2 Seconds)

Whenever a new update is pushed to this GitHub repo:
1. Open your `gmaps-lead-puller` folder and double-click **`UPDATE.bat`** (or run `git pull`).
2. Go to `chrome://extensions` (or `opera://extensions`) and click **Reload (↻)** on **Google Maps Lead Puller**.

That's it—no need to resend files or reinstall!

---

## Key Features
- **Website-First Extraction**: Opens each business's website (and Contact/About page if needed) to pull Phone, Email, and Facebook link, falling back seamlessly to Google Maps data when no website exists.
- **Strict Toronto / GTA & Multi-City Filtering**: Automatically recognizes Toronto & all GTA municipalities, neighbourhoods, and official GTA postal codes (`M*`, `L1*`, `L3P–Z`, `L4*`, `L5*`, `L6*`, `L7*`, `L9*`, `L0*`).
- **Cross-City Brand Deduplication**: Picks only **1 branch per company** across GTA cities (e.g. skips `"Super Car Shop Mississauga"` if `"Super Car Shop Toronto"` was already collected, plus shared website domain & phone dedupe).
- **Smart Continuation**: Remembers previously pulled shops so clicking **Start Puller** again automatically scrolls past them and pulls fresh **NEW** leads (click **Reset Seen** to start fresh from #1).
- **Background-Safe Mode**: Runs silently while you work in other tabs or apps without stealing focus.
- **1-Click Google Sheets Copy**: Copies clean Tab-Separated Values (`TSV`) or exports `.csv`.
