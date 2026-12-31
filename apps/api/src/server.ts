import { loadConfig } from './config.js';
import { createDatabase } from './db/client.js';
import { buildApp } from './app.js';

async function main() {
  const config = loadConfig();
  const dbHandle = await createDatabase(config.DATABASE_URL);
  const app = await buildApp(dbHandle, config);

  const shutdown = async () => {
    await app.close();
    await dbHandle.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: config.PORT, host: '0.0.0.0' });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
