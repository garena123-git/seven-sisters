#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const input = process.argv[2];
const outDir = process.argv[3] || 'webp-transfer-pack';
if (!input) throw new Error('Usage: node scripts/stage-webp-upload.mjs <image.webp> [output-dir]');
const bytes = fs.readFileSync(input);
const base64 = bytes.toString('base64');
const chunkChars = 12000; // divisible by 4; safe Base64 boundaries
fs.mkdirSync(outDir, { recursive: true });
for (const name of fs.readdirSync(outDir)) fs.rmSync(path.join(outDir, name), { recursive: true, force: true });
const chunks = Math.ceil(base64.length / chunkChars);
for (let i = 0; i < chunks; i++) {
  const part = base64.slice(i * chunkChars, (i + 1) * chunkChars);
  fs.writeFileSync(path.join(outDir, `chunk-${String(i + 1).padStart(2, '0')}.txt`), part, 'ascii');
}
const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
const gitBlobSha = execFileSync('git', ['hash-object', input], { encoding: 'utf8' }).trim();
const metadata = { filename: path.basename(input), bytes: bytes.length, base64_chars: base64.length, chunk_chars: chunkChars, chunks, sha256, git_blob_sha: gitBlobSha };
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(metadata, null, 2) + '\n');
console.log(JSON.stringify(metadata, null, 2));
