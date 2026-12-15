# GTA VI Save Editor - Xbox (VODKA) edition

This is a fork of the GTA VI save editor that edits the **Xbox story saves of the VODKA emulator** on your PC.
It is not made or supported by the original authors.

## Xbox (VODKA) support added

What it does:

- Reads and writes the GTA VI **Xbox story saves** that the VODKA emulator keeps on this PC. No PS5, no GarlicSaves
  key and no account are needed; it never contacts a PS5, GarlicSaves or the Astra XO server. (Two picture features
  of the original editor still load from savegarage.dev: the clothes pictures in Clothing, and the 3D models when you
  press Show in 3D.)
- Finds the save folder and the game files by itself, from VODKA's launcher settings (or VODKA's default data folder).
  When they are somewhere else, press **Choose save folder** / **Choose game folder** on the start screen: any folder
  inside VODKA's data folder works too. The choice is kept (when that folder is gone, VODKA's settings are used again,
  and **Use VODKA's settings** takes the choice back). An unsupported game version is said on the start screen.
- Opens your saves at start. Edit them with the usual editor, then press **Write to Xbox**.
- Every write first makes a backup of the save (the editor's `xbox_backups` folder) and reads the written save back
  before it counts. **Put back my original** restores the saves as they were when read.
- Refuses to write while VODKA runs, and when the game saved again since the saves were read.
- Marks the game's Autosave and warns you about it, and shows each save's % and time as the game's Load menu does.
- Every feature is on, with no limits or counters, and the page shows no Trial labels.

Screenshots:

<img src="docs/images/xbox-editor.jpg" alt="The Xbox edition: your VODKA saves open at start, with the save folder and game folder on the left" width="100%">

<table>
<tr>
<td width="50%"><img src="docs/images/xbox-saves.jpg" alt="Choose a save: the names, % and times the game's Load menu shows"></td>
<td width="50%"><img src="docs/images/xbox-folders.jpg" alt="Saves not found: choose the save folder and the game folder"></td>
</tr>
<tr>
<td align="center"><sub>Your story saves, with the names, % and times of the game's Load menu</sub></td>
<td align="center"><sub>When the saves are somewhere else: choose the folders</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/images/xbox-money.jpg" alt="Money: bank account, savings and cash"></td>
<td width="50%"><img src="docs/images/xbox-vehicles.jpg" alt="Vehicles: garages, the Scooter Bros app and upgrades"></td>
</tr>
<tr>
<td align="center"><sub>Money</sub></td>
<td align="center"><sub>Vehicles and garages</sub></td>
</tr>
</table>

Requirements:

- Windows x64.
- Your own game files of the supported version, **v1.0.2.1** (the folder with `game_scarlett_master.exe`).
- Python 3.12 or newer (to run from source).

Download: get **GTA6SaveEditor-Xbox-win64.zip** from
[Releases](https://github.com/quzopl/astraxo-gta6-save-editor/releases/latest), right-click it → **Extract All**, and
open **GTA6SaveEditor.exe** in the extracted folder. No Python needed. The app keeps its settings and backups in the
`GTA6SaveEditor` folder in your user folder.

Start from source (in the project folder):

```powershell
py -3.12 -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python engine\main.py --open
```

**No key or account needed.** The editor uses the save encryption built into your own game files
(`game_scarlett_master.exe`), so no keys are shipped with it.

The original PS5 editor is still inside. Start the editor with the environment variable `GSE_PS5=1` to use it.

Credits: based on the [GTA VI save editor by JazzBuzz](https://github.com/jazzbuzz/astraxo-gta6-save-editor) and on
[Save Garage by NotHGM](https://github.com/NotHGM/save-garage). See [LICENSE](LICENSE), [NOTICE.md](NOTICE.md) and
[NOTICE-SaveGarage](NOTICE-SaveGarage).

---

## Original README (PS5 edition)

<div align="center">

# Astra XO · GTA VI Save Editor

> **Community additions by Whiteshark:** the exploration work is part of the editor since 0.9.0 (Trophies & Map, Exploration pack, Trial; code in `engine/contrib`).  
> See **[FORK_CHANGES.md](FORK_CHANGES.md)** for every patch (standouts, stunts/challenges, WAiNK map POIs, activities full+times, fishing largest-caught, `exploreUnlock`).  
> Failure modes: **[docs/community-reference/DEAD_ANGLES.md](docs/community-reference/DEAD_ANGLES.md)** · hash tables: **[docs/community-reference/](docs/community-reference/)**.

### Edit your GTA VI story-mode save on PS5. No jailbreak. Free.

**The app is in [Releases](https://github.com/jazzbuzz/astraxo-gta6-save-editor/releases/latest):** download **AstraXoGta6Editor.zip**, right-click → **Extract All**, open **AstraXoGta6Editor.exe**.<br>
Or use the green **Code** button: in that download, double-click **start.bat**. It gets the app for you (one time, about 200 MB) and opens it.

[Everything in the tool](#-everything-in-the-tool) · [Cars](#-cars-with-real-photos) · [Community saves](#-community-saves) · [Share with Friends](#-share-with-friends) · [How to use](#how-to-use) · [FAQ](#faq) · [Contribute](#-community-contributions)

<img src="docs/images/showcase.jpg" alt="Car Studio, Community saves, Share with Friends and Save Doctor" width="100%">

</div>

---

<table>
<tr>
<td align="center" width="25%">🛡️<br><b>Your save is backed up</b><br><sub>every time, one button puts it back</sub></td>
<td align="center" width="25%">🎮<br><b>Nothing on the PS5</b><br><sub>no jailbreak, uses the PS5's own Data Transfer</sub></td>
<td align="center" width="25%">✅<br><b>Checked before upload</b><br><sub>every edited save is read back and tested</sub></td>
<td align="center" width="25%">🌐<br><b>10 languages</b><br><sub>Windows, macOS and Linux, auto updates</sub></td>
</tr>
</table>

Pull your save off the PS5, change what you want, and send it back. Money, weapons, cars, clothing,
outfits, stats, map, collectibles, trophies, or pick a package and get all of it in one click.
Share saves with the community or with a friend, and let Save Doctor fix a broken save.

<div align="center">

<img src="docs/images/editor.jpg" alt="The Astra XO editor: pick a PS5 account and a save, Save Swap and Packages" width="100%">

**▶ Watch the 80-second video** (every step, from finding your PS5 to loading the save in game)

https://github.com/user-attachments/assets/3b0b79bf-4908-40a2-9a97-c661b6725521

<sub>No player? <a href="https://github.com/jazzbuzz/astraxo-gta6-save-editor/raw/main/docs/astraxo-promo.mp4">Download the video (mp4, 9 MB)</a></sub>

</div>

## ✨ Everything in the tool

| | | |
|---|---|---|
| 💵 **Money** | Checking, Family Savings and cash, up to $999M. Lifts the BuckMe limits so the game keeps the new amount. | [Packages](#-packages) |
| 🚗 **Cars** | 200+ cars with real photos, for the phone list or straight into your garages. Car Studio for rims, paint jobs, mods and plates. | [Cars](#-cars-with-real-photos) |
| 🔫 **Weapons** | Every weapon with photos, parts and finishes, gold and camo, max ammo. | [Weapons](#-weapons) |
| 👕 **Clothing & outfits** | 4,000+ clothing pieces for Lucia and Jason, ready-made outfits with photos, and an Outfit editor to build your own. | [Outfits](#-outfits--outfit-editor) |
| 📈 **Stats & story** | Max skills, 240 health, full armor and Focus. Hot Together, clean record, scars and grime removed. | [Packages](#-packages) |
| 🗺️ **World** | Full map revealed, all collectibles, all trophies and challenges, all 62 cheats. | [Packages](#-packages) |
| 🏁 **Completion** *(Trial)* | Finish stunts, robberies, activities, collectibles and more toward 100%. | |
| 🏆 **Trophies by name** *(Trial)* | See all 55 trophies and set the save progress behind 11 of them, one by one. | |
| 🧭 **Exploration pack** *(Trial)* | By Whiteshark: unique cars, stunts, WAiNK scans, races and fishing. | |
| 🔧 **Car Editor** *(Trial)* | Its own page for your cars, in 3D: every part, parts of other cars, one-click looks, paint finishes, wheel fit, presets, share codes. Data and ideas from [Save Garage](https://github.com/NotHGM/save-garage) by NotHGM and its Car Editor Studio by [expcodes](https://github.com/expcodes/save-garage). | |
| 🖋️ **Tattoo editor** *(Trial)* | By [lm3dptfy](https://github.com/lm3dptfy): add or take off tattoos by name, with pictures. | |
| 🛡️ **Bulletproof cars** *(Trial)* | In the Car Studio. From [Save Garage](https://github.com/NotHGM/save-garage/issues/370) by NotHGM, by LeeXDA21 and RH-J3; parts tested by players. | |
| 🧍 **Outfit studio** *(Trial)* | Dress the real 3D Lucia or Jason piece by piece, then save the look as an outfit. | |
| 🔑 **Share codes** *(Trial)* | Paste a Save Garage code for a car or an outfit, or make your own code for a friend. | |
| 🔎 **Inspect save** | See what a save holds (money, cars, clothes, weapons, cheats, progress) before it goes on your PS5. | |
| 🔁 **Save Swap** | Copy any of your saves into your slot, from your PS5 accounts or a folder. Up to 3 at once. | [Save Swap](#-save-swap) |
| 🩺 **Save Doctor** | Finds what can stop your game from loading and fixes it in one click. | [Save Doctor](#-save-doctor) |
| 🌍 **Community saves** | Get saves shared by other players, or share yours. Votes, comments, search. | [Community](#-community-saves) |
| 🤝 **Share with Friends** | Send a save to a friend with a private code. No files to handle. | [Friends](#-share-with-friends) |
| 📱 **Use on phone** | Scan a QR code and use the editor from your phone. | |

---

## 📦 Packages

<img src="docs/images/packages.jpg" alt="Packages: four tiers and your own preloads" width="100%">

Four ready-made tiers (**$25M**, **$100M**, **$500M**, **$1B**), or switch every feature on and off yourself and save it as your own preload.
A tier never lowers what you already have.

## 🚗 Cars with real photos

<img src="docs/images/cars.jpg" alt="Cars: every vehicle with a photo, by class, with Customize" width="100%">

Pick cars by class (Super, Sports, Muscle, SUVs, Motorcycles, Planes, Police, Fire & EMS...) and send them to the
phone's vehicle list. The meters show how much room is left, so the game keeps every car.

<table>
<tr>
<td width="50%"><img src="docs/images/car-studio.jpg" alt="Car Studio: rims, paint jobs, mods and plate"></td>
<td width="50%"><img src="docs/images/garage-copies.jpg" alt="Garage copies: cars parked straight in your garages"></td>
</tr>
<tr>
<td><b>Car Studio</b> <i>(Trial)</i>: 54 rims in 9 families, paint jobs, tuning mods and plates, with a live preview.</td>
<td><b>Garage copies</b>: cars parked straight in free spots of your garages. <b>Your cars</b> lists every car in the save, with Replace and a Garage planner.</td>
</tr>
</table>

## 🔫 Weapons

<img src="docs/images/weapons.jpg" alt="Weapons: every gun with photos, parts and finish" width="100%">

Every weapon for Lucia and Jason, by kind, with **Parts & finish** for each gun. Unlock every variant in one click.

## 👗 Outfits & Outfit editor

<table>
<tr>
<td width="50%"><img src="docs/images/outfits.jpg" alt="Modded outfits: full looks ready to wear"></td>
<td width="50%"><img src="docs/images/outfit-editor.jpg" alt="Outfit editor: build your own outfit from your clothes"></td>
</tr>
<tr>
<td><b>Modded outfits</b>: full looks for Lucia and Jason, ready to wear in the game. <b>Wear now</b> puts one on at once. Photos taken on a PS5.</td>
<td><b>Outfit editor</b> <i>(Trial)</i>: pick one of the 11 outfit places and build your own look from the clothes you own. Every piece is checked first.</td>
</tr>
</table>

Plus a full **Clothing** list: 4,000+ pieces by kind (headwear, tops, shoes, jewellery...), each style and colour.

## 🔁 Save Swap

<img src="docs/images/save-swap.jpg" alt="Save Swap: copy from your PS5 accounts or a folder, into your save" width="100%">

Put another save's whole game (story, money, cars) into your slot. Copy **from** your own PS5 accounts or a folder on your PC,
**into** the save you pick. See what a save holds before you copy it. Swap up to 3 at once: one upload sends them all.

## 🩺 Save Doctor

<img src="docs/images/save-doctor.jpg" alt="Save Doctor: 5 problems found, fix all" width="100%">

Save Doctor reads your save and finds what can stop the game from loading: a broken item list, story clothes added too early,
hidden clothes, car trackers, wheels and more. **Fix all** repairs it, and your original is kept.

## 🌍 Community saves

<img src="docs/images/community.jpg" alt="Community saves: saves from players, for players" width="100%">

Saves from players, for players. Search, sort by **New**, **Most downloaded** or **Best rated**, vote and comment.
One click puts a save on your PS5. Saves checked with Save Doctor get a green mark.

<img src="docs/images/community-share.jpg" alt="Share a save with the community" width="100%">

**Share a save:** pick it from your PS5 or from a folder on your PC. Save Doctor checks it first and can fix it before you share.

## 🤝 Share with Friends

<table>
<tr>
<td width="50%"><img src="docs/images/friends-code.jpg" alt="Your code is ready: send it to your friend"></td>
<td width="50%"><img src="docs/images/friends-receive.jpg" alt="Receive from a friend: type the code, pick the save it replaces"></td>
</tr>
<tr>
<td><b>Send:</b> share a save from your PS5 or from a file on your PC. You get a short private code for your friend.</td>
<td><b>Receive:</b> type your friend's code and pick which of your saves it replaces. Your own save is backed up first.</td>
</tr>
</table>

Private: only people with the code can get the save. Codes stop after 24 hours and the file is deleted.

### New features (Trial)

New save edits carry a **Trial** label until they are confirmed on a real PS5. Among them: Completion, Trophies by name,
the Exploration pack, Outfit studio, Share codes, Outfit editor, Car Studio,
Garage planner, car upgrades (Turbo, Transmission, Nitrous), garages & properties, weapon variants shown in game,
gold plating + camo, all 62 cheats, criminal profile **Professional**, locked relationship **Hot Together**, and removable advanced trackers.

## How to use

<img src="docs/images/connect.jpg" alt="Step 1: Connect your PS5" width="100%">

1. **Download** the newest zip from [Releases](https://github.com/jazzbuzz/astraxo-gta6-save-editor/releases/latest), extract it and open **AstraXoGta6Editor.exe**.
   Allow it through the firewall when Windows asks: the PS5 needs to reach your computer.
   No account is needed: the app opens straight to the editor, which comes inside the zip.
2. **Connect.** PC and PS5 on the same router. Press **Search** and pick your console.
3. **Pair once.** Press **Start pairing**, then on the PS5 open
   **Settings → System → System Software → Data Transfer** and select **GarlicTransfer Pairing**.
   The PS5 says it cannot transfer data. That is expected: the editor shows that pairing is done.
4. **Download** your save. Save in game first, then go back to the PS5 home screen.
5. **Edit.** Pick a package or switch features on one by one, then press **Prepare changes**.
   Want to change more than one save? Press **Change another save too**: every prepared save goes up in the same upload.
6. **Upload.** Delete the GTA VI save on the PS5 first (the PS5 won't overwrite it; your original is
   already backed up on the PC), then send the edited save back and load it in game.

> [!TIP]
> Changed your mind? **Restore** on the Upload page puts your original save back.

## Requirements

- Windows 10 or 11, macOS ([guide](docs/MACOS.md)) or Linux ([guide](docs/LINUX.md))
- PS5 with GTA VI (PPSA01547 or PPSA38500), current firmware, no jailbreak
- PC and PS5 on the same router, and an internet connection
- A free GarlicSaves account: log in once from the editor (your own login; no shared key)

## How it works

PS5 saves are encrypted and the key stays on the console. The editor uses the PS5's built-in Data
Transfer to move the encrypted save to your PC, and the [GarlicSaves](https://garlicsaves.com) service
decrypts and re-encrypts it. A copy of the save is uploaded to that service for this step. The edits
themselves run on your PC, and the edited save is checked before it is written.

## FAQ

**Is it for online?** No. Single-player story mode only. Use it on your own saves.

**The game lowered my money.** The game caps money by the money boxes you own. The Money feature adds
the larger boxes, so the amount stays.

**Upload is stuck on "Waiting for Data Transfer".** Restart the PS5, open Data Transfer again and
select the editor in the list.

**Which languages?** English, 简体中文, 繁體中文, 日本語, 한국어, Español, Português (Brasil), Deutsch, Français, Русский.

More help on [Discord](https://discord.gg/vmpcVMerAN).

## Thanks

Big thanks to **[earthonion](https://github.com/earthonion)**, the maker of
**[GarlicTransfer](https://github.com/earthonion/GarlicTransfer)**, and to the
**[GarlicSaves](https://garlicsaves.com)** service. Their work made it possible to move and decrypt PS5 saves without a
jailbreak, and this editor is built on it. The PS5 transfer code in `vendor/poc` is GarlicTransfer v0.3.7 (GPL-3.0);
every change we made is listed in `vendor/README.md`. More credits in [NOTICE.md](NOTICE.md).

Based on Save Garage by NotHGM (https://github.com/NotHGM/save-garage)

Thanks to **NotHGM**, the maker of **[Save Garage](https://github.com/NotHGM/save-garage)** (GPL-3.0, Copyright (C) 2026
NotHGM). This editor uses save facts and data first found by Save Garage (clothing, saved outfits, car trackers, police
cars, plates, upgrades, weapon variants, garages, the Criminal Profile and Save Doctor's story sets). Save Garage's
NOTICE is kept unchanged in [NOTICE-SaveGarage](NOTICE-SaveGarage), and each file that uses its material says so at the top.
**This editor is a modified version that uses Save Garage material. It is not the official Save Garage, and NotHGM does
not make, check or support it.** Official Save Garage releases: https://github.com/NotHGM/save-garage/releases.
Support the original: https://savegarage.dev/support

The **Outfit editor** uses Save Garage's own save editors, copied unchanged into `engine/sgx` (see `engine/sgx/SOURCE.txt`).
We found them through **[Sidesave / GTA 6 Unlocks](https://github.com/Gabaniasty/sidesave)** by **JTA2K**. Thank you!

## Community

News, updates and new features are posted first on **[Discord](https://discord.gg/vmpcVMerAN)**. Join to get
help, suggest features and hear when a new version is out.

## 🔧 Community contributions

Astra XO is free and open source, and **anyone can help make it better**: experienced developers, beginners, and
people who code with AI tools like **Claude, Codex or Copilot**. You don't need a PS5 for most changes.

- **Found a bug or have an idea?** [Open an issue](https://github.com/jazzbuzz/astraxo-gta6-save-editor/issues/new/choose):
  bug report, feature request or improvement.
- **Want to change the code?** **[CONTRIBUTING.md](CONTRIBUTING.md)** explains every step: fork, install, run the
  editor, test, and send a pull request.
- **Using an AI coding tool?** You're welcome here. Give it **[AGENTS.md](AGENTS.md)** (the project's rules for AI
  tools), and say in your pull request that you used one.
- **First time?** Look for [good first issue](https://github.com/jazzbuzz/astraxo-gta6-save-editor/labels/good%20first%20issue)
  and [help wanted](https://github.com/jazzbuzz/astraxo-gta6-save-editor/labels/help%20wanted).

**The full source is here:** this repository holds the complete source of the free editor, and every update brings its
new source here first. So you always work on the newest code.

**How changes get in:** every pull request is built and tested automatically, and the maintainer reviews it. Only the
maintainer merges into `main`, and merged changes ship in the next release. [SOURCE.md](SOURCE.md) names the exact
source of every release.

## License, credit and rights

- **The editor's source code is here, under [GPL-3.0](LICENSE).** Every release names the source it is built from:
  see [SOURCE.md](SOURCE.md). The free editor inside the GTA app is built from this repository with
  `tools/build_editor.ps1 -Kind free`.
- **Others' work under the GPL:** the GarlicTransfer code in `vendor/poc` (GPL-3.0, by earthonion), the Neon Tide
  data in `engine/neon` (GPL-3.0-or-later) and the Save Garage material (GPL-3.0 with the additional terms in
  [NOTICE-SaveGarage](NOTICE-SaveGarage), by NotHGM). See [NOTICE.md](NOTICE.md).
- **Credit is required.** If you use, change or share any part of the code, keep the copyright and credit
  notices, and credit **Astra XO by JazzBuzz** with a link to this repository (GPL-3.0 section 7(b)).
- **The Astra XO name and logo are not licensed.** Nobody may use the Astra XO name, logo or branding
  (GPL-3.0 section 7(e)). A changed copy must not be called Astra XO or look like the official app.
- **Not for sale.** Nobody may sell or hand out a copy as "Astra XO" or as the official app. Get Astra XO only
  from the official [Discord](https://discord.gg/vmpcVMerAN) or this page's [Releases](https://github.com/jazzbuzz/astraxo-gta6-save-editor/releases/latest).
- **In this repository but not under the GPL, all rights reserved:** the Astra XO logo, app icon and artwork,
  and every picture (see [Pictures](#pictures)). They are here to show what the editor looks like.

**Rockstar Games.** Grand Theft Auto, GTA VI, and all related names, characters and content are
trademarks and copyright of Rockstar Games and Take-Two Interactive. All rights reserved. This is an
unofficial fan tool. It is not made, approved or endorsed by Rockstar Games, Take-Two Interactive or
Sony Interactive Entertainment.

Editing saves carries risk. Keep your backup.

### Pictures

Used with their owners' permission, in this editor only. Not under the GPL: do not reuse them elsewhere.
Every picture shows its credit label in the editor.

*The screenshots on this page show the editor in demo mode (sample data). Car photos in them: via GTA Wiki and via XenoKing; Car Studio pictures: via six.mics.dev; weapon photos: (c) GTABase.com.*

| Pictures | Where | Credit |
|---|---|---|
| Vehicle photos | `engine/neon/pictures/vehicles/` | via GTA Wiki, via XenoKing (list: `engine/neon/pictures/CREDITS.txt`) |
| Weapon photos | `engine/neon/pictures/weapons/` | (c) GTABase.com (list: `engine/neon/pictures/weapons/CREDITS.txt`) |
| Car Studio: cars, rims, tuning parts | `engine/rims/cars/`, `engine/rims/thumbs/`, `engine/rims/mods/` | via six.mics.dev (GTA VI Explorer by Mic Scripts) |
| Clothes pictures | `engine/rims/clothes/` | via six.mics.dev (GTA VI Explorer by Mic Scripts) |
| Tattoo pictures | `engine/rims/tattoos/` | via Game8.co ([tattoo list](https://game8.co/games/GTA-6/archives/640512); `engine/rims/tattoos/CREDITS.txt`) |
| Outfit photos (Jason) | `engine/rims/outfits/` | Astra XO, the owner's own PS5 screenshots |
| Lucia and Jason paintings | `ui/dyln-lucia.webp`, `ui/dyln-jason.webp` | by dyln (@houseofdyln, houseofdyln.com) |
| Logo and app icon | `ui/astraxo-mark.png`, `assets/astraxo.ico` | Astra XO, all rights reserved |
| PS5 photo | `ui/ps5-real.webp` | PlayStation and PS5 are trademarks of Sony Interactive Entertainment |
