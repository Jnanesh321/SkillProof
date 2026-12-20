# Demo Reachability Guide (Second-Phone QR Verification)

For the QR code on `/verify/:id` to open on a second phone, the QR base URL **cannot** be `localhost`.
Set **`PUBLIC_BASE_URL`** in the root `.env` (gitignored) to one of the three reachable URLs below—Vite automatically reads `PUBLIC_BASE_URL` via `envDir: ".."` and `envPrefix: ["VITE_", "PUBLIC_"]` in `web/vite.config.ts`.

---

## Option 1: Deployed URL (Recommended for Mobile-Data Judges)
- Deploy `web/` (e.g., Vercel / Cloudflare Pages) and `server/` + PostgreSQL (e.g., Render / Railway / Fly.io).
- Set `PUBLIC_BASE_URL=https://skillproof.example.com` in `.env` and restart `npm run dev` (or configure at build time).
- Works from **any** network, including 4G/5G mobile data.

## Option 2: HTTPS Tunnel (Fastest Pre-Demo Setup for Mobile Data)
- Run a tunnel targeting Vite (which proxies `/api` and `/.well-known` to `:4000`):
  - **Cloudflare Quick Tunnel:** `cloudflared tunnel --url http://localhost:5174`
  - **ngrok:** `ngrok http 5174`
- Copy the generated `https://...` URL into `.env` as `PUBLIC_BASE_URL=https://<tunnel-host>` (or paste it into the **QR Reachable URL** box on `/verify/:id`) and restart Vite.
- Works from a second phone on **mobile data** without touching firewall or router settings.

## Option 3: Same-Wi-Fi LAN IP (Offline / Venue-Wi-Fi Fallback)
- Find your laptop's active Wi-Fi IPv4 address (`ipconfig` on Windows), e.g., `http://<LAN_IP>:5174`.
- Set `PUBLIC_BASE_URL=http://<LAN_IP>:5174` in `.env` and ensure Windows Defender Firewall allows Node.js on Private networks.
- Note: **Only** works when the second phone is on the same Wi-Fi LAN (not mobile data).

---

## 5-Step Second-Phone Verification Test (On Mobile Data — Not Same Wi-Fi)

1. **Expose the app** using Option 1 (Deployed URL) or Option 2 (Tunnel, e.g. `cloudflared tunnel --url http://localhost:5174`), and set `PUBLIC_BASE_URL=<https-url>` in `.env` (then restart `npm run dev`).
2. **Disconnect the test phone from Wi-Fi** so it is strictly on **4G/5G mobile data**.
3. On your laptop (`Assess` tab), issue a credential for `L001` (`CAND-001`) → auto-opens `/verify/<cred_id>`. Confirm the **QR Reachable URL** starts with your `https://...` `PUBLIC_BASE_URL` (not `localhost`).
4. **Scan the QR code** with the second phone's camera and open the link in its mobile browser.
5. **Confirm on the phone:**
   - The page loads cleanly at `360px` width without requiring login.
   - Green **Ed25519 Signature Valid — Tamper-Free Credential** banner renders, zero PII appears, and **Simulate Tamper Test** flips the banner red via `POST /api/credentials/verify-raw`.
