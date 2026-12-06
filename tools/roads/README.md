# Ceste in železnice (`app/assets/roads.bin`)

Ceste in železnice so iz OpenStreetMap, prenesene iz tematike *transportation* zbirke [Overture Maps](https://overturemaps.org) (izdaja 2026-11-18.0), ki je javno na voljo na Amazon S3.

## Koraki

```bash
pip install pyarrow shapely pyproj scipy numpy pillow
python3 scan.py transportation/type=segment   # poišče skupine vrstic Parquet, ki pokrivajo karto (hits_type=segment.json)
python3 fetch.py                              # prenese le te vrstice (seg_raw.pkl, ~2,3 milijona odsekov)
python3 fetch_rail.py                         # oznake mostov in predorov za proge, vrstico za vrstico (rail_flags.pkl)
python3 build_roads.py                        # izreže predore in mostove (bridges2.pkl, glej ../bridges), projicira v EPSG:3035, razreže na ploščice (roads.bin.tiles.pkl)
python3 masks.py ../terrain/build             # pomožni rastri: oddaljenost od Slovenije in pozidanost
python3 final_roads.py                        # združi in poenostavi linije, zapiše out_roads.bin
python3 prev.py -34366 14618 2000 2 lj.png    # pregled: Ljubljana, 4 × 4 km po 2 m
```

`out_roads.bin` skopiraj v `app/assets/roads.bin`.

Trajektne linije: `python3 fetch_ferries.py` iz istih podatkov (odseki vrste *water*) zapiše `app/assets/ladje.json`: linije kot prva točka in nato koraki v metrih, ter sidrišča tovornih ladij pred Trstom, Koprom, Reko in Benetkami.

## Izbor

- Vse avtoceste, hitre, glavne in regionalne ceste ter železnice na celotni karti.
- Lokalne in stanovanjske ceste v Sloveniji in 10 km pas čez mejo; dlje le v naseljih (WorldCover).
- Dovozne poti, parkirišča in servisne ceste le v naseljih; dovozi do hiš (*driveway*), poljske in gozdne poti ter steze niso vključene.
- Predori in pokriti deli so izrezani, opuščene ceste izpuščene. Mostovi, dolgi vsaj 25 m, so izrezani tudi, ker jih igra nariše v 3D (`../bridges`).
- Poenostavitev 2–4 m, koordinate v korakih po 2 m.

## Zapis

Datoteka je `'RDZ1'`, u32 dolžina razpakiranega zapisa, nato zlib. Razpakirano:

| Polje | Tip |
|---|---|
| `'RDS2'` | 4 bajti |
| NX, NZ, velikost ploščice (2048 m) | 3 × u32 |
| x0, z0, korak (2 m) | 3 × f32 |
| odmiki ploščic | (NX·NZ + 1) × u32, glede na začetek podatkov |
| podatki | ploščice ena za drugo |

Ploščica: varint število razredov; za vsak razred bajt razreda, varint število linij; za vsako linijo varint število točk in nato pari zigzag varintov (dx, dz) v korakih, prva točka relativno na konec prejšnje linije (začetek je izhodišče ploščice).

Razredi: 0 avtocesta, 1 hitra cesta, 2 glavna, 3 regionalna, 4 lokalna (tertiary), 5 neopredeljena, 6 stanovanjska, 7 ulica z umirjenim prometom, 8 servisna, 9 parkirišče, 10 peš cona, 11 neznana, 13 železnica, 14 ozkotirna železnica, 15 priključek.

## Licenca

`roads.bin` je izpeljana zbirka podatkov iz OpenStreetMap in je na voljo pod licenco [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/). © sodelavci OpenStreetMap.
