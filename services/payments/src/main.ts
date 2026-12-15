import 'reflect-metadata';
import { createApp } from './bootstrap';
import { loadConfig } from './config';

async function main(): Promise<void> {
  const config = loadConfig();
  const app = await createApp(config);
  await app.listen(config.port, '0.0.0.0');
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Payments service failed to start:', err instanceof Error ? err.message : err);
  process.exit(1);
});
