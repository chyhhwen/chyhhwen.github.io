// Copies a minified, self-hosted build of three.js (WebGPU + TSL) into assets/vendor/three/.
// The site loads three.js from its own origin only, so visitors never hit a third-party CDN.
//
// Usage (run in an empty folder outside this repo and outside any cloud-synced folder, so
// node_modules is never committed or synced):
//   npm i three@<version> esbuild
//   node <repo>/tools/vendor-three.mjs <path-to-node_modules> <repo>
import { mkdir, copyFile, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const [nodeModules, repo] = process.argv.slice(2).map((p) => p && resolve(p));
if (!nodeModules || !repo) throw new Error('usage: node vendor-three.mjs <node_modules> <repo>');

// Resolve esbuild from the given node_modules (this script lives in the repo, which has none).
const { build } = createRequire(join(nodeModules, 'index.js'))('esbuild');

const three = join(nodeModules, 'three');
const out = join(repo, 'assets', 'vendor', 'three');
await mkdir(join(out, 'addons'), { recursive: true });

// 1) Core builds: minify each file on its own. Their relative imports (./three.core.js, ./three.tsl.js)
//    stay untouched, so file names are kept.
for (const file of ['three.core.js', 'three.tsl.js', 'three.webgpu.js']) {
  await build({
    entryPoints: [join(three, 'build', file)],
    outfile: join(out, file),
    minify: true,
    format: 'esm',
    legalComments: 'inline',
    logLevel: 'warning',
  });
}

// 2) Addons import bare specifiers ('three/webgpu', 'three/tsl'). Rewrite them to relative paths so no
//    import map (an inline script, which a strict CSP would block) is needed.
for (const file of ['tsl/display/BloomNode.js']) {
  const src = await readFile(join(three, 'examples', 'jsm', file), 'utf8');
  const rewritten = src
    .replaceAll(`from 'three/webgpu'`, `from '../three.webgpu.js'`)
    .replaceAll(`from 'three/tsl'`, `from '../three.tsl.js'`);
  if (/^\s*(import|export)\b[^;]*from 'three[/']/m.test(rewritten)) {
    throw new Error(`unresolved bare import left in ${file}`);
  }
  const name = file.split('/').pop();
  await writeFile(join(out, 'addons', name), rewritten);
  await build({
    entryPoints: [join(out, 'addons', name)],
    outfile: join(out, 'addons', name),
    allowOverwrite: true,
    minify: true,
    format: 'esm',
    logLevel: 'warning',
  });
}

await copyFile(join(three, 'LICENSE'), join(out, 'LICENSE'));
const { version } = JSON.parse(await readFile(join(three, 'package.json'), 'utf8'));
await writeFile(join(out, 'VERSION'), `three@${version}\n`);
console.log(`vendored three@${version} -> ${out}`);
