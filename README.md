# Barangay Clearance App (Node.js + SQLite)

## Run it
1. Install Node.js (LTS, version 22.13 or newer) from nodejs.org.
2. Open this folder in VS Code, open the terminal (Ctrl+`) and run:  node server.js
3. Open http://localhost:3000 in your browser. Stop the server with Ctrl+C.

No `npm install` is needed. The database file `barangay.db` and the `uploads` folder are created automatically.

## Open it on your phone
1. Stop the server (Ctrl+C) and start it with:  node server.js --lan   (or: npm run phone)
2. The terminal prints an address like http://192.168.1.5:3000. Type it into your phone's browser.
3. Your phone and computer must be on the same Wi-Fi. If Windows asks about the firewall, allow Node.js on private networks.
4. If the school Wi-Fi blocks it, use your phone's hotspot for both devices, or in VS Code open the Ports tab, forward port 3000 and set it to Public to get a link that works anywhere.
While it runs this way, anyone on the network can reach the app, so stop it when you are done.

## Put it online (free)
Free hosts change their rules often, so check each one's pricing page before you rely on it.
- Quickest, keeps your data: leave `node server.js` running and, in a second terminal, run `cloudflared tunnel --url http://localhost:3000` (Cloudflare Quick Tunnels, no account). It prints a public https link for your phone. The link changes each time and only works while your laptop is on. Anyone with the link can open the app.
- Always-on link: Render's free web service. Push this folder to GitHub, create a Web Service on Render with Build Command `npm install` and Start Command `node server.js`, and set these environment variables: `NODE_VERSION` = 22, `STAFF_CODE` = your own secret code, `DEMO_STAFF_USER` and `DEMO_STAFF_PASSWORD` for a staff login. Free Render services forget the database and uploaded photos whenever they restart or sleep after about 15 minutes without visitors, so accounts and applications are wiped. The staff login above is recreated automatically.

## Settings
- Staff access code: `STAFF_CODE` at the top of `db.js` (default BRGY2026), or run with the STAFF_CODE environment variable.
- Background image: put `background.jpg` in the `public` folder.
- Law PDF (optional): put a PDF in `public` and set `LAW_PDF` in `public/pages.js`.
- To start fresh, stop the server and delete `barangay.db`, `barangay.db-wal`, `barangay.db-shm` and the `uploads` folder.

## Files
- `server.js`: web server and API routes
- `db.js`: SQLite queries, rules, passwords, sessions, and the data structures built from the database
- `structures.js`: PriorityQueue, Trie, Queue, Stack, Graph (Dijkstra), SortedIntervals
- `schema.sql`: database tables
- `public/`: the pages the browser loads (`index.html`, `app.js`, `pages.js`, `styles.css`)