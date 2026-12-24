# Lộc Đầu Xuân

## Run locally

- Run commands from the repository root in PowerShell. Install missing dependencies with `npm ci` using the checked-in lockfile.
- Check `http://localhost:5500/` first. Reuse a running project server. Otherwise run `npm run dev` for Node watch mode or `npm start` for a normal launch. `PORT` overrides 5500.
- Use `.env.example` as the configuration reference. Keep local secrets in `.env`, never print them, and restart after configuration changes. OAuth callback URLs must match the configured origin and `/auth/callback/:provider`.

## Where to edit

- The player page uses plain HTML, CSS and browser JavaScript without a build step. `index.html` loads `styles.css` first, then `ui-refresh.css`. Check selector specificity and mobile overrides. Most other root CSS files are inactive design iterations.
- `app.js` handles tabs, login prompts, blessings, draws, result dialogs and history. Keep DOM IDs, data attributes and event delegation in sync with the markup. Preserve escaping for server and user text inserted into HTML.
- The separate dashboard at `/admin` uses `admin.html`, `admin.css` and `admin.js`. Keep the admin link and signed-in account name out of the player navbar.
- `server.js` is an ES module containing Express routes, OAuth and session checks. Preserve the distinction between player and admin access. Serve assets from `public/images` and `public/audio` via `/images/` and `/audio/`.
- `db.js` loads SQLite into memory through sql.js and exports it to `lixi-tet.sqlite`. Use one server per database, even on different ports. For write tests use an isolated copy with disposable data. Reward draws affect stock and history, and admin unlock actions delete records.

## Player experience

- Save source as UTF-8. Use Vietnamese with full diacritics and Vietnamese Tết motifs. Check words such as “đến Đức” in the rendered font. In Windows PowerShell use `Get-Content -Encoding UTF8` to inspect text.
- Activate the requested tab before scrolling to hidden content. Keep both navbar and hero links working.
- Preserve the blessing and login gates. Show the greeting card emerging before the reward dialog. For fortunes, keep the 2.8-second shake, stop the looping sound, then let one stick fall and settle before showing the result. Respect mute and reduced motion. Guard against duplicate submissions and restore controls after errors.

## Verify changes

- Run `node --check` on each changed JavaScript file. There are no npm test, lint or build scripts. For a read-only smoke check, open `/`, `/admin` and `/api/fortunes`.
- For frontend changes, update existing asset version queries in the corresponding HTML and verify the served files. Inspect affected interactions at 1440px and 390px, including overflow, Vietnamese marks and dialog timing. Report any checks that could not run.

<!-- >>> fosta (script cài fosta ghi; chạy lại script sẽ thay khối này) -->
## Image generation on this machine

Use the user-approved Fosta script for image generation and editing on this machine.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "C:\Users\sonxi\.codex\fosta\imagegen.ps1" -Prompt "<prompt>" -Out <path\to\output.png> [-Size 1024x1024|1536x1024|1024x1536] [-Quality low|medium|high] [-Ref "a.png,b.png"]
```

- Use comma-separated `-Ref` paths for edits or consistent characters. If sandbox networking blocks the script, retry with escalated permissions when available.
- Run once per image. It retries internally for up to six minutes. Wait for it to exit without interrupting or launching a second copy.
- Inspect saved output with `view_image`. Do not use `scripts/image_gen.py` or request `OPENAI_API_KEY`.
- Report failures and their cause. Do not substitute code-drawn or code-edited images unless explicitly requested.
<!-- <<< fosta -->
