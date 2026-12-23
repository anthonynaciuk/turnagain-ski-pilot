Rebuilds `data/`. Run in one scratch folder with a Python venv holding pyarrow, shapely, rasterio, mercantile, numpy and pillow. The area is set in `area.py`; keep `CELLS` in `js/regions.js` the same.

1. `python ov.py <theme> <type> <W,S,E,N> <scratch>` downloads Overture Maps features (base: water, land, land_use, infrastructure; transportation: segment). Use `BOX` from `area.py`.
2. `python mkbase.py <scratch> <repo>` writes `data/ground`. Needs `gnis.txt`, the USGS names file for Alaska, in the scratch folder.
3. `python mkcanopy.py <scratch> <repo>` writes `data/trees`. Needs the 42 Meta/WRI canopy tiles that cover the area (10 GB) in `<scratch>/chm`.
4. `python mkdem.py <scratch> <repo>` compares every AWS elevation tile with USGS and writes corrected ones to `data/dem`.
