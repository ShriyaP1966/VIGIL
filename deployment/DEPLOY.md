# VIGIL v3.2: Deployment Guide (blueprint §14)

> **Zero-cost, static-first public deployment.** The public link must work on any device at any time, even when
> the free backend is asleep or missing.
>
> **Status (17 Dec 2026): moving from Vercel to Render.** The Render Blueprint (`render.yaml` at the repository
> root) is ready and was tested locally (see "What was verified" below). It has **not been deployed yet**: that
> needs the repository owner's Render sign-in. **The Vercel site stays live and unchanged** until the owner confirms
> the Render URL works. Only then is Vercel removed (see the list at the end of this file).

```
                  Browser (judge / evaluator)
                              │
         ┌────────────────────┴─────────────────────┐
         ▼                                          ▼
 vigil-demo: Render Static Site            vigil-backend: Render free Web Service (OPTIONAL)
 - static Vite + React build of frontend/  - FastAPI, run from the repository root
 - precomputed demo JSON (StaticApi)       - sleeps after 15 idle minutes, about a minute to wake
 - SPA rewrite: every path → index.html    - ephemeral disk: SQLite, reseeded with the 9 synthetic
 - probes <backend>/api/v1/health            incidents on every start
```

**Static-first guarantee.** `scripts/export_static_demo.py` runs the real pipeline on the synthetic seed
incidents and writes the API responses to `frontend/public/demo-data/`. The client probes the backend's
`/api/v1/health` (2 s timeout, must return JSON `{"status": "ok"}`; an HTML page does not count). If it answers,
the app uses the live `HttpApi`. Otherwise it uses the precomputed data (`StaticApi`) and says so in the mode badge:
"Waking analysis server… (precomputed data shown)" when a backend URL is configured but not answering.
Regenerate the demo data after any pipeline change: `python scripts/export_static_demo.py`.

> Free-tier limits and terms change. Check them on the day. If Render asks for a card for the **backend**, you can
> skip the backend: the static site alone is the full public demo.

---

## Step 1: Render, both services from one Blueprint  *(only you can do this: it needs your sign-in)*

The file is `render.yaml` at the repository root. It defines two services:

| Service | Type | Built from | What it needs from you |
|---|---|---|---|
| `vigil-demo` | Static Site (free) | `frontend/`: `npm ci --include=dev && npm run build`, publishes `dist`, Node `26.8.1` | `VITE_API_BASE_URL` (optional) |
| `vigil-backend` | Web Service, free plan | repository root: `pip install -r backend/requirements.txt`, Python `3.13.7`, health check `/health` | `FRONTEND_ORIGIN` |

Click by click:

1. Open https://dashboard.render.com and sign in (the **GitHub** sign-in is simplest, because Render then sees
   your repositories).
2. Top right: **New** → **Blueprint**.
3. Under **Connect a repository**, pick **`ShriyaP1966/VIGIL`**. If it is not listed, choose **Configure GitHub**
   (or "Connect GitHub"), allow Render access to the `VIGIL` repository, and come back.
4. On the Blueprint form:
   - **Blueprint Name:** `vigil` (any name; it only labels the group).
   - **Branch:** `main`.
   - **Blueprint Path:** leave it as `render.yaml` (the default).
5. Render lists the two services it will create (`vigil-demo` and `vigil-backend`) and asks for the two values
   marked `sync: false`. Enter exactly (no trailing slash, no quotes):
   - `VITE_API_BASE_URL` = `https://vigil-backend.onrender.com`
   - `FRONTEND_ORIGIN` = `https://vigil-demo.onrender.com,https://vigil-demo-eta.vercel.app`

   These are the URLs Render gives when the names are free. If a name is taken, Render adds a suffix
   (for example `vigil-demo-ab12.onrender.com`); step 8 fixes that. Do not add any other variable or secret: none is
   needed.
