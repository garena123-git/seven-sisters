#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const inputArg = process.argv[2];
const outputArg = process.argv[3];
if (!inputArg) {
  throw new Error('Usage: node scripts/stage-webp-upload.mjs <image.webp> [output-dir]');
}

const input = path.resolve(inputArg);
if (!fs.existsSync(input) || !fs.statSync(input).isFile()) {
  throw new Error(`Input file does not exist or is not a file: ${input}`);
}
const bytes = fs.readFileSync(input);
if (bytes.length < 12 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') {
  throw new Error('Input is not a valid RIFF/WebP file. No transfer files were written.');
}

const base64 = bytes.toString('base64');
const chunkChars = 12000; // divisible by four; keeps Base64 chunk boundaries valid
const filename = path.basename(input);
const outputDir = outputArg
  ? path.resolve(outputArg)
  : path.join(os.tmpdir(), `seven-sisters-webp-${path.parse(filename).name}-${Date.now()}`);

if (fs.existsSync(outputDir)) {
  const stat = fs.statSync(outputDir);
  if (!stat.isDirectory()) {
    throw new Error(`Output path exists and is not a directory: ${outputDir}`);
  }
  if (fs.readdirSync(outputDir).length > 0) {
    throw new Error(`Output directory is not empty; nothing was deleted: ${outputDir}. Choose a new directory.`);
  }
} else {
  fs.mkdirSync(outputDir, { recursive: true });
}

const chunkCount = Math.ceil(base64.length / chunkChars);
const chunkManifest = [];
for (let i = 0; i < chunkCount; i++) {
  const name = `chunk-${String(i + 1).padStart(4, '0')}.txt`;
  const part = base64.slice(i * chunkChars, (i + 1) * chunkChars);
  fs.writeFileSync(path.join(outputDir, name), part, { encoding: 'ascii', flag: 'wx' });
  chunkManifest.push({
    name,
    chars: part.length,
    sha256: crypto.createHash('sha256').update(part, 'ascii').digest('hex'),
  });
}

const metadata = {
  filename,
  mime_type: 'image/webp',
  bytes: bytes.length,
  base64_chars: base64.length,
  chunk_chars: chunkChars,
  chunks: chunkCount,
  sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  // Git blob object ID = SHA-1("blob <byte-count>\0" + raw bytes).
  git_blob_sha: crypto.createHash('sha1')
    .update(Buffer.from(`blob ${bytes.length}\0`, 'ascii'))
    .update(bytes)
    .digest('hex'),
  chunk_manifest: chunkManifest,
};
fs.writeFileSync(path.join(outputDir, 'manifest.json'), `${JSON.stringify(metadata, null, 2)}\n`, { flag: 'wx' });

console.log(JSON.stringify({ ...metadata, output_dir: outputDir }, null, 2));