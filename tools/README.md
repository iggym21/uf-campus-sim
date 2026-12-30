# Rebuilding the map data

You only need this to refresh the map or the bus timetable. For adding a place, see [docs/EDITING_DATA.md](../docs/EDITING_DATA.md).

`data/uf.json` and `data/bus.json` are generated. You need Python 3.10+ with `pyarrow` and `shapely`.

**1. Overture Maps** (buildings, roads, trees and shops, derived mostly from OpenStreetMap). The release date is near the top of `fetch_overture.py`; old releases are removed after a while, so change it to a current one.

```bash
mkdir -p raw uf gtfs lidar
for t in building:buildings segment:transportation land_use:base water:base land:base infrastructure:base place:places address:addresses; do
  python3 tools/fetch_overture.py "${t#*:}" "${t%:*}" "raw/${t%:*}.parquet"
done
```

**2. UF campus map layers.** Save these files from `https://campusmap.ufl.edu/assets/` into `uf/`: ada_entrances, aeds, atm_locations, bike_racks, blue_phones, campus_dining, fix_it_stations, health_wellness, housing_apartment, housing_greek, housing_suite, housing_traditional, libraries, printers, rec_fitness, restrooms_family, restrooms_unisex and the ss_ files, each as `.json`. Save `parking_polys.json` as `uf/parking.json`, and `https://campusmap.ufl.edu/library/cmapjson/geo_buildings.json` as `uf/buildings.json`.

**3. RTS schedule.** Download the GTFS zip from [go-rts.com/rts-data](https://go-rts.com/rts-data/) and unzip it into `gtfs/`.

**4. Heights, roofs and trees.** `add_lidar.py` downloads the 2018 aerial survey itself (about 660 MB, first run only) into `lidar/`. It also needs `numpy`, `scipy`, `rasterio`, `laspy` and `lazrs`. Buildings finished after 2018 are not in the survey; set their heights in `NEWER` near the top of the script.

`add_ground.py` then uses the same survey to tell grass from paving (`data/ground.webp`) and to place low planting. The best-known buildings are shaped by hand in `js/keybuildings.js`.

**5. Build and check.**

```bash
sh tools/build.sh raw uf gtfs lidar
node tools/validate.mjs
```

RTS publishes a new timetable each term. When the one in `data/bus.json` runs out, the Buses panel says so. The Campus Connector is not in the RTS feed: its lines, stops and frequencies are written in `add_buses.py` from the [TAPS page](https://taps.ufl.edu/alternative-transportation/campus-connector/). Student permits are in `js/parking.js`.