6. Click **Deploy Blueprint** (the button may read **Apply**). Wait until both services show **Deployed / Live**
   (the static site usually takes a few minutes; the backend's first build longer).
7. **Find the final URLs.** In the dashboard, open **vigil-demo**: its public URL is shown at the top of the
   service page, under the name (`https://….onrender.com`). Do the same for **vigil-backend**.
8. **Only if a URL differs from step 5:**
   - Open **vigil-backend → Environment**, edit `FRONTEND_ORIGIN` to the real site URL (keep the Vercel one after a
     comma), and **Save Changes** (the backend restarts).
   - Open **vigil-demo → Environment**, edit `VITE_API_BASE_URL` to the real backend URL, and **Save** with rebuild,
     or afterwards use **Manual Deploy → Deploy latest commit**. This value is read **at build time**, so the static
     site must be rebuilt for a change to take effect.
9. Check the backend directly: `https://<backend URL>/health` should show `{"status":"ok", …}`. The first request
   after a sleep can take about a minute.
10. Open the site URL. The badge in the header says whether it is using live or precomputed data. Then run the
    link check (Step 3) with the site URL and send the result.

After this, every push to `main` redeploys both services (Blueprint services follow the branch).

**If you do not want the backend:** leave `VITE_API_BASE_URL` empty in step 5. The site then always shows the
precomputed data, which is the complete demo. You can also **Suspend** `vigil-backend` from its settings page later.

## Step 2: Vercel (current public site; keep it until Render is confirmed)

The current public demo is https://vigil-demo-eta.vercel.app. Its configuration is unchanged:

- Root Directory **`frontend`** in the Vercel dashboard (reported set by the repository owner on 19 Nov 2026; earlier
  pushes did not deploy until it was set, because Vercel built from the repository root, which has no `package.json`).
- `frontend/vercel.json` holds the build settings and the single-page-app rewrite (`/api/`, `/demo-data/` and
  `/assets/` are never rewritten). It is the only Vercel configuration file in this repository.
- Git integration is on: a push to `main` redeploys the site.

## Step 3: Check a deployed site

`scripts/check_deployed.mjs` opens the site in headless Edge with an empty profile and checks every page, the deep
links after a refresh (each one is polled for up to 30 s and the wait is reported, because a cold host can be slow),
the phone layout, and that the static site does not pretend to be a backend. The site is `--url`, else the
`VIGIL_URL` environment variable, else the Vercel demo.

```powershell
node scripts/check_deployed.mjs --edge "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" `
  --profile "$env:TEMP\vigil-check-profile" --url https://vigil-demo.onrender.com
```

Manual checks (blueprint §14):

- [ ] Open the site from a second device on mobile data and in a private window.
- [ ] No blank screen, console errors or broken layout; the mode badge says truthfully whether data is live or precomputed.
- [ ] With the backend asleep (idle > 15 min) the graph, inspector and incident pages still work from precomputed data.
- [ ] With the backend awake, pasting a synthetic transcript creates an incident through the live API.
- [ ] HTTPS works and no secrets are present in the bundle or repository.

## What was verified (17 Dec 2026, locally; Render itself not yet deployed)

- `backend/tests/test_render_blueprint.py` checks the Blueprint: location, both services, build and start commands,
  the rewrite, the pinned versions (Python matches the test interpreter), and that every backend variable is a real
  setting. `backend/tests/test_cors_origins.py` checks the comma-separated `FRONTEND_ORIGIN`.
- A local server that answers like Render (a file if it exists, otherwise `index.html` with 200, including for
  `/api/…`) served the production build: `qa_browser.mjs --host render` passed in both themes, and
  `check_deployed.mjs` passed 40/40 against it (deep links had content after 0.1–0.6 s).
- Cross-origin, as on Render: a build with `VITE_API_BASE_URL` set, the backend on another port with
  `SEED_ON_START=true` and `FRONTEND_ORIGIN` set (9 incidents seeded at start, reseeded after the database was
  erased): `qa_browser.mjs --host render --direct` passed in both themes. A disallowed origin got no CORS header.
- The same build with the backend stopped: every page loads from the precomputed data and the badge reads
  "Waking analysis server… (precomputed data shown)".

## Deployed URLs

| Component | URL | Verified (date, device) |
|---|---|---|
| Frontend (current) | https://vigil-demo-eta.vercel.app | Public access confirmed over HTTPS on 2026-11-17; `check_deployed.mjs` 40/40 on 2026-12-17 (headless Edge). Not yet verified on a real phone. |
| Frontend (Render) | _pending: owner's sign-in_ | _pending_ |
| Backend (Render, optional) | _pending: owner's sign-in_ | _pending_ |

---

## FOLLOW-UP, ONLY AFTER THE OWNER CONFIRMS THE RENDER URL WORKS: remove Vercel

Not done yet, on purpose. Do it as one separate commit, moving files to `_to_delete/` (or asking before deleting):

Files:
- `frontend/vercel.json`
- `frontend/.vercelignore`
- `frontend/src/router/vercel_rewrite.test.ts` (tests the Vercel rewrite; Render's rewrite is tested by
  `backend/tests/test_render_blueprint.py`)
- (`deployment/vercel.json` does not exist; nothing to do.)
- Keep the `.vercel/` lines in `.gitignore` and `frontend/.gitignore` (they stop a machine-local link being committed).

Links and defaults to switch to the Render URL:
- `README.md`: the badge (line 4), the "Live demo" line and every `vigil-demo-eta.vercel.app` link in the demo tour.
- `backend/tests/test_readme_links.py`: `LIVE` and the allowed hosts.
- `scripts/lib/deploy_check.mjs` `DEFAULT_URL` (and its test's comment), `scripts/check_deployed.mjs` header,
  `scripts/capture_screenshots.mjs` default `--url`.
- `scripts/qa_browser.mjs`: make `--host render` the default.
- `frontend/src/router/routes.ts` comment that names `frontend/vercel.json`.
- `ARCHITECTURE.md` (Hosting), this file (Step 2 and the URL table), `TASK_TRACKER.md` (deployment items),
  `docs/DEMO_SCRIPT.md`, `docs/FINAL_CHECKLIST.md` (Vercel items), `docs/PRIVACY.md` (site URL).
- `FRONTEND_ORIGIN` on `vigil-backend`: drop the Vercel origin.
- Owner, in the Vercel dashboard: delete or pause the Vercel project, and revoke any Vercel token.

Then re-run every check, push, and run `check_deployed.mjs` against the Render URL.
