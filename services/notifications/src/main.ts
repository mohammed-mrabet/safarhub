import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadConfig } from './config';

async function main(): Promise<void> {
  const config = loadConfig();
  const app = await NestFactory.create(AppModule.forRoot(config));
  app.enableShutdownHooks();
  await app.listen(config.port, '0.0.0.0');
}

main().catch((err) => {
  console.error('Notifications service failed to start:', err instanceof Error ? err.message : err);
  process.exit(1);
});
