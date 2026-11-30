import { createApp } from './app.js';
import { getPool } from './db/pool.js';

const pool = getPool();
const { app, config } = createApp(pool);

app.listen(config.port, () => {
  console.log(
    JSON.stringify({
      level: 'info',
      event: 'server_started',
      port: config.port,
    }),
  );
});
