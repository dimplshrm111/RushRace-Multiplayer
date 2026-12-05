module.exports = {
  apps: [
    {
      name: "canyon-web",
      cwd: __dirname,
      script: ".next/standalone/server.js",
      interpreter: "node",
      node_args: "--env-file-if-exists=.env",
      env: {
        NODE_ENV: "production",
        PORT: 3000,
        HOSTNAME: "127.0.0.1",
      },
      instances: 1,
      autorestart: true,
      max_memory_restart: "1G",
    },
    {
      name: "canyon-multiplayer",
      cwd: `${__dirname}/mini-services/racing-service`,
      script: "index.ts",
      interpreter: "bun",
      env: {
        NODE_ENV: "production",
        RACING_PORT: 3003,
        RACING_HOST: "127.0.0.1",
      },
      instances: 1,
      autorestart: true,
      max_memory_restart: "512M",
    },
  ],
};
