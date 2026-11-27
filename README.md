# hAI.RadioShow

Generate complete radio shows from simple prompts, featuring dynamic background music, realistic multi-speaker speech, synced transcripts, and rich cover visuals.

## Deploy in Your Homelab (Docker Compose)

`hAI.RadioShow` runs on port `8765` on the `highfishNetwork` Docker network and is protected by a built-in username/password login gate. Your credentials and encrypted Gemini API key persist across container restarts in the `hai_radioshow_data` volume (`/app/data`).

### 1. Create the external Docker network (skip if it already exists)
```bash
docker network create highfishNetwork
```

### 2. Optional: Configure `.env`
```bash
cp .env.example .env
```
- You can leave `ADMIN_USER`, `ADMIN_PASSWORD`, and `GEMINI_API_KEY` empty and set all of them directly in the browser on first visit.
- Or pre-set `ADMIN_USER` and `ADMIN_PASSWORD` in `.env` so the login screen appears immediately without first-run setup.

### 3. Build and start the container
```bash
docker compose up -d --build
```

### 4. Sign in and configure your Gemini API key
1. Open `http://<your-homelab-ip>:8765`.
2. Complete the one-time **Admin Setup** (or sign in with your configured `ADMIN_USER` / `ADMIN_PASSWORD`).
3. Click **Settings** (key icon in the top bar) to enter, update, or remove your Gemini API key anytime — it is encrypted at rest on the server and never sent back to the browser.

### Optional: Reverse Proxy Note (Nginx / Traefik / Caddy)
Show generation streams live progress over Server-Sent Events (`/api/generate-show`) and can take ~5 minutes. If you place `hAI.RadioShow` behind Nginx or Nginx Proxy Manager, disable response buffering and raise the read timeout:
```nginx
proxy_buffering off;
proxy_cache off;
proxy_read_timeout 600s;
```

## Run Locally (Dev)

**Prerequisites:** Node.js 22+

1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the development server:
   ```bash
   npm run dev
   ```
