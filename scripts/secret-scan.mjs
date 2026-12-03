#!/usr/bin/env node
/**
 * Lightweight repository secret scan for local use and CI.
 *
 * It prints file/line and the matched rule only — never the matched value.
 * This is a guardrail, not a replacement for a dedicated secret scanner.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const ROOT = process.cwd();
const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  '.next',
  'out',
  'dist',
  'dist-migrate',
  'coverage',
  'data/storage',
  'data/photos',
]);
const MAX_BYTES = 1_500_000;

const RULES = [
  { name: 'private-key', pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
  { name: 'aws-access-key', pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'github-token', pattern: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: 'slack-token', pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'openai-key', pattern: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { name: 'google-api-key', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'bearer-token', pattern: /\bBearer\s+[A-Za-z0-9._~+/-]{20,}=*/ },
  {
    name: 'env-credential',
    pattern:
      /^\s*(?:AI_API_KEY|LITELLM_API_KEY|S3_ACCESS_KEY_ID|S3_SECRET_ACCESS_KEY|POSTGRES_PASSWORD|RUSTFS_ACCESS_KEY|RUSTFS_SECRET_KEY)\s*=\s*(\S+)/m,
    allowValue: (value) =>
      value === '' ||
      value === '""' ||
      value === "''" ||
      /^(?:test|mock|fake|dummy|example|placeholder|change[_-]?me|\.\.\.|<.*>|\$\{.*\})$/i.test(
        value,
      ) ||
      value.startsWith('$'),
  },
];

async function* walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = path.relative(ROOT, path.join(directory, entry.name));
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(relative) || SKIP_DIRS.has(entry.name)) continue;
      yield* walk(path.join(directory, entry.name));
      continue;
    }
    if (!entry.isFile()) continue;
    const full = path.join(directory, entry.name);
    const info = await stat(full);
    if (info.size > MAX_BYTES) continue;
    const bytes = await readFile(full);
    if (bytes.includes(0)) continue;
    yield { relative, text: bytes.toString('utf8') };
  }
}

const findings = [];
for await (const file of walk(ROOT)) {
  const lines = file.text.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    for (const rule of RULES) {
      const match = rule.pattern.exec(line);
      if (!match) continue;
      if (rule.allowValue && match[1] && rule.allowValue(match[1])) continue;
      findings.push({ file: file.relative, line: index + 1, rule: rule.name });
    }
  }
}

if (findings.length === 0) {
  console.log('secret scan: no findings');
  process.exit(0);
}

console.error(`secret scan: ${findings.length} potential finding(s)`);
for (const finding of findings) {
  console.error(`  ${finding.file}:${finding.line} [${finding.rule}]`);
}
console.error('Values are intentionally not printed. Review and remove/rotate before publishing.');
process.exit(1);
