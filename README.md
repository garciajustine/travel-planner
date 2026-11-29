# 🍃 Travel Planner

A cozy, forest-themed travel planner: trips, day-by-day itineraries, expenses and
budgets, an upcoming schedule, checklists and notes. It's hosted free on
**GitHub Pages**, and your data is stored in a **Google Sheet**, so it syncs
across your phone, tablet and computer.

- Works offline: changes are saved on the device and sent when you're back online.
- Syncs automatically on load, when you switch back to the tab, and every minute.
- A secret key protects your data. Only devices that have the key can read or edit it.

---

## Setup (about 15 minutes, done once)

### 1. Put the site on GitHub Pages
1. Make sure this code is in your GitHub repository.
2. In the repo, go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, then **main** and **/ (root)**, and click **Save**.
4. After a minute your site is live at `https://<your-username>.github.io/<repo-name>/`.

The site already works at this point in **local-only** mode, where data stays in that one browser.
Do the next steps to sync it everywhere.

### 2. Create the Google Sheet
1. Go to <https://sheets.new> and name the sheet, for example *Travel Planner*.
2. You don't need to add anything to it. The script creates the tabs
   (`trips`, `itinerary`, `expenses`, `checklist`, `notes`, `settings`) automatically.

### 3. Add the sync script
1. In the sheet, open **Extensions → Apps Script**.
2. Delete everything in `Code.gs` and paste in the contents of
   [`apps-script/Code.gs`](apps-script/Code.gs) from this repo.
3. On the line `const SECRET = 'CHANGE-ME-to-a-long-random-phrase';`, replace the text
   between the quotes with your own secret, such as a long phrase like
   `cat-picnic-under-the-moon-2026`. **Keep it private** and don't put it on GitHub.
4. Click **💾 Save**.
5. Optional: choose the `setup` function in the toolbar and click **Run** to create the tabs now.
   Google will ask you to authorize the script. Click **Advanced → Go to (project) → Allow**.
   It's your own script, which is why Google asks.

### 4. Publish the script as a web app
1. Click **Deploy → New deployment**.
2. Click the gear ⚙ and choose **Web app**.
3. Set **Execute as: Me** and **Who has access: Anyone**.
   (Anyone can reach the URL, but without your secret key it refuses to share or change anything.)
4. Click **Deploy** and copy the **Web app URL**. It ends in `/exec`.

> If you change `Code.gs` later, use **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**
> so the URL stays the same.

### 5. Connect the site
**Option A (recommended):** put the URL in the repo so every device picks it up.
Edit [`config.js`](config.js) on GitHub and paste the URL:
```js
window.TRAVEL_PLANNER_CONFIG = {
  scriptUrl: "https://script.google.com/macros/s/XXXX/exec"
};
```
The URL is fine to commit, but **never commit the secret key**.

**Option B:** skip editing files and paste the URL into **Settings** on each device.

### 6. On each device
Open the site, then go to **Settings** and enter your **secret key** (plus the URL if you chose Option B), then click **Save**.
Anything you added on that device before connecting is uploaded to the sheet automatically (the sample Kyoto trip is skipped).
The status in the top right should change to **Synced**. Do this once per phone or computer.

Tip: on your phone, use **Share → Add to Home Screen** so the planner opens like an app.

---

## Using it
| Section | What it does |
|---|---|
| **Trips** | Add a trip with destination, dates, budget and currency. Tap a trip to make it the active one. |
| **Overview** | Summary of the active trip, a countdown and a calendar. Trip days are shaded and days with plans have a dot. |
| **Itinerary** | Plans grouped by day and sorted by time: flights, stays, food and activities, with notes for booking references. |
| **Expenses** | Spending vs. budget, amount left, average per day and totals by category. |
| **Coming up** | Your next plans across all trips. |
| **Gallery** | Upload photos for each trip (saved in a "Travel Planner Photos" folder in your Google Drive). Switch between **This trip** and **All trips**, tap a photo to view it full size, caption it, delete it or set it as the trip cover. |
| **Checklist** | Packing list and to-dos per trip. |
| **Places** | Every place in the itinerary, each linking to Google Maps. |
| **Notes** | General notes, such as dream trips and tips. |

You can also edit data directly in the Google Sheet. The site picks up those changes on the next sync.

## Customizing
- **Cat photo / leaf:** replace `assets/cat.jpg` (a square photo works best; it is shown as a circle) or `assets/leaf.svg`
  (keep the file names, or update them in `index.html`). Only use images you have the rights to.
- **Name and tip:** change them in **Settings**.
- **Colors:** change the variables at the top of `style.css`.

## Troubleshooting
- **"Wrong secret key":** the key in Settings must match `SECRET` in `Code.gs` exactly.
- **"Set your SECRET…":** you haven't changed the placeholder in `Code.gs`, or didn't deploy a new version after changing it.
- **Changes in Code.gs don't apply:** deploy a **new version** (see step 4).
- **Stuck on "change(s) waiting":** you're offline or the URL is wrong. Your changes are safe on the device and will send once it connects.
