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
hkdat use <hk|ss>               # switch game
hkdat slot <slot_index>         # get/set default slot (1–4)

hkdat list                      # list all slots + backups for both games (★ = current)
hkdat get <field>               # read a field
hkdat set <f=v> <f2=v2> ...     # patch field(s) + backup + re-encrypt
hkdat ui                        # open Monaco editor in browser (Ctrl+Enter to save)
hkdat restore <backup_index>    # restore backup (no arg → picker, n → nth backup)

hkdat path-hk <folder>          # override HK save folder
hkdat path-ss <folder>          # override Silksong save folder
```

Fields use dot-notation (`playerData.geo`) or bare leaf name (`geo`) — ambiguous names error with a list of matches.

Values are auto-coerced: `9999` → number, `true`/`false` → boolean, else string.

## Reading fields

```sh
hkdat get geo                  # → 10517
hkdat get maxHealth            # → 9
hkdat get permadeathMode       # → 0 (normal) or 1 (steel soul)
hkdat get equippedCharms       # → [25,39,3,32,18]
```

## Common edits

### Hollow Knight (HK1)

```sh
# Geo & health
hkdat set geo=99999
hkdat set maxHealth=9

# Make fragile charms unbreakable (charms 23/24/25 = heart/greed/strength)
hkdat set fragileHealth_unbreakable=true fragileGreed_unbreakable=true fragileStrength_unbreakable=true

# Steel Soul mode
hkdat set permadeathMode=1

# Multiple fields at once
hkdat set geo=99999 maxHealth=9
```

### Hollow Knight: Silksong (HKSS)

```sh
# Geo & silk
hkdat set geo=99999
hkdat set silkMax=99

# Unlock all skills
hkdat set hasDash=true hasWalljump=true hasDoubleJump=true hasBrolly=true \
  hasQuill=true hasChargeSlash=true hasSuperJump=true hasNeedleThrow=true \
  hasThreadSphere=true hasParry=true hasHarpoonDash=true hasSilkCharge=true \
  hasSilkBomb=true hasSilkBossNeedle=true hasNeedolin=true

# Steel Soul mode
hkdat set permadeathMode=1
```

## Save file locations

| Platform | HK1 | HKSS |
|----------|-----|------|
| Linux (Steam Proton) | `~/.local/share/Steam/steamapps/compatdata/367520/pfx/.../Team Cherry/Hollow Knight/` | `~/.local/share/Steam/steamapps/compatdata/1030300/pfx/.../Team Cherry/Hollow Knight Silksong/` |
| Linux (native/GOG) | `~/.config/unity3d/Team Cherry/Hollow Knight/` | `~/.config/unity3d/Team Cherry/Hollow Knight Silksong/` |
| macOS | `~/Library/Application Support/com.TeamCherry.HollowKnight/` | `~/Library/Application Support/unity.Team-Cherry.Silksong/` |
| Windows | `%APPDATA%\..\LocalLow\Team Cherry\Hollow Knight\` | `%APPDATA%\..\LocalLow\Team Cherry\Hollow Knight Silksong/` |
