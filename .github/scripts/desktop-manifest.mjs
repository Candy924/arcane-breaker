import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = process.cwd();
const version = JSON.parse(fs.readFileSync(path.join(root, 'version.json'), 'utf8')).version;

const roots = [
  ['index.html', 'index.html'],
  ['styles.css', 'styles.css'],
  ['version.json', 'version.json'],
];

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(rel));
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(rel);
  }
  return out;
}

for (const file of walk('src')) roots.push([file, file]);
for (const file of walk('vendor')) roots.push([file, file]);

const files = {};
for (const [rel, source] of roots) {
  const data = fs.readFileSync(path.join(root, source));
  files[rel] = {
    size: data.length,
    sha256: crypto.createHash('sha256').update(data).digest('hex'),
  };
}

const manifest = { version: String(version), files };
fs.writeFileSync(path.join(root, 'desktop-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`desktop-manifest.json: version ${version}, ${Object.keys(files).length} files`);
