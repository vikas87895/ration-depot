# 🇮🇳 Ration Depot Token & Queue Manager

**Serving by Vikas, S/o Kamlesh Kumar — to Nation**
100% FREE: GitHub Pages (frontend) + Google Sheets + Google Apps Script (backend). Koi paid tool/API nahi.

## Files
| File | Kaam |
|---|---|
| `Code.gs` | Google Apps Script backend (Sheet + Web App API, LockService) |
| `index.html`, `style.css`, `app.js` | Mobile-first frontend (Tiranga theme) |
| `sw.js` | Chhota service worker (Android par notification dikhane ke liye) |

## Sheet structure (setup() khud bana dega)

**Config** (Key | Value | Note)
`DEALER_ID`, `DEALER_PASS`, `DEPOT_NAME`, `STATUS` (OPEN/PAUSED/CLOSED), `PAUSE_REASON`, `SESSION`, `SESSION_DATE`, `NEXT_NO`, `CURRENT_NO`, `LAST_NEXT_AT`, `INTERVALS`, `AVG_SEC`, `DEFAULT_SEC` (180), `MAX_GAP_SEC` (900 = 15 min), `CLOSE_TIME` (auto band hone ka time, HH:MM 24 ghante, khali = band), `LAST_AUTOCLOSE_DATE`, aur items: `ITEM_Gehu = YES`, `ITEM_Chawal = YES`, ... (YES = available, NO = nahi).

**Tokens**
`TokenId | Session | TokenNo | Name | Last4 | ForWhom | BufferMin | Status | Carryover | BookedAt | CalledAt | DoneAt | Note`
Status: `WAITING`, `SERVING`, `DONE`, `SKIPPED`, `CARRYOVER`, `CANCELLED`.

**Logs** — `Time | Session | Action | TokenNo | Detail` (har booking, next, skip, status change ka record).

## Setup (10 minute)

### 1) Google Sheet + Script
1. Naya Google Sheet banao (sheets.google.com).
2. **Extensions → Apps Script** kholo. Purana code hata kar `Code.gs` ka poora code paste karo. Save.
3. Upar function list se **`setup`** chuno → **Run** (permission maango to Allow karo). Ab Config, Tokens, Logs sheets ban jayengi, aur auto-close ke liye har 5 minute ka free time trigger bhi (permission Allow karna).
4. **Config** sheet mein `DEALER_ID` aur `DEALER_PASS` apne hisaab se badlo (**zaroor**).
5. **Deploy → New deployment → ⚙ Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Deploy → **Web app URL** copy karo (`https://script.google.com/macros/s/.../exec`).
6. Browser mein wo URL kholo — `{"ok":true,"msg":"Ration Depot API chal rahi hai..."}` dikhna chahiye.

> Code.gs mein kuch badlo to: Deploy → Manage deployments → ✏ Edit → Version: **New version** → Deploy (URL wahi rahega).

### 2) Frontend
1. `app.js` ke bilkul upar `API_URL` mein apna Web App URL paste karo.
2. GitHub par naya repo banao → `index.html`, `style.css`, `app.js`, `sw.js` upload karo.
3. Repo **Settings → Pages → Branch: main / root** → Save. Kuch der mein link mil jayega (`https://username.github.io/repo/`).
4. **Dealer Panel:** wahi link + `#dealer` (jaise `.../repo/#dealer`) ya page ke neeche “Dealer Login”.

## Kaise chalta hai
- **Depot Status:** OPEN / PAUSED (karan likhna zaroori — sabko dikhta hai, booking band) / CLOSED (“Aaj Depot Band Hai”).
- **Items:** Dealer panel se har item ON/OFF karo, naya item jodo, ya hatao.
- **Token booking:** 4 ank (leading zero bhi chalega), Khud / Padosi-Bujurg, alert buffer 5/10/15/20/30 min. Ek session mein ek 4 ank par ek hi active token. Ek phone par max 5 token (padosi ke liye alag). Data localStorage mein save rehta hai.
- **ETA:** “NEXT TOKEN” ke time-stamps se pichhle 10 intervals ka rolling average. 15 min se bade gap (light/break) ginte nahi; PAUSE ke baad resume par bhi pehla gap ginta nahi.
- **Alert:** ETA ≤ buffer hone par flashing banner + chime + vibration + notification. Number aane par bhi alert. “Test Sound/Alert” button se check karo.
- **Skip:** abhi wale token ko (ya koi counter par nahi to agle ko) “Skipped” list mein bhejta hai. Token khatam nahi hota. Aane par dealer **Wapas bulao** dabata hai ya user apne phone par **Main aa gaya** dabata hai. Number wahi rehta hai, isliye agar woh abhi ke number se chhota hai to queue mein sabse pehle aata hai.
- **Carryover (automatic):** jab dealer depot ko **CLOSED** karta hai, ya Config ke `CLOSE_TIME` (jaise 17:00) par depot apne aap band hota hai, tab bache hue sab WAITING + Skipped tokens Carryover ho jate hain. Galti se CLOSED kiya aur wapas OPEN kiya to woh tokens wapas queue mein aa jate hain.
- **New Day Reset:** bache hue WAITING + SKIPPED + CARRYOVER tokens naye session mein sabse aage (⭐ Priority Carryover), numbering 1 se unhi se shuru; naye token unke baad. Users ka token number automatically update ho jata hai. Status (OPEN/CLOSED) reset se nahi badalta — subah Dealer khud OPEN kare.

