# Our Rides — shared GPX map & leaderboard

A website for a fixed group of 7 cyclists. It shows every uploaded GPX track on
one interactive, Google-Maps-style map and keeps a leaderboard for **total
distance**, **metres climbed** and **countries visited**.

- **Frontend:** plain HTML/CSS/JS + [Leaflet](https://leafletjs.com). No build step.
- **Backend:** Vercel serverless functions (`/api/*`).
- **Storage:** your GitHub repository. Uploaded GPX files and `data/tracks.json`
  are committed there automatically.
- **Hosting:** [Vercel](https://vercel.com) free tier (custom domain supported).

The GitHub token lives **only** in a Vercel environment variable, never in the
browser, so it cannot be copied from the page.

---

## The members and their passwords

| Member   | Username  | Password      |
|----------|-----------|---------------|
| Matthias | `matthias`| `matthias123` |
| Daniela  | `daniela` | `daniela123`  |
| Jacob    | `jacob`   | `jacob123`    |
| Linus    | `linus`   | `linus123`    |
| Theo     | `theo`    | `theo123`     |
| Bela     | `bela`    | `bela123`     |
| Quentin  | `quentin` | `quentin123`  |

These are the built-in defaults. To change them, set the `USERS` environment
variable (see below) — that overrides the defaults without touching the code.

---

## How it works

1. Someone logs in via the side menu. The server checks the password and returns
   a signed session token; the browser stores it.
2. They upload a `.gpx` file, pick the year (and optionally the month), and tick
   which members the ride belongs to.
3. The server:
   - reads the GPX and calculates distance, elevation gain and visited countries,
   - writes a **shape-preserving simplified** copy (Douglas-Peucker, ~`SIMPLIFY_M`
     metres tolerance, default 75 m) used for drawing the map,
   - keeps the **original** file untouched,
   - appends an entry to `data/tracks.json`,
   - commits all three in a single commit to your GitHub repo.
4. The map loads `data/tracks.json` fresh from GitHub and draws the simplified
   tracks. The leaderboard is computed from the stored stats.

### Where files are stored

```
data/
  tracks.json                     # index: one entry per ride
  gpx/
    original/<date>_<name>_<id>.gpx     # untouched upload
    simplified/<date>_<name>_<id>.gpx   # decimated copy for the map
```

Each entry in `tracks.json` looks like:

```json
{
  "id": "…",
  "name": "Alps_day3.gpx",
  "date": "2021-07",
  "date_precision": "month",
  "uploaded_by": "jacob",
  "users": ["jacob", "theo"],
  "uploaded_at": "2021-08-01T10:00:00.000Z",
  "original_file": "data/gpx/original/2021-07_alps-day3_ab12cd.gpx",
  "simplified_file": "data/gpx/simplified/2021-07_alps-day3_ab12cd.gpx",
  "distance_km": 132.4,
  "elevation_gain_m": 1830,
  "countries": ["CH", "IT"],
  "points": 18422,
  "simplified_points": 41
}
```

---

## Setup

### 1. Put this folder in a GitHub repository

Create a new **public** repository (e.g. `gpx-map`) and push the contents of
this folder to it. The repository is the storage for all uploaded rides.

> The repo must be public, because the browser reads the GPX files directly from
> `raw.githubusercontent.com`.

```bash
cd gpx_map_site
git init
git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/gpx-map.git
git push -u origin main
```

### 2. Create a GitHub access token

1. Go to **GitHub → Settings → Developer settings → Personal access tokens →
   Fine-grained tokens → Generate new token**.
2. **Repository access:** *Only select repositories* → pick `gpx-map`.
3. **Permissions → Repository permissions → Contents:** set to **Read and write**.
4. Generate it and copy the token (starts with `github_pat_…`). You will not see
   it again.

### 3. Deploy on Vercel

1. Go to [vercel.com](https://vercel.com) and sign in with GitHub.
2. **Add New… → Project** and import the `gpx-map` repository.
3. Leave the framework preset as **Other** and the build settings empty — there
   is no build step.
4. Before deploying, open **Environment Variables** and add:

   | Name             | Value                                                        |
   |------------------|--------------------------------------------------------------|
   | `GITHUB_TOKEN`   | the `github_pat_…` token from step 2                          |
   | `GITHUB_REPO`    | `YOUR-USERNAME/gpx-map`                                       |
   | `GITHUB_BRANCH`  | `main`                                                        |
   | `SESSION_SECRET` | any long random string                                        |

5. Click **Deploy**. Your site is live at `https://<project>.vercel.app`.

> Optional variables:
> - `USERS` — JSON array overriding the built-in members, e.g.
>   `[{"username":"matthias","password":"newpass","name":"Matthias"}, …]`
> - `SIMPLIFY_M` — map simplification tolerance in metres (default `75`). Smaller
>   keeps more detail; larger makes the files smaller.

### 4. Add your subdomain (Namecheap)

1. In Vercel: **Project → Settings → Domains → Add**, enter
   `map.yourdomain.com`. Vercel shows the DNS record to create (a **CNAME** to
   `cname.vercel-dns.com`).
2. In Namecheap: **Domain List → Manage → Advanced DNS → Add New Record**:
   - Type: `CNAME Record`
   - Host: `map`
   - Value: `cname.vercel-dns.com.`
   - TTL: Automatic
3. Wait a few minutes. Vercel issues the HTTPS certificate automatically. Your
   existing GitHub Pages records on the root domain are unaffected.

---

## Local development

```bash
npm i -g vercel        # once
cp .env.example .env   # then fill in the values
vercel dev
```

Open the printed local URL. `vercel dev` runs both the static site and the
`/api` functions.

---

## Re-simplifying after changing the tolerance

Changing `SIMPLIFY_M` only affects **new** uploads; existing tracks keep their
old geometry. To regenerate every track from the stored originals:

```bash
node scripts/resimplify.js        # uses SIMPLIFY_M, or 75 m by default
node scripts/resimplify.js 40     # explicit tolerance in metres
```

Then commit and push the changes.

---

## Snapshot & time-lapse video

Both are drawn on a canvas in the browser from the bundled country boundaries
(`assets/world.json`, Natural Earth 50 m) — no map tiles — so the output matches
the look of the original notebook and works offline. The snapshot's aspect ratio
matches the map extent, so the world isn't stretched.

- **📸 Snapshot** (top-right) renders a print-ready map with the world, all
  tracks, the zoomed Europe inset, a title and a legend. Pick a **print size**
  (Screen, or A4/A3/A2/A1 at 300 dpi), tick **Include leaderboard** to add the
  standings, then **Download PNG** or **Download PDF**.
- **🎬 Video** records a time-lapse with the browser's `MediaRecorder`. Rides
  appear in date order as distance is revealed at the chosen **pace
  (km/week)**; the date label moves forward as rides come up. Rides from the
  **same month animate together**, while different months always play one after
  the other. Press **Play & record**, watch it, then **Download video** (WebM).

---

## Editing & deleting rides

When logged in, each entry in the sidebar's **Rides** list has:

- **✎** — edit the date (year / optional month) and which members the ride is
  attributed to.
- **🗑** — delete the ride. This removes the entry **and both GPX files**
  (original and simplified) from the repository in a single commit.

Any logged-in member can edit or delete any ride. Both actions commit straight
to GitHub, so they are reversible via the repository's history if needed.

## Inspecting a route

Click a ride in the sidebar list, or click the route directly on the map, to
select it. The route is highlighted (thicker line, others dimmed) and its
**elevation profile** appears across the bottom of the map, with total ascent and
descent. Click it again, click empty map, or press the profile's ✕ to deselect.

Selecting from the list also zooms the map to that ride. The **⤓** button on each
list entry downloads the original GPX file.

---

## Notes & limitations

- **Login is real but simple.** Passwords are checked server-side, so they can't
  be bypassed from the browser, but they are stored in plain text in the Vercel
  environment (fine for a friends' project, not for anything sensitive).
- **The GitHub repository is public**, so the uploaded GPX files can be read by
  anyone who knows the URL. Uploads are still gated behind the login.
- **Simplification** only affects the map drawing. Distance, elevation and
  countries are always calculated from the original file. The map uses
  Ramer-Douglas-Peucker simplification, which keeps the route's shape while
  dropping redundant points, and renders through Leaflet's canvas renderer.
- **Countries** are detected with a bundled offline boundary dataset
  (`assets/countries.geo.json`), so there is no external geocoding service and no
  rate limit. Very small countries crossed in under ~10 km may be missed.
- **One commit per upload** keeps history tidy and triggers a single deploy. The
  `vercel.json` `ignoreCommand` skips rebuilds for data-only commits, since the
  map data is fetched at runtime.
- To change a member's colour, edit `js/config.js`. The palette is chosen for
  maximum perceptual separation (CIELAB) on the light map background, with black
  for "Everyone". Keep the usernames in sync between `js/config.js` and
  `lib/users.js`.

### Print formats

The snapshot offers two downloads at the chosen size:

- **PNG** — 300 dpi raster (A3 = 4961×2714 px, A2 = 7016×3838 px). Standard
  print quality.
- **PDF** — a single page at the exact paper size (A4/A3/A2/A1, landscape), with
  the map fitted and centred. This is the one to send to a print shop: it has a
  defined page size, so nothing needs scaling. The map image inside is embedded
  at the chosen 300 dpi resolution.

Both are generated from the same rendering, so they look the same.
