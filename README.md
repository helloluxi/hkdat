# hkdat

CLI editor for Hollow Knight / Silksong `.dat` save files. Decrypts, edits fields, and re-encrypts in-place with timestamped backups. Includes a Monaco-based web UI for full JSON editing.

## Install

```sh
git clone https://github.com/helloluxi/hkdat
cd hkdat
npm install
npm link
```

Save folders are **auto-detected** on first run (Steam Proton on Linux, native paths on macOS/Windows).

## Usage

```sh
hkdat state                     # show active game, slot, folder
hkdat use <hk1|hkss>            # switch game
hkdat slot [n]                  # get/set default slot (1–4)

hkdat list                      # list slots + backups for both games
hkdat get <field>               # read a field  (e.g. geo, maxHealth)
hkdat set <field> <value>       # patch a field + backup + re-encrypt
hkdat open                      # open Monaco editor in browser (Ctrl+Enter to save)
hkdat restore [backup]          # restore from a .dat.bak file

hkdat path-hk1 <folder>         # override HK1 save folder
hkdat path-hkss <folder>        # override HKSS save folder
```

Fields use dot-notation (`playerData.geo`) or bare leaf name (`geo`) — ambiguous names error with a list of matches.

Values are auto-coerced: `9999` → number, `true`/`false` → boolean, else string.

## Save file locations

| Platform | HK1 | HKSS |
|----------|-----|------|
| Linux (Steam Proton) | `~/.local/share/Steam/steamapps/compatdata/367520/pfx/.../Team Cherry/Hollow Knight/` | `~/.local/share/Steam/steamapps/compatdata/1030300/pfx/.../Team Cherry/Hollow Knight Silksong/` |
| Linux (native/GOG) | `~/.config/unity3d/Team Cherry/Hollow Knight/` | `~/.config/unity3d/Team Cherry/Hollow Knight Silksong/` |
| macOS | `~/Library/Application Support/com.TeamCherry.HollowKnight/` | `~/Library/Application Support/unity.Team-Cherry.Silksong/` |
| Windows | `%APPDATA%\..\LocalLow\Team Cherry\Hollow Knight\` | `%APPDATA%\..\LocalLow\Team Cherry\Hollow Knight Silksong\` |
