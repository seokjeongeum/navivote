import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');

await build({
  entryPoints: [path.join(repoRoot, 'apps/api/src/vercel.ts')],
  outfile: path.join(repoRoot, 'apps/api/dist/vercel.mjs'),
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'esm',
  sourcemap: false,
  external: ['fastify', '@fastify/cors', 'dotenv', '@vercel/functions'],
});

console.log('[build-vercel] Bundled apps/api/dist/vercel.mjs cleanly.');
