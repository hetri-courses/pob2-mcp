# Waystone · PoE 2 dashboard + optional MCP

I wanted to know if stopping for an Abyss was actually getting me to the next level faster. That includes the time I spend looting, dying and staring at my stash.

Waystone opens on your maps. Your build is one click away. You can use the whole dashboard without an AI client or desktop PoB running.

### What's new in 0.1.0

- PoE 2 **1.0** tree and calculations through [Community PoB 2 v0.27.0](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/tag/v0.27.0).
- Live map history, manual XP, usable Waystone balance, route comparisons and a regular SSF rank 1,000 tracker.
- Try gear, gems, passives and combat settings. Preview changes, accept what you like and export a PoB code. The last 20 saved builds stay in History.

### Run it

Use Git and Node 22.14+ (tested on 24). For build calculations you'll need LuaJIT 2.1 and luautf8 for Lua 5.1. On Windows use a default Ubuntu WSL distro. Inside Ubuntu, if needed, run

```sh
sudo apt update
sudo apt install luajit luarocks libluajit-5.1-dev build-essential
sudo luarocks --lua-version 5.1 install luautf8
```

Back in the repo, run

```sh
npm ci
npm run setup
npm run dashboard
```

Open [127.0.0.1:4317](http://127.0.0.1:4317). Next time just run `npm run dashboard`. Setup downloads a pinned engine into `.engine`. If you're coming from the old MCP, clear any old `POB_FORK_PATH` and `POB_TREE_VERSION` overrides and restart your client. Leave your old fork alone.

### Run a session

1. Check **Settings** for your game's `logs/Client.txt`. Use the English client log. Start **New session** before your first map, especially if you switch characters. The character filter only catches named death and level messages.
2. Note **Current Exp** before opening the map. After entry use **Record XP**. Enter ending XP when you're ready for the next map. Add a route, deaths and usable stones returned. The ending XP carries into the next consecutive map.
3. The log times map load to next map load, including hideout time. For exact opening-to-ready timing or the last run, fill in the time fields. Breaks of an hour or more need manual timing. Area IDs and re-entries are inferred. Check unusual zones and death counts.
4. **Net XP/hour** divides total XP change by total time across measured cycles. Losses count once. Match area level, tier and mods before comparing routes. The dashboard reads a rolling log window and shows up to 150 runs.
5. **Ladder** accepts a copied rank 1,000 row or just the XP. Two dated regular SSF cutoffs show the trend. Include your XP in the latest snapshot and measure a map for a projection. The four-hour estimate assumes continuous play at that pace and stops at the XP cap. Refresh after leveling. Tied XP doesn't guarantee rank.

By default the ladder is manual. If you operate or have access to an authorized publisher, set `WAYSTONE_LADDER_FEED` to its HTTPS JSON URL before starting the server. It checks on startup and every 15 minutes while running. The feed must return `realm` equal to `poe2`, `league` equal to `SSF Conquerors of Wraeclast`, numeric `rank` 1000, numeric `cutoff` XP and `at` in Unix milliseconds. The official ladder page is for manual viewing. [GGG requires a confidential client for ladder access](https://www.pathofexile.com/developer/docs/authorization).

### Bring your build

Under **Build → Import build**, paste a PoB 2 code, pobb.in link or XML with a 1.0 active tree. If your poe.ninja profile offers a PoB code, copy it there. Otherwise import your character into PoB 2 and save or export it. Settings can watch one saved XML and flag changes for review.

**Gear** and **Skills** work with mouse or keyboard. Hover or focus to inspect. Hold Alt for more detail, click or right-click to pin actions, or Ctrl-click to compare equipment or edit a gem. Escape closes the panel. The selected main skill comes first. The Blender icons stand in for missing artwork. Update with `npm run setup` to load current item rolls and skill descriptions. Older saves can use **Load item details**.

**Build companion** offers local tests based on your main skill and conditions. Copy a review request to use in a connected MCP chat. You still decide which previews to keep.

**Tools** exposes the extra calculations, searches and guide generator. Treat suggestions as experiments. Check skill selection, point budget, links and conditions before trusting DPS. Nothing edits your character or source XML.

### Optional MCP

Point your MCP client at `node` with the absolute path to `build/index.js` as its argument. Use `dashboard_snapshot` for the last local summary, `dashboard_load` for a separate working copy and `dashboard_propose` to send one change set back for review. Accept or dismiss it in **Build**.

Data stays in `.local/dashboard` by default. Keep it private. An attached assistant can read shared snapshots. Only use trusted builds. No login or session cookie is required. Both processes should use the same `POB_LOCAL_DIR` if you override it. Set `POB_PORT` to change the dashboard port.

### Test locally

Run `npm test`, `npm run test:engine` and `npm run test:dashboard` after setup. These cover map math, a direct headless PoB comparison, MCP round trips and the review flow. Older phase smoke scripts are historical diagnostics.
