#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { GAMES, maybeInit, getActive, setActive, getProfile, setProfilePath, setSlot, requireContext, slotPath } = require('./src/config');
const { encrypt, decrypt } = require('./src/crypto');

const USAGE = `
hkdat — Hollow Knight .dat save editor

Usage:
  hkdat use <hk|ss>                switch active game
  hkdat slot [n]                   set default slot (1–4); no arg → print current
  hkdat path-hk <folder>           set HK save folder manually
  hkdat path-ss <folder>           set Silksong save folder manually
  hkdat list                       list all slots + backups (★ = current)
  hkdat ui                         open current slot in Monaco editor
  hkdat get <field>                print a field value
  hkdat set <f=v> [f2=v2 ...]      patch field(s) + backup + re-encrypt
  hkdat restore [n]                restore backup (no arg → picker, n → nth backup)
  hkdat help                       show this help

Examples:
  hkdat use ss
  hkdat slot 2
  hkdat get geo
  hkdat set geo=9999
  hkdat set geo=9999 maxHealth=9
`.trim();

const [,, cmd, ...args] = process.argv;

if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') {
  console.log(USAGE);
  process.exit(0);
}

(async function main() {
  try {
    maybeInit();

    if (cmd === 'use') {
      if (!GAMES[args[0]]) printErr('Usage: hkdat use <hk|ss>');
      setActive(args[0]);
      console.error(`Active game → ${GAMES[args[0]].name}`);
      return;
    }

    if (cmd === 'path-hk' || cmd === 'path-ss') {
      const game = cmd.slice(5);
      if (!args[0]) printErr(`Usage: hkdat ${cmd} <folder>`);
      const abs = setProfilePath(game, args[0]);
      console.error(`Save folder (${GAMES[game].name}) → ${abs}`);
      return;
    }

    if (cmd === 'slot') {
      const game = getActive();
      const profile = getProfile(game);
      if (!args[0]) { console.error(`Slot (${game}): ${profile.slot}`); return; }
      const n = parseSlot(args[0]);
      setSlot(n);
      console.error(`${game} slot → ${n}`);
      return;
    }

    if (cmd === 'list') { listBoth(); return; }

    if (cmd === 'ui') {
      const { game, saveFolder, slot } = requireContext();
      const { startServer } = require('./src/server');
      startServer(slot, saveFolder, game);
      return;
    }

    if (cmd === 'get') {
      const field = args[0];
      if (!field) printErr('Usage: hkdat get <field>');
      const { saveFolder, slot } = requireContext();
      const data = JSON.parse(decrypt(fs.readFileSync(slotPath(saveFolder, slot))));
      const resolved = resolvePath(data, field);
      const val = dotGet(data, resolved);
      if (resolved !== field) console.error(`Resolved to ${resolved}`);
      console.log(typeof val === 'object' ? JSON.stringify(val, null, 2) : val);
      return;
    }

    if (cmd === 'set') {
      if (args.length === 0) printErr('Usage: hkdat set <field>=<value> [...]');
      const { game, saveFolder, slot } = requireContext();
      const datFile = slotPath(saveFolder, slot);
      const data = JSON.parse(decrypt(fs.readFileSync(datFile)));
      const pairs = [];
      for (const arg of args) {
        const eq = arg.indexOf('=');
        if (eq < 1) printErr(`Invalid: '${arg}' — use field=value`);
        const resolved = resolvePath(data, arg.slice(0, eq));
        const coerced = coerceValue(arg.slice(eq + 1));
        dotSet(data, resolved, coerced);
        pairs.push(`${resolved} = ${JSON.stringify(coerced)}`);
      }
      writeWithBackup(datFile, saveFolder, slot, JSON.stringify(data));
      console.error(`${game}:${slot} ${pairs.join(', ')}`);
      return;
    }

    if (cmd === 'restore') {
      const { game, saveFolder, slot } = requireContext();
      const datFile = slotPath(saveFolder, slot);
      let backupFile = args[0];

      if (!backupFile) {
        backupFile = pickBackup(saveFolder, slot);
        if (!backupFile) printErr(`No backups for slot ${slot}`);
      } else {
        const idx = parseInt(backupFile, 10);
        if (!isNaN(idx) && String(idx) === backupFile) {
          const files = listBackups(saveFolder, slot);
          if (files.length === 0) printErr(`No backups for slot ${slot}`);
          if (idx < 1 || idx > files.length) printErr(`Invalid index ${idx} (1–${files.length})`);
          backupFile = files[idx - 1];
        }
      }

      const backupPath = path.isAbsolute(backupFile) ? backupFile : path.join(saveFolder, backupFile);
      if (!fs.existsSync(backupPath)) printErr(`Not found: ${backupPath}`);

      let json;
      try { json = decrypt(fs.readFileSync(backupPath)); JSON.parse(json); }
      catch (err) { printErr(`Backup corrupt: ${err.message}`); }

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
    printErr(`Ambiguous '${field}' — matched:\n` + matches.map(p => `  ${p}`).join('\n') + '\nUse full dot-path.');
  }
  return matches[0];
}

function leafSearch(obj, leaf, prefix) {
  const results = [];
  for (const key of Object.keys(obj)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (key === leaf) results.push(full);
    if (obj[key] !== null && typeof obj[key] === 'object' && !Array.isArray(obj[key])) {
      results.push(...leafSearch(obj[key], leaf, full));
    }
  }
  return results;
}

function dotGet(obj, p) { return p.split('.').reduce((c, k) => c != null ? c[k] : undefined, obj); }

function dotSet(obj, p, value) {
  const keys = p.split('.');
  const last = keys.pop();
  const target = keys.reduce((c, k) => { if (c[k] == null || typeof c[k] !== 'object') c[k] = {}; return c[k]; }, obj);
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

  for (const id of ['hk', 'ss']) {
    const profile = getProfile(id);
    const marker = id === active ? '▶ ' : '  ';
    console.log(`\n${marker}${GAMES[id].name}${profile.saveFolder ? '  ' + profile.saveFolder : '  (no folder)'}`);
    if (!profile.saveFolder || !fs.existsSync(profile.saveFolder)) { console.log('  (not found)'); continue; }
    console.log(header);
    console.log(sep);
    for (let n = 1; n <= 4; n++) {
      const datFile = slotPath(profile.saveFolder, n);
      const exists = fs.existsSync(datFile);
      const stat = exists ? fs.statSync(datFile) : null;
      const size = stat ? formatBytes(stat.size) : '—';
      const mtime = stat ? stat.mtime.toLocaleString() : '—';
      const sm = n === profile.slot ? '* ' : '  ';
      console.log(`${(sm + n).padEnd(SLOT_W)}${`user${n}.dat${exists ? '' : ' (missing)'}`.padEnd(NAME_W)}${size.padStart(SIZE_W)}  ${mtime}`);
      if (exists) {
        listBackups(profile.saveFolder, n).forEach(bak => {
          const bs = fs.statSync(path.join(profile.saveFolder, bak));
          const name = bak.length > NAME_W - 1 ? '…' + bak.slice(-(NAME_W - 2)) : bak;
          console.log(`${''.padEnd(SLOT_W)}${name.padEnd(NAME_W)}${formatBytes(bs.size).padStart(SIZE_W)}  ${bs.mtime.toLocaleString()}`);
        });
      }
    }
  }
}

function formatBytes(b) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

function parseSlot(v) {
  const n = parseInt(v, 10);
  if (!v || isNaN(n) || n < 1 || n > 4) printErr(`Slot must be 1–4 (got: ${v})`);
  return n;
}

function listBackups(saveFolder, slot) {
  return fs.readdirSync(saveFolder).filter(f => f.startsWith(`user${slot}.`) && f.endsWith('.dat.bak')).sort().reverse();
}

function pickBackup(saveFolder, slot) {
  const files = listBackups(saveFolder, slot);
  if (files.length === 0) return null;
  console.error(`\nBackups for slot ${slot}:`);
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

function printErr(msg) { console.error(`Error: ${msg}`); process.exit(1); }
