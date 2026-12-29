# Contributing

Thanks for helping. The most useful changes are small ones: a missing cafe, a wrong name, a better note.

1. **Add or fix a place** in `data/community.json`. See [docs/EDITING_DATA.md](docs/EDITING_DATA.md). No coding needed.
2. **Change the code** in `js/`. Plain ES modules, no framework and no build step. `main.js` runs the app, `world.js` builds the 3D campus, `landmarks.js` holds the hand-made models, and the panels are in `schedule.js`, `bus-panel.js` and `parking-panel.js`.

## Check your change

```bash
node tools/validate.mjs        # code, map data and safety
node tools/content_check.mjs   # wording
python3 -m http.server 8000    # then open http://localhost:8000 and try it
```

Both checks also run on each pull request. A failed check says which line to change.

## Ground rules

- Only add places that exist and help students. No ads.
- Use OpenStreetMap, official public pages or what you saw yourself. Do not copy from Google Maps.
- No UF logos, seals or other trademarks, and nothing that makes the site look official.
- No personal information about anyone.
- No scripts, trackers or analytics from other websites.
- Text that comes from data goes into the page with `textContent`.
- Keep the credit to the original project and its Required Notice.

By opening a pull request you agree that your contribution is released under this project's [license](LICENSE). Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).
