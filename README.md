# Moetervlog

A small app for collecting behavioural data during experiments – on your phone, offline, without any server.
Data is organised as **Projects → IDs → status entries (always with a date)** and exported as CSV.

---

## 1. What is in this folder?

| File | What it does | Do you need to touch it? |
|---|---|---|
| `index.html` | The empty page skeleton | rarely |
| `style.css` | Colours, sizes, layout | yes, if you want another look (colours are at the very top) |
| `app.js` | **All the logic** – screens, saving, CSV export. Commented and split into 6 numbered sections | this is where you improve the app |
| `mawg.js` | The explaining Mawg: his drawing, the help tours and their texts. Only shows things, never touches your data | to change his texts or tour steps (section 2 in the file) |
| `stats.js` | The statistics page (charts). Only shows things, never touches your data | to change the charts |
| `sw.js` | Makes the app work offline | only raise the version number after changes (see 5.) |
| `manifest.json` | Name + icon when installed on the phone | no |
| `icons/` | App icons | no |

It is a so-called **web app (PWA)**: plain HTML/CSS/JavaScript, no build tools, no programming environment needed.
It runs in the browser, but you can "install" it on the home screen and it then looks and works like a normal app – also without internet.

---

## 2. Try it on your computer (2 minutes)

Easiest: open the folder in **VS Code** (free), install the extension **"Live Server"**, right-click `index.html` → *Open with Live Server*.

Alternative, if Python is installed: open a terminal in this folder and run
```
python -m http.server 8000
```
then open http://localhost:8000 in your browser.

(Double-clicking `index.html` also works for a quick look, but offline-mode and installing only work via a server or GitHub Pages.)

---

## 3. Put it on GitHub and onto your phone

**Yes, use GitHub.** It gives you three things for free: a safe copy of your code, a history of every change (you can always go back), and free hosting (GitHub Pages) so the app has a web address you can open on your phone.

1. Create an account on **github.com**.
2. Click **+** (top right) → **New repository**. Name: `moetervlog`. Select **Public** (required for free GitHub Pages; your *data* never goes to GitHub – only the app code does). Click **Create repository**.
3. On the new page click **"uploading an existing file"**. Drag *all* files and the `icons` folder into the window. Click **Commit changes**.
4. Go to **Settings → Pages**. Under *Branch* choose `main` and `/ (root)` → **Save**.
5. After ~1 minute your app is online at
   `https://<your-username>.github.io/moetervlog/`
6. Open that address on your phone in **Chrome** (Android) or **Safari** (iPhone):
   - Android: menu ⋮ → **Install app** / **Add to home screen**
   - iPhone: Share button → **Add to Home Screen**

Done – the app now opens from the home screen, also in the lab without Wi-Fi.

---

## 4. How the app works

- **Help – the Mawg**: on the very first start Mawg ("half human, half dog and my own best friend") shows you around.
  Later, tap **?** in the top bar on any page and he explains that page. *skip* ends a tour any time.
- **Start screen** = your experiments (projects). ⋮ top right = settings & backup.
  **Hold a project** to open its menu directly.
  Finished projects: project menu ⋮ → **Close project** (with date). They move to *Closed* at the bottom, greyed out.
  Nothing is locked – you can still open, edit and export them; **Reopen** moves them back.
- **Project** opens in the **group view**: one tile per group (like the petri dishes on the shelf), one dot per ID –
  filled green = alive, red ring = dead, plus "4/5 alive". *by …* groups the tiles by group, a property (colour mark, sex …),
  origin or alive/dead. **Show colour marks** colours the dots by the colour mark (e.g. "red-blue" → two-coloured dot,
  English or German colour words; dead = red cross).
  Tap a tile → list of that group. **Hold a tile** → all its living IDs are selected (e.g. "whole dish fed").
  **List** shows all IDs as before.
- **Filter**: tap the values you want. Several in one row = any of them, different rows = all must match.
  The button shows how many IDs will be left. Active filters appear as chips; tap a chip to remove it.
