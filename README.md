# hAI.RadioShow

Generate complete radio shows from simple prompts, featuring dynamic background music, realistic multi-speaker speech, synced transcripts, and rich cover visuals.

## Deploy in Your Homelab (Docker Compose)

`hAI.RadioShow` is preconfigured to run on port `8765` on the `highfishNetwork` Docker network with self-hosted mode enabled (no Google Sign-In popup required on LAN IPs and no daily quota cap by default).

### 1. Copy the project to your homelab host
Export/clone this repository to your Docker host (e.g., `/opt/hai-radioshow`) and `cd` into it.

### 2. Create the external Docker network (skip if it already exists)
```bash
docker network create highfishNetwork
```

### 3. Configure your environment
```bash
cp .env.example .env
```
Edit `.env` and set your `GEMINI_API_KEY` (and optional `TZ`, e.g., `Europe/Zurich`).

### 4. Build and start the container
```bash
docker compose up -d --build
```

### 5. Verify it's running
```bash
curl http://localhost:8765/api/health
```
You should see `{"status":"ok","selfHosted":true,"geminiConfigured":true}`. Then open `http://<your-homelab-ip>:8765` in your browser.

### Optional: Reverse Proxy Note (Nginx / Traefik / Caddy)
Show generation streams live progress over Server-Sent Events (`/api/generate-show`) and can take ~5 minutes. If you place `hAI.RadioShow` behind Nginx or Nginx Proxy Manager, disable response buffering and raise the read timeout:
```nginx
proxy_buffering off;
proxy_cache off;
proxy_read_timeout 600s;
```

### Updating Later
```bash
docker compose up -d --build --force-recreate
```

## Run Locally (Dev)

**Prerequisites:** Node.js 22+

1. Install dependencies:
   ```bash
   npm install
   ```
2. Set `GEMINI_API_KEY` in `.env`
3. Start the development server:
   ```bash
   npm run dev
   ```
