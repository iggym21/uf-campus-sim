# Editing places, buildings and start points

There are two layers of data:

1. **Generated map data**: `data/uf.json` and `data/bus.json`. These are built from OpenStreetMap (via Overture Maps), UF's public campus map and the RTS schedule feed by the scripts in `tools/`. Don't hand-edit them, because your change would be lost the next time they're regenerated.
2. **Community additions**: [`data/community.json`](../data/community.json). This file is hand-written and merged in when the sim loads. **This is where most contributions go.**

## Getting coordinates

Every entry uses latitude and longitude:

- **openstreetmap.org:** right-click the spot, choose *Show address*, and copy the numbers at the top (e.g. `29.64880, -82.34325`).
- Most phone map apps show coordinates when you drop a pin.

Latitude is around `29.65`. Longitude is the negative one, around `-82.34`. The checker warns you if you swap them.

## Add a place (shop, cafe, study spot…)

```json
{
  "name": "Example Coffee",
  "category": "cafe",
  "lat": 29.65210,
  "lon": -82.34010,
  "note": "Coffee on University Avenue"
}
```

`category` must be one of:

| category | shows as |
|---|---|
| `dining` | Dining hall |
| `convenience` | Convenience store |
| `supermarket` | Supermarket / groceries |
| `food` | Restaurant |
| `fastfood` | Fast food |
| `cafe` | Cafe / coffee |
| `pharmacy` | Pharmacy |
| `health` | Medical |
| `atm` | Bank / ATM |
| `post` | Post office |
| `library` | Library / study space |
| `print` | Printing |
| `bike` | Bike repair stand |
| `service` | Student service or office |
| `books` | Bookstore |
| `gym` | Gym / pool |
| `bar` | Bar |
| `police` | Police |
| `toilets` | Restroom |
| `park` | Park, garden or playground |

`note` is optional. It shows under the name in the Nearby panel.

## Add a start point

```json
{
  "name": "Plaza of the Americas",
  "type": "building",
  "lat": 29.65070,
  "lon": -82.34290,
  "facing": 0,
  "note": "The big lawn between the libraries"
}
```

- `type` is `building` or `residence`. It decides which tab the start point appears under.
- Pick a spot **on a sidewalk or lawn, not inside a building**, or the player will start stuck in a wall.
- `facing` is the compass direction the player looks when they arrive: 0 = north, 90 = east, 180 = south, 270 = west.

## Add a note to a building

When you walk up to a building, the card at the top left shows its name and details. Add a line to it:

```json
{ "match": "Library West", "note": "Upper floors are quieter." }
```

`match` is the start of the building's name as the sim shows it. Walk up to it in the sim to check the exact name. The checker tells you if nothing matches.

## Check your change

```bash
node tools/validate.mjs
python3 -m http.server 8000   # then open http://localhost:8000 and look
```

## Changing the generated data (advanced)

If a building footprint, height or name is wrong for everyone, the best fix is upstream: edit it on [openstreetmap.org](https://www.openstreetmap.org) (free account), and it flows into the next Overture release. Then regenerate with the steps in [tools/README.md](../tools/README.md).

Campus bounds, the residence list and default start points are at the top of `tools/build_data.py`.