- **New ID**: ID, group, properties, origin, collecting date, assembling date. (Need mother/father? Add them as a property.)
  "How many?" > 1 creates a series: `F` + 12 → `F01 … F12`.
- **Every ID starts alive.** Adding the status `death` marks it dead on that date.
- **Hold an ID** (~half a second) → selection mode. Tap more IDs, or **All** (= all currently filtered IDs).
  Then **+ Status** adds the same status to all of them, **Set…** sets their group or a property.
- **ID page**: all details, other projects of this ID, and the full status history.
  ‹ › next to the ID in the top bar (or swiping left / right, arrow keys on a computer) goes to the previous / next ID of the list you came from;
  the back arrow returns to that list.
  Tap an entry to edit or delete it.
- **Going through many IDs** (e.g. weighing a whole dish): in *Add status* and *Edit details* a strip at the top shows
  all IDs of the view you came from (opened group, filters, search). Tap an ID, use ‹ ›, or swipe left/right
  (anywhere on the window) – on a computer use the **arrow keys** (← →; while typing in a field: **Alt + ← →**). What you typed is **saved automatically** before switching; status type, date and time
  are kept for the next ID, so you only type the value. Dead IDs are included, marked with † and a dashed frame.
- **Several statuses at once**: in *Add status* tap **+ another status** (or several quick buttons) – each line is
  status + value, date/time/note are shared. With the strip, all lines are kept for the next ID (values empty).
- **Properties** (colour mark, sex, …): lasting details of an animal **in this project**. Every project has its own list and its own values.
  They appear on the ID page, in the ID list, as filter "Property is", and as own columns in `…_ids.csv`.
  Change them via *Edit details* or for many IDs at once: hold → select → **Set…**. Every change is written into the history
  with its date (e.g. "colour mark: red-blue – changed from yellow"), so re-marking after a molt stays traceable.
  Manage the list of this project: project menu ⋮ → *ID details*, or a new one directly in *Edit details*.
- **Status types**: project menu ⋮ → *Status types*. They appear as quick buttons. Any new type you type is added automatically.
  Tap a status type there to give it a **data type**: *number* (number keyboard, optional unit and "whole numbers only";
  a decimal comma like 23,4 is saved as 23.4), *yes / no* for checks ("yes" is pre-selected; enter only the animals where it happened, then **✓ finish check** sets all other living IDs of the view to "no" for that day – so your data shows "checked, nothing happened" instead of a gap), *category* (fixed values to pick
  from – no more typos like "agressive"; "other …" still lets you type a new one) *text* or *event* (no value field – only that and when it happened; *death* is an event unless you set it otherwise). *not set* = like before.
  If a value does not fit (e.g. text in a number field) the app warns, but still saves it. Entries you already made
  are not changed.

### IDs in several projects
An ID is one real animal. Use project menu ⋮ → *Add an existing ID*, or simply type an existing ID under *New ID*.
A **preview** shows the properties of the ID in its latest other project (e.g. "colour mark: green", "sex: female");
untick what should not be taken over, then *Add*. Properties the new project does not have yet are added to its list.
Each taken-over value gets a history entry "taken over from <project>". After that the projects are **independent**.
The status history stays in the old project (link "Also in" on the ID page).

| Shared by all projects | Separate per project |
|---|---|
| ID code, origin, collecting date, death | group, assembling date, **properties**, all status entries |

The CSV export of a project contains only that project's data.

### Dates of an ID (⋮ → ID details)
Built in: **collecting date** (shared by all projects), **assembling date** (this project only) and **death** (always shown – alive / dead depends on it).
Add your own, e.g. **hatching date** – in *edit details → add your own date* or under ⋮ → **ID details → dates**. Own dates belong to the ID and are shared by all projects.
Each project **ticks which dates it shows**: unticked dates disappear from the ID page, the edit window and this project's CSV, but their values are kept.
Every date can be renamed (the CSV column follows the name); own dates can also be removed everywhere.
New projects show collecting and assembling date; tick more in ⋮ → ID details.

