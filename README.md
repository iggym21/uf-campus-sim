# Gator Campus Sim

Walk the University of Florida campus in 3D before your first day. It runs in the browser on computers and phones, with no install and no login.

> **Unofficial student project.** Not affiliated with, endorsed by or sponsored by the University of Florida. Check anything that matters (bus times, parking rules, opening hours) with the official source.

![Plaza of the Americas and Library West](docs/walk.jpg)

## What it does

- **Walk or drive the real campus.** 3,600 buildings with real footprints, roofs and heights measured from the air for most of them, 27,000 trees where they really stand, real lawns, plazas and planting, plus roads, paths, parking lots and bus stops from the Stadium to Lake Alice, Midtown, Sorority Row and UF Health.
- **Find a place.** Search by name or building code (`LIT`, `MSL`, `CSE`), then follow the blue line.
- **My classes.** Add classes by period, building and room, or import an `.ics` file. The sim shows the walk between back-to-back classes and warns you when 15 minutes is not enough.
- **Buses.** Next scheduled RTS departures at the stops near you, Campus Connector frequencies, route maps, and a one-ride option when it beats walking. Times are scheduled, not live.
- **Parking.** Pick your permit and see which lots allow it, sorted by the walk to where you are going.
- **Food and essentials.** Dining halls, coffee, libraries, gyms, printers, restrooms, bike repair and more, with walking times.
- **Landmarks.** Century Tower, Ben Hill Griffin Stadium, the O'Dome, The Potato, the French Fries, the Heisman statues and the bat houses.

| | |
|---|---|
| ![My classes](docs/classes.jpg) | ![Campus map with bus routes](docs/map.jpg) |

## Controls

| Action | Keys |
|---|---|
| Walk | WASD or arrow keys (joystick on phones) |
| Look | Drag |
| Run, jump | Shift, Space |
| Drive | C |
| First or third person | V |
| Map, Nearby | M, N |
| Classes, Buses, Parking | T, B, P |

## Run it locally

There is no build step. From this folder:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Put it online with GitHub Pages

1. Push this folder to a GitHub repository, on the `main` branch.
2. In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. The *Deploy to GitHub Pages* workflow runs on each push and publishes the site.

## How it works

Plain JavaScript modules and [three.js](https://threejs.org) (in `vendor/`). The map is one JSON file made by the Python scripts in `tools/`. Your classes, permit and settings are stored only in your browser. There are no trackers.

- Add or fix a place: [docs/EDITING_DATA.md](docs/EDITING_DATA.md)
- Refresh the map or bus timetable: [tools/README.md](tools/README.md)
- Contribute: [CONTRIBUTING.md](CONTRIBUTING.md)

## Credits and license

Based on [UniMelb Campus Sim](https://github.com/Git-Ganesh123/UnimelbGuide) by Ganesh and contributors, adapted for UF. The code stays under the same license, [PolyForm Noncommercial 1.0.0](LICENSE): free for any non-commercial use.

> Required Notice: Copyright (c) 2026 Ganesh (https://github.com/Git-Ganesh123/UnimelbGuide)

- Building heights, roofs, tree positions and ground surfaces measured from the State of Florida's 2018 aerial lidar survey, hosted by the [USGS 3D Elevation Program](https://www.usgs.gov/3d-elevation-program) (public domain). Buildings newer than that have estimated heights.
- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL), via [Overture Maps](https://overturemaps.org), which also supplies places under CDLA Permissive 2.0.
- Building codes, parking zones and campus services from UF's public [campus map](https://campusmap.ufl.edu/).
- Permit rules and Campus Connector details from [UF Transportation and Parking Services](https://taps.ufl.edu/).
- Bus schedules from the [Gainesville RTS](https://go-rts.com/rts-data/) data feed.
- three.js is under the MIT license.
