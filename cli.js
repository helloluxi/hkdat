#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { maybeInit, getActive, setActive, getProfile, setProfilePath, setSlot, requireContext, slotPath } = require('./src/config');
const { encrypt, decrypt } = require('./src/crypto');

const USAGE = `
hkdat — Hollow Knight .dat save editor

Usage:
  hkdat state                      show active game, slot, and save folder
  hkdat use <hk1|hkss>             switch active game
  hkdat slot [n]                   set default slot for active game (1–4); no arg → print current
  hkdat path-hk1 <folder>          set HK1 save folder manually
  hkdat path-hkss <folder>         set HKSS save folder manually
  hkdat list                       list slots + backups for both games
  hkdat open                       open current slot in browser with Monaco editor
  hkdat get <field>                print a field value (dot-notation or bare leaf name)
  hkdat set <field> <value>        patch a field + backup + re-encrypt in-place
  hkdat restore [backup]           restore a backup → re-encrypt → overwrite current slot
  hkdat help                       show this help

Examples:
  hkdat use hkss
  hkdat slot 2
  hkdat get geo
  hkdat set geo 9999
  hkdat use hk1
  hkdat state
`.trim();

const [,, cmd, ...args] = process.argv;

if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
  console.log(USAGE);
  process.exit(0);
}

(async function main() {
  try {
    maybeInit();

    if (cmd === 'state') {
      const game = getActive();
      const profile = getProfile(game);
      process.stderr.write(`game:   ${game}\nslot:   ${profile.slot}\nfolder: ${profile.saveFolder || '(not set)'}\n`);
      return;
    }

    if (cmd === 'use') {
      const game = args[0];
      if (game !== 'hk1' && game !== 'hkss') printErr('Usage: hkdat use <hk1|hkss>');
      setActive(game);
      console.error(`Active game → ${game}`);
      return;
    }

    if (cmd === 'path-hk1' || cmd === 'path-hkss') {
      const game = cmd === 'path-hk1' ? 'hk1' : 'hkss';
      if (!args[0]) printErr(`Usage: hkdat ${cmd} <folder>`);
      const abs = setProfilePath(game, args[0]);
      console.error(`Save folder (${game}) set to ${abs}`);
      return;
    }

    if (cmd === 'slot') {
      const game = getActive();
      const profile = getProfile(game);
      if (!args[0]) {
        console.error(`Slot (${game}): ${profile.slot}`);
        return;
      }
      const n = parseSlot(args[0]);
      setSlot(n);
      console.error(`${game} slot → ${n}`);
      return;
    }

    if (cmd === 'list') {
      listBoth();
      return;
    }

    if (cmd === 'open') {
      const { game, saveFolder, slot } = requireContext();
      const { startServer } = require('./src/server');
      startServer(slot, saveFolder, game);
      return;
    }

    if (cmd === 'get') {
      const field = args[0];
      if (!field) printErr('Usage: hkdat get <field>');
      const { saveFolder, slot } = requireContext();
      const json = decrypt(fs.readFileSync(slotPath(saveFolder, slot)));
      const data = JSON.parse(json);
      const resolvedPath = resolvePath(data, field);
      const val = dotGet(data, resolvedPath);
      if (resolvedPath !== field) console.error(`Resolved to ${resolvedPath}`);
      console.log(typeof val === 'object' ? JSON.stringify(val, null, 2) : val);
      return;
    }

    if (cmd === 'set') {
      const field = args[0];
      const rawVal = args[1];
      if (!field || rawVal === undefined) printErr('Usage: hkdat set <field> <value>');
      const { game, saveFolder, slot } = requireContext();
      const datFile = slotPath(saveFolder, slot);
      const json = decrypt(fs.readFileSync(datFile));
      const data = JSON.parse(json);
      const resolvedPath = resolvePath(data, field);
      const coerced = coerceValue(rawVal);
      dotSet(data, resolvedPath, coerced);
      writeWithBackup(datFile, saveFolder, slot, JSON.stringify(data));
      console.error(`${game}:${slot} ${resolvedPath} = ${JSON.stringify(coerced)}`);
      return;
    }

    if (cmd === 'restore') {
      const { game, saveFolder, slot } = requireContext();
      const datFile = slotPath(saveFolder, slot);
      let backupFile = args[0];

      if (!backupFile) {
        backupFile = pickBackup(saveFolder, slot);
        if (!backupFile) printErr(`No .dat.bak files found for slot ${slot} in ${saveFolder}`);
      }

      const backupPath = path.isAbsolute(backupFile)
        ? backupFile
        : path.join(saveFolder, backupFile);

      if (!fs.existsSync(backupPath)) printErr(`Backup file not found: ${backupPath}`);

      let json;
      try {
        json = decrypt(fs.readFileSync(backupPath));
        JSON.parse(json);
      } catch (err) {
        printErr(`Backup failed to decrypt/parse: ${err.message}`);
      }

      writeWithBackup(datFile, saveFolder, slot, json);
      console.error(`${game}:${slot} restored from ${path.basename(backupPath)}`);
      return;
    }

    console.error(`Unknown command '${cmd}'\n`);
    console.error(USAGE);
    process.exit(1);

  } catch (err) {
    printErr(err.message);
  }
})();

