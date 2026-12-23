Rebuilds `data/`. Run in one scratch folder with a Python venv holding pyarrow, shapely, rasterio, numpy and pillow.

1. `python ov.py <theme> <type>` downloads Overture Maps features (base: water, land, land_use, infrastructure; transportation: segment).
2. `python mkbase.py <scratch> <repo>` writes roads, water and places. Needs `gnis.txt`, the USGS names file for Alaska.
3. `python mkcanopy.py <scratch> <repo>` writes canopy.png. Needs the Meta/WRI canopy tiles 020121031, 020121013, 020121120 and 020121102 in `chm/`.
