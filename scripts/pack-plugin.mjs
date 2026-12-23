import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const rootPkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
const version = rootPkg.version;
const serverBundlePath = path.join(repoRoot, 'packages', 'server-plugin', 'dist', 'server.mjs');
const webDistDir = path.join(repoRoot, 'packages', 'web', 'dist');
const outDir = path.join(repoRoot, 'dist');

if (!fs.existsSync(serverBundlePath)) {
  throw new Error(`Missing server bundle at ${serverBundlePath}. Run pnpm build first.`);
}
if (!fs.existsSync(path.join(webDistDir, 'index.html'))) {
  throw new Error(`Missing web dist at ${webDistDir}. Run pnpm build first.`);
}

function writeOctal(buf, offset, length, value) {
  const str = value.toString(8).padStart(length - 1, '0');
  buf.write(str, offset, length - 1, 'ascii');
  buf[offset + length - 1] = 0;
}

function createTarHeader(entryPath, size, typeFlag = '0') {
  const header = Buffer.alloc(512, 0);
  const normalized = entryPath.replace(/\\/g, '/');

  let name = normalized;
  let prefix = '';
  if (Buffer.byteLength(normalized, 'utf8') > 100) {
    const slashIdx = normalized.lastIndexOf('/');
    if (slashIdx > 0) {
      prefix = normalized.slice(0, slashIdx);
      name = normalized.slice(slashIdx + 1);
    }
  }

  header.write(name, 0, 100, 'utf8');
  writeOctal(header, 100, 8, typeFlag === '5' ? 0o755 : 0o644);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, 0); // deterministic mtime for reproducible SHA-256
  header.fill(0x20, 148, 156); // checksum placeholder
  header[156] = typeFlag.charCodeAt(0);
  header.write('ustar', 257, 5, 'ascii');
  header[262] = 0;
  header.write('00', 263, 2, 'ascii');
  if (prefix) {
    header.write(prefix, 345, 155, 'utf8');
  }

  let checksum = 0;
  for (let i = 0; i < 512; i++) checksum += header[i];
  const chkStr = checksum.toString(8).padStart(6, '0');
  header.write(chkStr, 148, 6, 'ascii');
  header[154] = 0;
  header[155] = 0x20;
  return header;
}

function createPaxEntry(entryPath) {
  const recordBody = `path=${entryPath}\n`;
  let totalLen = Buffer.byteLength(recordBody, 'utf8') + 1;
  let line = '';
  for (let i = 0; i < 4; i++) {
    const lenStr = String(totalLen);
    line = `${lenStr} ${recordBody}`;
    const actual = Buffer.byteLength(line, 'utf8');
    if (actual === totalLen) break;
    totalLen = actual;
  }
  const paxData = Buffer.from(line, 'utf8');
  const paxHeader = createTarHeader(`PaxHeaders/${path.basename(entryPath).slice(0, 60)}`, paxData.length, 'x');
  const padLen = (512 - (paxData.length % 512)) % 512;
  return Buffer.concat([paxHeader, paxData, Buffer.alloc(padLen, 0)]);
}

function appendFileEntry(chunks, entryPath, content) {
  const normalized = entryPath.replace(/\\/g, '/');
  if (Buffer.byteLength(normalized, 'utf8') > 100) {
    chunks.push(createPaxEntry(normalized));
  }
  const header = createTarHeader(normalized.slice(0, 100), content.length, '0');
  const padLen = (512 - (content.length % 512)) % 512;
  chunks.push(header, content, Buffer.alloc(padLen, 0));
}

function collectFiles(dir, prefix, result = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      collectFiles(full, rel, result);
    } else if (entry.isFile()) {
      result.push({ full, rel });
    }
  }
  return result;
}

const chunks = [];
appendFileEntry(chunks, 'server.mjs', fs.readFileSync(serverBundlePath));

const webFiles = collectFiles(webDistDir, 'web').sort((a, b) => a.rel.localeCompare(b.rel));
for (const file of webFiles) {
  appendFileEntry(chunks, file.rel, fs.readFileSync(file.full));
}
// Two 512-byte zero blocks mark end of archive
chunks.push(Buffer.alloc(1024, 0));

const tarBuffer = Buffer.concat(chunks);
const gzBuffer = gzipSync(tarBuffer, { level: 9 });

fs.mkdirSync(outDir, { recursive: true });
const bundleFileName = `juno-plugin-${version}.tar.gz`;
const bundleOutPath = path.join(outDir, bundleFileName);
fs.writeFileSync(bundleOutPath, gzBuffer);

const sha256 = createHash('sha256').update(gzBuffer).digest('hex');
const sizeBytes = gzBuffer.length;

const manifest = {
  schemaVersion: 1,
  apiVersion: 1,
  // Host calls outside this list throw. The ranking page is served by Veyvox itself, so 'ranking.read' is not needed.
  permissions: ['voice.presence', 'profiles.read', 'ranking.write'],
  id: 'juno',
  name: 'Juno',
  version,
  description: 'Self-hosted 2–6 player shedding-card game for Veyvox voice channels with special cards, Duos, Stacking, bots, and Space XP ranking.',
  author: 'bernardokcosta',
  license: 'AGPL-3.0-only',
  homepage: 'https://github.com/bernardokcosta/Juno',
  minPlayers: 2,
  maxPlayers: 6,
  capabilities: {
    ranking: true,
    bots: true,
  },
  bundle: {
    url: `https://github.com/bernardokcosta/Juno/releases/download/v${version}/${bundleFileName}`,
    sha256,
    sizeBytes,
  },
  entry: {
    server: 'server.mjs',
    client: 'web/index.html',
    icon: 'web/icon.webp',
    cover: 'web/cover.webp',
  },
};

fs.writeFileSync(path.join(repoRoot, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Packed ${bundleFileName} (${sizeBytes} bytes, sha256=${sha256})`);
