import { copyFile, mkdir, readFile, readdir } from 'node:fs/promises';
import { strict as assert } from 'node:assert';

const root = new URL('../', import.meta.url);
const dist = new URL('react-preview/dist/', root);
const folder = 'react-assets/';
const write = process.argv.includes('--write');
const assets = await readdir(new URL(folder, dist));
assert(assets.some(name => name.startsWith('app-controller-')), 'Missing React controller');
assert(assets.some(name => name.endsWith('.css')), 'Missing app styles');
assert(assets.every(name => /^[\w.-]+\.(?:js|css)$/.test(name)), 'Unexpected asset in Pages build');
if (write) await mkdir(new URL(folder, root), { recursive: true });

for (const path of ['index.html', ...assets.map(name => folder + name)]) {
  const built = new URL(path, dist);
  const deployed = new URL(path, root);
  const contents = await readFile(built);
  assert.doesNotMatch(contents.toString('utf8'), /sb_secret_|SUPABASE_SERVICE_ROLE_KEY|Demo123456/i, `Server-only or demo data in ${path}`);
  if (write) await copyFile(built, deployed);
  else assert((await readFile(deployed)).equals(contents), `Outdated Pages file: ${path}. Run npm run stage:pages.`);
}
console.log(`Pages build ${write ? 'staged' : 'verified'}: ${assets.length} assets`);
