import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export function loadEnv() {
  // Both src/config and dist/config are four levels below the workspace.
  const file = resolve(__dirname, '../../../../.env');
  if (existsSync(file)) process.loadEnvFile(file);
  if (process.env.RENDER_EXTERNAL_URL && !process.env.CORS_ORIGIN) {
    process.env.CORS_ORIGIN = new URL(process.env.RENDER_EXTERNAL_URL).origin;
  }
}
