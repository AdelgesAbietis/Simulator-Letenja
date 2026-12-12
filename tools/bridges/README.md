# Mostovi in viadukti (`app/assets/mostovi.bin`)

Mostovi so iz OpenStreetMap (zbirka Overture Maps, kot ceste). Deli cest in prog z oznako *is_bridge*, dolgi vsaj 25 m, so izrezani iz cest, narisanih na tla, in shranjeni posebej (`../roads/build_roads.py` zapiše `bridges2.pkl`). Igra jih nariše v 3D: krov z ograjo, stebre, kamnite loke, luči.

## Koraki

```bash
cd ../roads && python3 fetch_rail.py && python3 build_roads.py   # bridges2.pkl (rail_flags.pkl za mostove na progah)
python3 masks.py ../terrain/build                                # dsi.npy in um.npy (kot za final_roads.py)
cd ../bridges && python3 build_mostovi.py                        # mostovi.bin
```

`mostovi.bin` skopiraj v `app/assets/mostovi.bin`.

Kosi, ki se dotikajo, se združijo v en most od brega do brega. Krški most (dva betonska loka) in Solkanski most (kamniti lok 85 m) sta označena posebej in imata svojo obliko. Višino krova in stebre igra izračuna sama iz reliefa: krov gre ravno od brega do brega, nad dolino vsaj 3–6 m nad tlemi.

Most ceste, ki je `final_roads.py` ne nariše (servisne ceste in parkirišča zunaj naselij ter manjše ceste zunaj naselij več kot 10 km od Slovenije), bi stal sam, brez ceste na bregovih, zato se izpusti, kadar to pravilo velja povsod do 200 m od obeh koncev in sredine mostu.

## Zapis

Datoteka je `'MSZ1'`, u32 dolžina razpakiranega zapisa, nato zlib. Razpakirano:

| Polje | Tip |
|---|---|
| `'MST1'` | 4 bajti |
| NX, NZ, velikost ploščice (4096 m) | 3 × u32 |
| x0, z0 | 2 × f32 |
| odmiki ploščic | (NX·NZ + 1) × u32, glede na začetek podatkov |
| podatki | ploščice ena za drugo |

Ploščica: u16 število mostov; za vsak most bajt razreda ceste (kot v `roads.bin`), bajt oznake (0 navaden, 1 Krški most, 4 Solkanski most), u16 število točk in nato točke kot pari i16 v pol metrih glede na izhodišče ploščice. Most je v ploščici, v kateri je njegova sredina.
