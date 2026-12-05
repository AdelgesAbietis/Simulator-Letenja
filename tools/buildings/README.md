# Visoke stavbe, dimniki, stolpi in cerkve

Iz [Overture Maps](https://overturemaps.org) (izdaja 2026-11-18.0), ki vsebuje podatke OpenStreetMap, naredi `app/assets/zgradbe.bin`.

## Koraki

```bash
cd tools/buildings
python3 ../roads/scan.py "buildings/type=building"      # -> hits_type=building.json
python3 ../roads/scan.py "base/type=infrastructure"     # -> hits_type=infrastructure.json
python3 fetch_bld.py     # stavbe, visoke vsaj 18 m ali vsaj 7 nadstropij, in vse cerkve -> bld_raw.parquet
python3 fetch_inf.py     # zvoniki in oddajni stolpi -> inf_raw.parquet
python3 build_tall.py    # -> out_zgradbe.bin (kopiraj v app/assets/zgradbe.bin)
```

Potrebuješ `pyarrow`, `pandas`, `shapely` in `pyproj`. Datoteke se berejo po delih prek HTTP, zato prenos ni celoten.

## Kaj se izloči

- Višina, ki ne ustreza številu nadstropij, se izračuna iz nadstropij (3,1 m na nadstropje).
- Jezovi in hidroelektrarne (višina je tam pogosto nadmorska višina) ter hiše, višje od 30 m, se izpustijo.
- Okrogli tlorisi: vitki so dimniki (ali stolpi, če ime to pove), široki in visoki so hladilni stolpi.

## Zapis

`'ZGZ1'`, u32 dolžina, nato zlib:

- `'ZGR1'`, u32 NX, u32 NZ, u32 velikost ploščice (4096 m), f32 x0, f32 z0, u32 odmiki[NX·NZ+1]
- ploščica: u16 število zapisov, nato zapisi. Koordinate so u16 v 1/8 m od vogala ploščice.
  - 0 stavba: u8 vrsta, u8 n, u16 višina (dm), u8 barva, n × (x, z)
  - 1 cerkev: u8 vrsta, x, z, u8 smer (π/255), u8 dolžina, u8 širina, u8 višina zvonika (m), i8 odmik zvonika (m), u8 širina zvonika (m/4)
  - 2 zvonik: u8 vrsta, x, z, u8 smer, u8 širina (m/4), u8 višina (m)
  - 3 dimnik, 5 stolp: u8 vrsta, x, z, u8 polmer (m/4), u16 višina (dm)
  - 4 hladilni stolp: u8 vrsta, x, z, u8 polmer (m/2), u16 višina (dm)
  - 6 oddajni drog: u8 vrsta, x, z, u16 višina (dm)

Podatki: © sodelavci OpenStreetMap, licenca ODbL 1.0; `app/assets/zgradbe.bin` je na voljo pod isto licenco.
