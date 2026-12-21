import { createApp } from './app.js';
import { config } from './config.js';
import { closePool } from './db/pool.js';
import { clearPendingGatewayTimers } from './modules/purchases/gateway.js';

const app = createApp();

const server = app.listen(config.port, () => {
  console.log(`[catraca] Server listening on http://localhost:${config.port}`);
});

function shutdown(signal: string): void {
  console.log(`[catraca] Received ${signal}, shutting down gracefully...`);
  clearPendingGatewayTimers();
  server.close(() => {
    void closePool().finally(() => {
      process.exit(0);
    });
  });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
