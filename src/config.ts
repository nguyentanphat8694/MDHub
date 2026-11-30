export interface AppConfig {
  port: number;
  databaseUrl: string;
  appOrigin: string;
  cookieSecure: boolean;
  nodeEnv: string;
  storageLocalDir: string;
}

export function loadConfig(): AppConfig {
  return {
    port: Number(process.env.PORT ?? 3000),
    databaseUrl:
      process.env.DATABASE_URL ?? 'postgresql://localhost:5432/mdhub',
    appOrigin: process.env.APP_ORIGIN ?? 'http://localhost:5173',
    cookieSecure: process.env.COOKIE_SECURE === 'true',
    nodeEnv: process.env.NODE_ENV ?? 'development',
    storageLocalDir: process.env.STORAGE_LOCAL_DIR ?? './var/uploads',
  };
}
