Rebuilds `data/`. Run in one scratch folder with a Python venv holding pyarrow, shapely, rasterio, mercantile, numpy and pillow.

Areas (W,S,E,N): turnagain -149.50,60.60,-148.90,60.97 · hatcher -149.60,61.65,-148.98,61.91 · thompson -146.05,60.98,-145.40,61.29

1. `python ov.py <theme> <type> <W,S,E,N> <region>` downloads Overture Maps features (base: water, land, land_use, infrastructure; transportation: segment).
2. `python mkbase.py <scratch> <repo> <region> <W,S,E,N>` writes roads, water and places. Needs `gnis.txt`, the USGS names file for Alaska.
3. `python mkcanopy.py <scratch> <repo> <region> <W,S,E,N>` writes canopy.png. Needs Meta/WRI canopy tiles in `chm/`: turnagain 020121031, 020121013, 020121120, 020121102; hatcher 020103233, 020103322; thompson 020130000 to 020130003.
4. `python mkdem.py <repo>` finds elevation tiles that are wrong in the AWS set and writes corrected ones from USGS.