## Dhyan dene wali baatein (honest limits of free tools)
- **Notification/awaaz tab hi aate hain jab user ka browser page khula ho** (background mein bhi chal sakta hai, par phone lock hone par kuch phones browser ko rok dete hain). Free setup mein server-push nahi hai. App screen-awake rakhne ki koshish karta hai (Wake Lock). iPhone par notification ke liye “Add to Home Screen” karna padta hai.
- Browser awaaz tabhi bajata hai jab user ne page par ek baar tap kiya ho (token lete waqt ho jata hai).
- **Google quota:** Apps Script free hai par limit hoti hai. Status 6 sec cache hota hai aur page 15 sec mein refresh hota hai. Bahut zyada logon ke liye `POLL_MS` (app.js) badha do (jaise 20000–30000).
- Dealer password Config sheet mein plain text hai — sheet ko sirf dealer ke account tak share rakho. Is sheet ka Edit access kisi ko mat do.
- Ye sirf aapka andaza (ETA) hai, pakka time nahi.

## 🎬 Animated Tour (Hindi awaaz ke saath)
- `tour.html` kholo (double-click ya GitHub Pages par `.../tour.html`) aur **Tour Shuru Karo** dabao.
- Tour mein **asli app** phone frame ke andar chalti dikhti hai (real `style.css` + `app.js`), aur ek chhota **mock server** hai, isliye Google Sheet ya API_URL ki zaroorat nahi, aur real data/tokens ko kuch nahi hota.
- Hindi awaaz browser ki free Text-to-Speech se aati hai. Sabse achhi awaaz: **Chrome → “Google हिन्दी”**, **Edge → “Microsoft Swara / Madhur (Natural)”**. Upar “awaaz” button se doosri voice chun sakte ho.
- Tour ki 3 files saath rakho: `tour.html`, `tour-demo.html`, `demo-app.js` (+ `style.css`, `sw.js`). `demo-app.js` asli `app.js` ki copy hai (sirf API_URL demo wala). Agar aap `app.js` badlo to tour mein purana version dikhega; naya dikhana ho to `app.js` ko `demo-app.js` naam se copy karke wahi `API_URL` line demo wali rakho.
- Tour ko `file://` se seedha khologe to bhi chalta hai, par GitHub Pages / koi bhi http server par sabse achha.

## 📱 Android se GitHub par zip direct unzip (bina computer ke)
1. GitHub par naya **Public** repo banao.
2. **Add file → Create new file** → naam: `.github/workflows/unzip.yml` → `unzip.yml` ka text paste → Commit.
3. **Add file → Upload files** → `Ration-Depot-Token-App.zip` upload karo → Commit.
4. **Actions** tab mein “Unzip ZIP files” 1 minute mein chalega aur sab files repo ke root mein aa jayengi (zip hat jayegi).
5. Settings → Pages → main / root → Save.

## ⏰ Depot ka Open/Close time (website se)
- **Dealer Panel → “⏰ Depot Time”** mein khulne aur band hone ka time daalo → **Time Save Karo**. Sheet kholne ki zaroorat nahi (Config mein `OPEN_TIME` / `CLOSE_TIME` apne aap badal jate hain).
- Band hone ke time par depot apne aap **CLOSED**, bache tokens **Carryover**. Khulne ke time par apne aap **OPEN**, aur nayi tareekh ho to **New Day Reset** bhi apne aap (carryover tokens sabse aage).
- Dono khali chhodo to auto open/close band. Dealer manual OPEN/CLOSED kabhi bhi kar sakta hai; auto open/close roz sirf ek-ek baar chalta hai.
- Time trigger har 5 min chalta hai, isliye 1-5 minute ka farak ho sakta hai. Users ko status card mein “⏰ Depot Time: 9:00 AM se 5:00 PM tak” dikhta hai.
- **Purani setup ko update karte waqt:** naya `Code.gs` paste karo → `setup` dobara Run karo → Deploy → Manage deployments → ✏️ → New version → Deploy. Phir GitHub par `app.js` mein `API_URL` dobara paste karna (naya zip unzip hone par wo placeholder ban jata hai).

Jai Hind 🇮🇳