### Units: cocoons, nests, broods
Some things you watch as a whole, without telling the animals apart – e.g. a cocoon before it hatches.
- **New ID → Unit (cocoon, nest …)** creates a unit. It works like an ID: statuses (e.g. your treatment), group (optional), properties. Units show as small squares on the tiles.
- On the unit's page: **Hatch → create IDs**. Enter the hatching date and how many spiders you can tell apart.
  The new IDs are called e.g. `K01-01, K01-02 …` (or automatic), link to the unit (**from unit**), can take over its group and properties,
  and get the date in your date field **hatching date** (created if needed). The unit gets the status **hatched** and stays visible, marked "hatched → n IDs".
  More hatch later? Hatch again – numbering continues.
- Filter: *individual / unit*.
- Export: units get their own files `…_units.csv` (with `hatched_on`, `n_hatched`) and `…_unit_entries.csv`; `…_ids.csv` gets a column `from_unit`.
  In R: `ids |> left_join(units, by = c("from_unit" = "unit"), suffix = c("", "_unit"))` puts the cocoon's treatment next to every spider.

### Statistics (per project)
The chart button in the project's top bar opens quick charts – to see what is going on while the experiment runs (the real analysis stays in R).
Choose **show** (a status, a property or alive / dead) and **by** (group, property, origin …). The chart is picked like in a stats course:

| your variable | chart |
|---|---|
| category, yes / no, text, property, alive / dead | stacked bars (counts or %) |
| number, whole numbers, on its own | bars per value |
| number, on its own | histogram (latest value of each ID) |
| number + time | line: mean per group and day, thin lines = single IDs |
| event (no value) | how many IDs of each group had it |

The line above the chart says which way was taken. Tap a bar / point for its numbers; **table** shows them as a table. Filters of the project count here too.
If a status has no data type yet, the type is guessed – set it under ⋮ → status types.

### CSV export (per project)
- `…_ids.csv` – one row per ID: base data plus, for every status type, the latest value, its date, and how often it was recorded (`molt_last_value`, `molt_last_date`, `molt_n`, …).
- `…_entries.csv` – one row per status entry (id, group, date, time, status, value, note). This "long" format is what R (`read.csv`, `tidyverse`) and Python (`pandas`) like best.

On the phone, **Share** opens the normal share menu → choose Gmail, Google Drive, etc.
Separator comma or semicolon (for German Excel): Settings on the start screen.

---

## 5. ⚠ Your data and backups

The data is stored **only in the browser on that one device** – not on GitHub, not in the cloud.
It survives closing the app and restarting the phone, but it is gone if you *clear the browser data* or uninstall the browser.

→ **Back up regularly**: Start screen ⋮ → *Back up everything* → choose Gmail or Google Drive in the share menu.
On Chrome the backup is shared as `.txt` (Chrome does not share `.json` files) – the content is the same, *Restore* accepts both.
The app reminds you when changes are 5 days old and still not in a backup. *Restore from backup* loads it again (also on a new phone).

---

## 6. Changing / improving the app

1. Change a file (on GitHub you can click a file → pencil icon ✏ → edit → *Commit changes*; or edit locally and upload again).
2. Raise the version number in **two** places: `const CACHE = 'moetervlog-v34'` in `sw.js` → `v35`,
   and `const APP_VERSION = 34` at the top of `app.js` → `35`.
3. Wait 1–2 minutes, then open the app on the phone **with internet**, close it completely and open it again.
   Check under ⋮ (Settings) on the start screen: the bottom line shows the running **app version**.

Every commit is saved in the history (*Commits*), so you can always see and undo what changed.

**Working on it with Claude:** upload the current `app.js` (and the other files if needed) and describe what you want – e.g. *"add a field for body size to New ID"*. Ask for the complete changed file, replace it, raise the cache version, done.

### Ideas for later
- Timer / stopwatch for behavioural observations (focal sampling, latencies)
- Photos per entry
- Pedigree view (tree of mothers/fathers)
- Numeric statuses with units and simple plots
- Automatic sync to Google Drive / Sheets (needs a Google login – a bigger step)