function writeWithBackup(datFile, saveFolder, slot, jsonString) {
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const backupName = `user${slot}.${ts}.dat.bak`;
  const backupPath = path.join(saveFolder, backupName);
  if (fs.existsSync(datFile)) {
    fs.copyFileSync(datFile, backupPath);
    console.error(`Backed up to ${backupName}`);
  }
  fs.writeFileSync(datFile, encrypt(jsonString));
}

function resolvePath(obj, field) {
  if (dotGet(obj, field) !== undefined) return field;
  const matches = leafSearch(obj, field.split('.').pop(), '');
  if (matches.length === 0) printErr(`Field not found: ${field}`);
  if (matches.length > 1) {
    printErr(`Ambiguous field '${field}' — matched ${matches.length} paths:\n` +
      matches.map(p => `  ${p}`).join('\n') +
      '\nUse the full dot-path to disambiguate.');
  }
  return matches[0];
}

function leafSearch(obj, leafName, prefix) {
  const results = [];
  for (const key of Object.keys(obj)) {
    const fullPath = prefix ? `${prefix}.${key}` : key;
    if (key === leafName) results.push(fullPath);
    if (obj[key] !== null && typeof obj[key] === 'object' && !Array.isArray(obj[key])) {
      results.push(...leafSearch(obj[key], leafName, fullPath));
    }
  }
  return results;
}

function dotGet(obj, dotPath) {
  return dotPath.split('.').reduce((cur, key) => cur != null ? cur[key] : undefined, obj);
}

function dotSet(obj, dotPath, value) {
  const keys = dotPath.split('.');
  const last = keys.pop();
  const target = keys.reduce((cur, key) => {
    if (cur[key] == null || typeof cur[key] !== 'object') cur[key] = {};
    return cur[key];
  }, obj);
  target[last] = value;
}

function coerceValue(raw) {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (raw === 'null') return null;
  const num = Number(raw);
  if (!isNaN(num) && raw.trim() !== '') return num;
  return raw;
}

function listBoth() {
  const SLOT_W = 6, NAME_W = 42, SIZE_W = 10;
  const header = `${'Slot'.padEnd(SLOT_W)}${'File'.padEnd(NAME_W)}${'Size'.padStart(SIZE_W)}  Modified`;
  const sep = '-'.repeat(header.length);
  const active = getActive();

  for (const game of ['hk1', 'hkss']) {
    const profile = getProfile(game);
    const marker = game === active ? '▶ ' : '  ';
    console.log(`\n${marker}[${game}]${profile.saveFolder ? '  ' + profile.saveFolder : '  (no folder set)'}`);
    if (!profile.saveFolder || !fs.existsSync(profile.saveFolder)) {
      console.log(`  (folder not found)`);
      continue;
    }
    console.log(header);
    console.log(sep);
    for (let n = 1; n <= 4; n++) {
      const datFile = slotPath(profile.saveFolder, n);
      const exists = fs.existsSync(datFile);
      const stat = exists ? fs.statSync(datFile) : null;
      const size = stat ? formatBytes(stat.size) : '—';
      const mtime = stat ? stat.mtime.toLocaleString() : '—';
      const slotMarker = n === profile.slot ? '* ' : '  ';
      console.log(`${(slotMarker + n).padEnd(SLOT_W)}${`user${n}.dat${exists ? '' : ' (missing)'}`.padEnd(NAME_W)}${size.padStart(SIZE_W)}  ${mtime}`);
      if (exists) {
        fs.readdirSync(profile.saveFolder)
          .filter(f => f.startsWith(`user${n}.`) && f.endsWith('.dat.bak'))
          .sort().reverse()
          .forEach(bak => {
            const bs = fs.statSync(path.join(profile.saveFolder, bak));
            const name = bak.length > NAME_W - 1 ? '\u2026' + bak.slice(-(NAME_W - 2)) : bak;
            console.log(`${''.padEnd(SLOT_W)}${name.padEnd(NAME_W)}${formatBytes(bs.size).padStart(SIZE_W)}  ${bs.mtime.toLocaleString()}`);
          });
      }
    }
  }
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function parseSlot(val) {
  const n = parseInt(val, 10);
  if (!val || isNaN(n) || n < 1 || n > 4) printErr(`Slot must be 1–4 (got: ${val})`);
  return n;
}

function pickBackup(saveFolder, slot) {
  const files = fs.readdirSync(saveFolder)
    .filter(f => f.startsWith(`user${slot}.`) && f.endsWith('.dat.bak'))
    .sort().reverse();

  if (files.length === 0) return null;

  console.error(`
Available backups for slot ${slot}:`);
  files.forEach((f, i) => console.error(`  [${i + 1}] ${f}`));
  process.stderr.write(`\nChoose [1–${files.length}]: `);

  const buf = Buffer.alloc(16);
  let len;
  try { len = fs.readSync(fs.openSync('/dev/tty', 'r'), buf, 0, buf.length, null); }
  catch { len = fs.readSync(0, buf, 0, buf.length, null); }
  const choice = parseInt(buf.slice(0, len).toString().trim(), 10);
  if (isNaN(choice) || choice < 1 || choice > files.length) printErr('Invalid choice');
  return files[choice - 1];
}

function printErr(msg) {
  console.error(`Error: ${msg}`);
  process.exit(1);
}
