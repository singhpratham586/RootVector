import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export function loadEnv() {
  // Both src/config and dist/config are four levels below the workspace.
  const file = resolve(__dirname, '../../../../.env');
  if (existsSync(file)) process.loadEnvFile(file);
}
