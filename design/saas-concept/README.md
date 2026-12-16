# Premium SaaS concept (Phase 2 design proposal)

Static prototype of the proposed "Baseline" design system. It does not touch the app: no file under `js/`, `css/`,
`supabase/` or `apps-script/` changes, and `index.html` does not load anything from here.

Open `index.html` in a browser (no server needed). Query options on every screen: `?mode=dark`, `?club=gold`
(white-label example), `?rail=1` (collapsed sidebar), `?role=player`.

| File | What it is |
| --- | --- |
| `ds.css` | Design tokens (colour, type, space, radius, shadow) and components. Seed for Phase 3. |
| `shell.css`, `shell.js` | Application shell: sidebar, icon rail, header, phone app bar, bottom bar, More sheet. The nav list mirrors `js/menu.js` (same entries, same routes, grouped). |
| `pages.css` | Layouts used by the concept screens. |
| `login.html`, `dashboard.html`, `tournament.html` (`?tab=standings`), `players.html`, `marketplace.html`, `player.html`, `system.html` | Representative screens with sample data (invented names, 555 phone numbers). |
| `fonts/` | Geist and Geist Mono variable fonts (SIL Open Font License, `fonts/OFL.txt`). |

Audit and design rationale: the project's Claude Doc "Premium SaaS redesign: UI audit and design concept".
Screenshots: project files `saas-redesign-phase2/` (phone 390, tablet 768, desktop 1440, light and dark; `before/` holds today's screens).
