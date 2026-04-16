'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const CONFIG_DIR = path.join(os.homedir(), '.config', 'hkdat');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

const KNOWN_PATHS = {
  hk1: [
    path.join(os.homedir(), '.local/share/Steam/steamapps/compatdata/367520/pfx/drive_c/users/steamuser/AppData/LocalLow/Team Cherry/Hollow Knight'),
    path.join(os.homedir(), '.config/unity3d/Team Cherry/Hollow Knight'),
    path.join(os.homedir(), 'Library/Application Support/com.TeamCherry.HollowKnight'),
  ],
  hkss: [
    path.join(os.homedir(), '.config/unity3d/Team Cherry/Hollow Knight Silksong/1477585941'),
    path.join(os.homedir(), '.local/share/Steam/steamapps/compatdata/1477585941/pfx/drive_c/users/steamuser/AppData/LocalLow/Team Cherry/Hollow Knight Silksong'),
    path.join(os.homedir(), 'Library/Application Support/com.TeamCherry.HollowKnightSilksong'),
  ],
};

function load() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function persist(data) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function autoDetect() {
  const found = {};
  for (const [game, candidates] of Object.entries(KNOWN_PATHS)) {
    for (const p of candidates) {
      if (fs.existsSync(p)) { found[game] = p; break; }
    }
  }
  return found;
}

function maybeInit() {
  const cfg = load();
  if (cfg.profiles) return cfg;
  const detected = autoDetect();
  cfg.profiles = { hk1: { saveFolder: detected.hk1 || null, slot: 1 }, hkss: { saveFolder: detected.hkss || null, slot: 1 } };
  cfg.active = detected.hk1 ? 'hk1' : detected.hkss ? 'hkss' : 'hk1';
  persist(cfg);
  return cfg;
}

function getActive() {
  return maybeInit().active;
}

function setActive(game) {
  const cfg = maybeInit();
  cfg.active = game;
  persist(cfg);
}

function getProfile(game) {
  const cfg = maybeInit();
  return cfg.profiles[game] || { saveFolder: null, slot: 1 };
}

function setProfilePath(game, folderPath) {
  const abs = path.resolve(folderPath);
  if (!fs.existsSync(abs)) throw new Error(`Path does not exist: ${abs}`);
  const cfg = maybeInit();
  cfg.profiles[game].saveFolder = abs;
  persist(cfg);
  return abs;
}

function setSlot(n) {
  const cfg = maybeInit();
  cfg.profiles[cfg.active].slot = n;
  persist(cfg);
}

function requireContext() {
  const cfg = maybeInit();
  const game = cfg.active;
  const profile = cfg.profiles[game];
  if (!profile.saveFolder) throw new Error(`No save folder for ${game}. Run: hkdat path-${game} <folder>`);
  return { game, saveFolder: profile.saveFolder, slot: profile.slot };
}

function slotPath(folder, slot) {
  return path.join(folder, `user${slot}.dat`);
}

module.exports = { maybeInit, getActive, setActive, getProfile, setProfilePath, setSlot, requireContext, slotPath, KNOWN_PATHS };
