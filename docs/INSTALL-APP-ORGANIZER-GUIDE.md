# Installing JVT Padel Community as an app (for organizers)

Players do not need the App Store or Google Play. They open the web address once and add it to the home screen. The app then opens full screen with the JVT icon and also opens with no internet.

## What to tell players
**iPhone (iOS 15 or newer) – must be Safari**
1. Open the link in Safari (not inside WhatsApp or Instagram: tap the share/menu button there and choose "Open in Safari").
2. Tap **Share** (square with an arrow up).
3. Tap **Add to Home Screen**, then **Add**.

**Android – Chrome**
1. Open the link in Chrome.
2. Tap **Install App** (menu item inside the app, or the button on the Install App page). If it is missing: Chrome ⋮ menu → **Install app**.
3. Confirm. The icon appears on the home screen.

The same steps are inside the app under **Install App** (also reachable before signing in: `#/install`).

## Before it works for the first time
- The site must be served over **HTTPS** (Netlify does this automatically). Service workers do not run on plain http, except on localhost.
- Keep these files together at the site root: `manifest.json`, `service-worker.js`, `offline.html`, `icons/`, `splash/`.

## Offline
After one online visit the app shell opens with no internet. Signed-in players see the dashboard, tournaments, league, history and profile as they were the last time the phone was online (bottom line says "Offline · showing the last saved data"). Joining, confirming, scoring and every other change need a connection. Signing out removes the saved copy from the phone.

## Publishing an update
1. Change files as usual.
2. Run `node tools/build-pwa.js` (stamps `service-worker.js` with a new version). `node tests/pwa.test.js` fails if you forget.
3. Upload the whole folder.
Open apps show **"New version available — refresh to update"**; tapping **Refresh** installs the new version, deletes the old cache and reloads. Apps that are closed update the next time they are opened.

## Troubleshooting
- No Install button on Android: you are not on HTTPS, you are in a private tab, or the app is already installed.
- iPhone shows no Share → Add to Home Screen: you are not in Safari.
- An old look after an update: close the app completely and reopen it, or tap Refresh on the notice.
- Change the icon: edit `tools/make-icons.py` (colours / lettering) and run `python3 tools/make-icons.py`, then `node tools/build-pwa.js`. The icon on phones that already installed the app updates only after reinstalling.
