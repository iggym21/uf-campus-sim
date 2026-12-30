#!/bin/sh
# Rebuild data/uf.json and data/bus.json from downloaded sources.
# Usage: sh tools/build.sh <raw_dir> <uf_dir> <gtfs_dir> <lidar_dir>   (see tools/README.md)
set -e
RAW=$1; UF=$2; GTFS=$3
python3 tools/build_data.py "$RAW" "$UF" data
python3 tools/add_furniture.py "$RAW/infrastructure.parquet" data
python3 tools/add_traffic.py "$RAW/infrastructure.parquet" data
python3 tools/add_landmarks.py "$RAW/land_use.parquet" data
python3 tools/add_parks.py "$RAW/land_use.parquet" "$RAW/place.parquet" data
python3 tools/add_campus.py "$UF" "$RAW" data/uf.json
python3 tools/refine_pois.py "$RAW/address.parquet" data
python3 tools/add_buses.py "$GTFS" data
python3 tools/add_lidar.py "$4" data/uf.json
python3 tools/add_ground.py "$4" data/uf.json data/ground.webp
