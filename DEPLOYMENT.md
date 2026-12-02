# Canyon Rush — VPS Deployment Guide

Run the web app, the multiplayer service, and PostgreSQL on a VPS or private network. Nginx or Caddy serves the web app and Socket.IO through the **same public HTTPS origin**.

Automatic Vercel Git deployments are disabled by `git.deploymentEnabled: false` in `vercel.json`. This applies to branches containing this configuration, including `main` after this revision is merged; it does not delete older deployments or disconnect an existing integration. The VPS workflow below requires no Vercel deployment.

| Component | Default internal address | Purpose |
| --- | --- | --- |
| Next.js standalone app | `127.0.0.1:3000` | Game UI, static assets, records API |
| Bun / Socket.IO service | `127.0.0.1:3003` | Rooms, chat, race lifecycle, position relay |
| PostgreSQL | `localhost:5432` | Persistent shared race records |
| Nginx or Caddy | Public ports `80` and `443` | HTTPS and routing |

Keep **one multiplayer process**. Rooms and reconnect tokens live in its memory. Restarting it ends active rooms; running multiple workers would split players between unrelated room stores. The PM2 configuration intentionally uses one instance.

## 1. Install and configure

Prerequisites: Bun, Node.js 20.9 or newer (for Next.js tooling and PM2), PostgreSQL, and either Nginx or Caddy. This revision was checked with Bun 1.4.5 and Node.js 24.22.3. Use a dedicated Linux application user and a directory owned by that user.

```bash
bun install --frozen-lockfile
(cd mini-services/racing-service && bun install --frozen-lockfile)
cp -n .env.example .env
chmod 600 .env
```

Create a PostgreSQL role and database if they do not already exist. On a VPS with a local PostgreSQL installation:

```bash
sudo -u postgres createuser --pwprompt rushrace
sudo -u postgres createdb --owner=rushrace rushrace
```

Edit `.env` with the database credentials:

```dotenv
DATABASE_URL="postgresql://rushrace:YOUR_URL_ENCODED_PASSWORD@127.0.0.1:5432/rushrace?schema=public"
```

URL-encode special characters in the database password. Use your PostgreSQL provider's connection string if the database is hosted separately. Do not use a SQLite `file:` URL: the checked-in Prisma schema and migrations require PostgreSQL.

For a normal VPS deployment, leave `NEXT_PUBLIC_MP_MODE` and `NEXT_PUBLIC_MP_URL` **unset**. Remove an old `NEXT_PUBLIC_MP_MODE=vercel` entry before building. Production clients then use `/socket.io/` on the game domain. `NEXT_PUBLIC_MP_URL` is only needed when multiplayer has a separate public HTTPS origin; it is compiled into the client and requires a rebuild after changes.

Apply committed migrations and build:

```bash
bun run db:deploy
bun run build
```

`db:deploy` uses `prisma migrate deploy`. Use a backup before applying migrations to an existing database. Do not use `db:reset` or `prisma migrate dev` on production data.

The build script packages `.next/static` and `public` into `.next/standalone`, alongside the Next.js server. The multiplayer service and its dependencies remain in `mini-services/racing-service`; keep both directories when deploying.

## 2. Start with PM2

The supplied `ecosystem.config.js` runs both processes with separate ports and loopback bindings.

```bash
npm install -g pm2
pm2 start ecosystem.config.js
pm2 status
pm2 logs canyon-web # use canyon-multiplayer to inspect the racing service
pm2 startup
# Run the exact privileged command printed by pm2 startup, then:
pm2 save
```

Ensure the PM2 service account can find the same Bun executable after reboot. PM2 handles process restarts; log rotation must be configured separately if required.

Manage only this game's processes, especially on a VPS hosting other applications:

```bash
pm2 restart canyon-web --update-env
pm2 restart canyon-multiplayer --update-env
pm2 stop canyon-web
pm2 stop canyon-multiplayer
```

Schedule multiplayer restarts between races. A rolling reload does not preserve in-memory rooms.

### Alternative: foreground production runner

```bash
bun run start
```

`start-prod.sh` requires an existing build and installed multiplayer dependencies. It starts both services, stops both on Ctrl+C or SIGTERM, and stops the surviving service if the other exits. It binds to loopback by default, ready for a reverse proxy. It does not install dependencies or rebuild while the server is starting.

Optional exported shell variables for this runner:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | Next.js port |
| `WEB_HOST` | `127.0.0.1` | Next.js bind address; avoids accidentally using the machine's `HOSTNAME` |
| `RACING_PORT` | `3003` | Multiplayer port |
| `RACING_HOST` | `127.0.0.1` | Multiplayer bind address |

If you change a port, update the reverse proxy to match. The PM2 config sets these values explicitly; edit that config when using PM2. Standalone service commands (`start:web` / `start:racing`) are available for custom process managers but do not replace proxy configuration.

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

## 5. Local development

Use a separate development database and apply the migrations, then run:

```bash
bun run dev
```

`run-all.sh` starts Next.js on port 3000 and multiplayer on port 3003, both bound for LAN testing. Open `http://localhost:3000`, or `http://<your-computer-LAN-IP>:3000` from a phone on the same network. The development client connects directly to port 3003.

Source checks:

```bash
bun run lint
bun run typecheck
bun run test
```

The multiplayer integration tests require Bun on `PATH`.

## 6. Updates, persistence, and installation

Back up PostgreSQL before updates, install with the committed lockfiles, apply `bun run db:deploy`, build, and restart the two named PM2 processes. Keep `.env` and database data outside disposable build output. A source rollback does not automatically roll back database migrations.

HTTPS is required for service workers and PWA installation except on localhost. Installation availability depends on the browser and its install criteria; a native install prompt is not guaranteed immediately. On iOS Safari, use Share → Add to Home Screen.

Records persist in PostgreSQL; active multiplayer rooms do not survive service restarts. Client-side race physics and casual submitted records are not a cheat-proof competitive leaderboard.
