# Canyon Rush — VPS Deployment Guide

Run the web app and multiplayer service on a single VPS. No PostgreSQL, MySQL, Prisma or Vercel deployment is required. Shared Canyon race records use SQLite, defaulting to `db/custom.db`. City personal bests remain on the device.

Automatic Vercel Git deployment is disabled on branches containing `vercel.json`. Older previews are not removed.

## 1. Install

Use Node.js 22.16+ (Node.js 24 LTS recommended), Bun, PM2 and Nginx or Caddy. Use a dedicated Linux user, not root.

```bash
bun install --frozen-lockfile
(cd mini-services/racing-service && bun install --frozen-lockfile)
cp -n .env.example .env
chmod 600 .env
bun run db:init
bun run db:check
bun run build
```

The database is initialized without deleting existing records. No database credentials are needed. For an existing compatible SQLite file, back it up before initialization. PostgreSQL data is not automatically imported.

The default file is outside `.next` and `public`. For release-directory deployments set `RUSHRACE_DB_PATH` to an absolute path on persistent local disk in .env, accessible only to the application user. Use the same path for the app and database commands. Do not place the file under a public web root. SQLite WAL/SHM sidecars are normal. Do not copy only the live .db file; use the backup command.

## 2. Start

```bash
npm install -g pm2
pm2 start ecosystem.config.js
pm2 status
pm2 save
pm2 startup
```

Run the privileged command printed by PM2 startup. Web runs under Node on 127.0.0.1:3000; racing runs under Bun on 127.0.0.1:3003. Keep one racing instance because live rooms exist in memory. The alternative foreground runner is `bun run start`. Leave NEXT_PUBLIC_MP_MODE and NEXT_PUBLIC_MP_URL unset for normal same-origin VPS deployment.

## 3. Configure one HTTPS reverse proxy

Point your domain's DNS to the VPS. Expose ports 80 and 443; the loopback application ports do not need public access.

### Nginx

Replace `yourgame.com` and the certificate paths. Obtain a valid certificate before enabling the HTTPS server block; an Nginx configuration that references missing certificate files will not start.

The `map` directive belongs in Nginx's `http` context, such as a site file included from that context:

```nginx
map $http_upgrade $canyon_connection_upgrade {
    default upgrade;
    '' close;
}

server {
    listen 80;
    server_name yourgame.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    server_name yourgame.com;

    ssl_certificate /etc/letsencrypt/live/yourgame.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/yourgame.com/privkey.pem;

    location /socket.io/ {
        # No trailing URI here: preserve /socket.io/ for the racing service.
        proxy_pass http://127.0.0.1:3003;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $canyon_connection_upgrade;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
        proxy_buffering off;
    }

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Save this as `/etc/nginx/sites-available/canyon-rush` on distributions that use `sites-available` / `sites-enabled`, enable it, then validate before reloading:

```bash
sudo ln -s /etc/nginx/sites-available/canyon-rush /etc/nginx/sites-enabled/canyon-rush
sudo nginx -t
sudo systemctl reload nginx
```

Run the symlink command only once. On distributions using `conf.d`, place the site configuration there instead.

### Caddy

Caddy can obtain and renew HTTPS certificates automatically when DNS and ports 80/443 are available:

```caddyfile
yourgame.com {
    handle /socket.io/* {
        reverse_proxy 127.0.0.1:3003
    }
    handle {
        reverse_proxy 127.0.0.1:3000
    }
}
```

The repository's `Caddyfile` uses `:81` for a local HTTP gateway. Replace that first line with your public domain for production. Socket.IO is routed by its path; no `XTransformPort` query is required. Validate the Caddy configuration before reloading the service.

## 4. Verify before sharing the game

On the VPS, with both services running:

```bash
curl -fsS http://127.0.0.1:3000/ > /dev/null
curl -fsS 'http://127.0.0.1:3000/api/records?laps=3'
curl -fsS http://127.0.0.1:3003/health
curl -fsS 'https://yourgame.com/socket.io/?EIO=4&transport=polling'
```

The records API should return a `records` array (empty on a new database). Multiplayer health should return `ok: true`. The public Socket.IO polling request should return an Engine.IO handshake beginning with `0{`, rather than HTML or a 404. That checks routing; verify a full race with two browsers or devices as well.

In the browser:

1. Open the game on desktop and mobile, then try a solo race.
2. Create a multiplayer room, join from a second device, ready up, and start.
3. Check chat, both players' movement, race results, and return to lobby.
4. Briefly disconnect one device and verify reconnection.
5. Check the browser network panel: multiplayer traffic should use `https://yourgame.com/socket.io/` / `wss://yourgame.com/socket.io/`, without public port 3003.

## 5. Updates and backups

```bash
bun run db:backup
bun run db:check
```

Backups are timestamped in a backups directory alongside the active database by default. Store copies off the VPS. The backup command refuses to overwrite existing files. To restore, stop canyon-web, preserve the current database and its sidecars, copy a verified backup to the configured path, remove stale sidecars from the old database only after preserving them, ensure ownership and permissions are correct, then start canyon-web and verify records.

For updates, preserve the data directory, install dependencies from committed lockfiles, run db:check (db:init for first installation), build and restart the two named PM2 processes. Rooms do not survive multiplayer restarts. Shared scores are casual client-submitted records, not cheat-proof rankings. Monitor disk usage and use reverse-proxy rate limits for public record submission traffic.

## 6. Local development

```bash
bun run db:init
bun run dev
```

Use a distinct absolute RUSHRACE_DB_PATH for development when running on the same host as production. Verify with bun run lint, bun run typecheck, bun run test, bun run build. Physical mobile, public TLS and WebSocket tests remain necessary on the actual VPS.
