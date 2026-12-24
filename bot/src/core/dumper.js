import { formatWrongDumperError } from '../config/constants.js';
import { matchesObfuscator } from './detector.js';
import { unescapeLuaString } from './deobfuscator.js';
import { runExternalAdapter } from './runnerBridge.js';

function extractConstants(source) {
  const strings = new Set();
  const numbers = new Set();
  const urls = new Set();

  const strRe = /(["'])((?:\\.|(?!\1)[^\\\r\n]){1,512})\1/g;
  let m;
  while ((m = strRe.exec(source)) !== null) {
    const decoded = unescapeLuaString(m[2]);
    if (decoded.length === 0) continue;
    if (/^https?:\/\//i.test(decoded)) urls.add(decoded);
    strings.add(decoded);
    if (strings.size >= 1500) break;
  }

  // Extract string.char(...) payloads
  const charRe = /string\.char\s*\(\s*(\d{1,3}(?:\s*,\s*\d{1,3})*)\s*\)/g;
  while ((m = charRe.exec(source)) !== null) {
    const nums = m[1].split(',').map((s) => Number(s.trim()));
    if (nums.length >= 2 && nums.every((n) => Number.isInteger(n) && n >= 32 && n <= 126)) {
      const s = nums.map((n) => String.fromCharCode(n)).join('');
      if (/^https?:\/\//i.test(s)) urls.add(s);
      strings.add(s);
    }
  }

  // Extract numeric literals
  const numRe = /\b(?:0[xX][0-9a-fA-F]+|\d+(?:\.\d+)?)\b/g;
  while ((m = numRe.exec(source)) !== null) {
    numbers.add(m[0]);
    if (numbers.size >= 800) break;
  }

  return {
    strings: Array.from(strings),
    numbers: Array.from(numbers),
    urls: Array.from(urls),
  };
}

/**
 * Runs constant extraction for the chosen dumper (Luraph, IronBrew1, wYnFuscate).
 * Rejects mismatched input with:
 *   Wrong constants dumper
 *   ShitVirtualize does not think this file is <Dumper Name>.
 */
export async function runConstantDumper(dumper, source, onProgress) {
  const startedAt = Date.now();
  const steps = dumper.steps || ['Parsing sample', 'Validating structure', 'Formatting dump output'];

  const emit = async (idx) => {
    if (onProgress) await onProgress(idx, steps, Date.now() - startedAt);
  };

  await emit(0);
  await emit(1);

  if (!matchesObfuscator(source, dumper.id)) {
    const err = new Error(formatWrongDumperError(dumper.name));
    err.code = 'WRONG_DUMPER';
    err.dumperName = dumper.name;
    throw err;
  }

  await emit(2);

  // Use external dynamic dumper runner if configured and present
  const external = await runExternalAdapter('dump', dumper.id, source);
  if (external?.output && external.output.trim().length > 0) {
    await emit(steps.length - 1);
    return {
      output: external.output,
      filename: `${dumper.id}_constants.lua`,
      elapsedMs: Date.now() - startedAt,
      mode: 'external',
      counts: null,
    };
  }

  await emit(3);
  const extracted = extractConstants(source);
  await emit(steps.length - 1);

  const lines = [
    `-- ShitVirtualize constants dump (${dumper.name})`,
    `-- Strings: ${extracted.strings.length} | Numbers: ${extracted.numbers.length} | URLs: ${extracted.urls.length}`,
    `-- Note: Dynamic VM constant hooking requires ./runners/dump_${dumper.id}.(js|py|lua) with ENABLE_EXTERNAL_RUNNERS=true.`,
    '',
  ];

  if (extracted.urls.length > 0) {
    lines.push('-- Detected URLs');
    for (const u of extracted.urls) lines.push(`--   ${u}`);
    lines.push('');
  }

  lines.push('return {');
  lines.push('    strings = {');
  for (const s of extracted.strings) {
    const escaped = s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '\\r').replace(/\n/g, '\\n');
    lines.push(`        "${escaped}",`);
  }
  lines.push('    },');
  lines.push('    numbers = {');
  for (const n of extracted.numbers.slice(0, 300)) {
    lines.push(`        ${n},`);
  }
  lines.push('    },');
  lines.push('}');

  return {
    output: `${lines.join('\n')}\n`,
    filename: `${dumper.id}_constants.lua`,
    elapsedMs: Date.now() - startedAt,
    mode: 'static',
    counts: {
      strings: extracted.strings.length,
      numbers: extracted.numbers.length,
      urls: extracted.urls.length,
    },
  };
}
