import 'dotenv/config';
import { createStudioApp } from './app.js';
import { loadConfig } from './config.js';

async function main() {
  const config = loadConfig();

  if (config.isDefaultSecret && config.nodeEnv === 'production') {
    console.warn(
      '[sandbox-studio] WARNING: SESSION_SECRET is unset or using a placeholder. Using an ephemeral secret; set SESSION_SECRET in .env to persist logins across restarts.',
    );
  }

  if (config.adminPassword === 'change-me-immediately' || config.adminPassword === 'admin-change-me') {
    console.warn(
      '[sandbox-studio] WARNING: Initial admin account is using a default password. Sign in and change it immediately!',
    );
  }

  const { app, cleanupExpiredProjects } = await createStudioApp(config);

  // Periodically prune expired temporary websites
  const cleanupTimer = setInterval(() => {
    void cleanupExpiredProjects().then((count) => {
      if (count > 0) {
        console.log(`[sandbox-studio] Cleaned up ${count} expired temporary project(s).`);
      }
    });
  }, 15 * 60 * 1000);
  cleanupTimer.unref();

  app.listen(config.port, config.host, () => {
    console.log(`[sandbox-studio] Listening on http://${config.host}:${config.port}`);
    console.log(`[sandbox-studio] AI backend: ${config.aiBackend}`);
    console.log(`[sandbox-studio] Public origin: ${config.publicOrigin}`);
  });
}

main().catch((err) => {
  console.error('[sandbox-studio] Fatal startup error:', err);
  process.exit(1);
});
