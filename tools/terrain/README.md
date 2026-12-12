# Priprava terena

Skripte, s katerimi je narejen `app/assets/teren.bin` in `teren.json` (različica 1.7). Potrebujejo Python 3 z `numpy`, `scipy`, `rasterio`, `pyproj`, `shapely` in `Pillow`.

Mreža: ETRS89-LAEA (EPSG:3035), celice 100 m, 4040 × 3260 celic (`grid.py`). Koordinate v igri so `x = E − E0`, `z = −(N − N0)`.

1. Prenesi v `../dl/`:
   - `cop90/`: ploščice Copernicus DEM GLO-90 N44–N47, E012–E017 (`copernicus-dem-90m.s3.amazonaws.com`)
   - `ne/`: Natural Earth `ne_10m_admin_0_countries`, `ne_10m_admin_0_boundary_lines_land`
   - `oa/`: OurAirports `airports.csv`, `runways.csv`
2. `old_teren.json` je `teren.json` iz različice 1.6 (`git show 527fae7:app/assets/teren.json`); iz njega so slovenska letališča, kraji, vrhovi in meja Slovenije, z njegovim reliefom pa `align.py` in `align3.py` preverita poravnavo.
3. Zaženi po vrsti:
   - `align.py` (mozaik DEM) in `align3.py` (preverjanje poravnave s starim reliefom)
   - `wc.py`: ESA WorldCover 2021, pregledni nivo 20 m, neposredno iz COG
   - `zgs_fetch.py`: lidarski model krošenj DMK 2023–2025 in delež iglavcev iz gozdnih sestojev (WMS Zavoda za gozdove Slovenije, sestoji razvrščeni s filtri CQL v pet razredov)
   - `s1_base.py`, `s2_water.py`, `s3_forest.py`, `s4_assemble.py out`
   - `preview.py out 2 prev.png` nariše pregledno karto

`teren.bin`: `CSL2`, število odsekov, nato za vsak odsek dolžina in stisnjeni (deflate) podatki: višine (int16 v metrih, ravninska napoved levo + zgoraj − levo zgoraj, najprej nižji, nato višji bajti), štiri ravnine rabe tal po 4 bite (drevesa | iglavci, višina krošenj | pozidano, njive | skale, voda | sneg, letališče, vrsta vode) in mreža držav 1 km.
