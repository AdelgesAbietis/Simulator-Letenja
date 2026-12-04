# Cessna SLO

Letalski simulator nad pravim reliefom Slovenije, kot Android aplikacija.

- Štiri letala: Cessna 172, Pipistrel Virus SW 121, Pipistrel Velis Electro in Pilatus PC-9M Hudournik
- Pravi relief Slovenije, 16 letališč, mesta, vrhovi, reke in jezera
- **Promet v živo**: prava letala, ki so ta trenutek nad Slovenijo (ADS-B)
- **Upravljanje z nagibanjem telefona**: telefon držiš kot volan
- Igra deluje brez interneta; internet je potreben samo za promet v živo

## Namestitev

Prenesi `CessnaSLO.apk` z [Releases](../../releases), ga odpri na telefonu in dovoli nameščanje iz tega vira. Potreben je Android 6.0 ali novejši.

## Upravljanje

| | Palica na zaslonu | Nagibanje telefona |
|---|---|---|
| Zavoj | levo / desno | zasuči kot volan |
| Vzpon | povleci proti sebi | zgornji rob proti sebi |
| Spust | potisni stran | zgornji rob stran od sebe |

Plin je drsnik desno, smerno krmilo spodaj. Gumb **Sredina** ponastavi lego telefona za raven let.

## Gradnja

Gradnja ne potrebuje Gradla ali Android Studia, le orodja iz paketov Ubuntu/Debian:

```bash
sudo apt-get install android-sdk-platform-23 aapt apksigner zipalign dalvik-exchange openjdk-17-jdk-headless
./build.sh
```

Prva gradnja ustvari ključ za podpis `release.jks`. Shrani ga, ker telefon posodobitev sprejme le, če je podpisana z istim ključem. Geslo nastaviš z `KEYSTORE_PASS`.

## Zgradba

- `app/assets/index.html`: celoten simulator (three.js, WebGL)
- `app/assets/teren.json`: relief in podatki o Sloveniji
- `app/src/si/cessna/sim/MainActivity.java`: WebView, ki igro streže iz paketa, in posrednik za promet v živo

## Viri in licence

- Koda: MIT (glej `LICENSE`)
- [three.js](https://threejs.org) 0.170: MIT
- Pisavi Barlow in Barlow Semi Condensed: SIL Open Font License 1.1
- Relief: DEM Slovenije 200 m (geocompx/tmapdata)
- Letališča: [OurAirports](https://ourairports.com) (javna domena)
- Obala in reke: [Natural Earth](https://www.naturalearthdata.com) (javna domena)
- Promet v živo: [airplanes.live](https://airplanes.live), [adsb.lol](https://adsb.lol) (ODbL), [adsb.fi](https://adsb.fi); samo za nekomercialno rabo

Simulator je igra in ni namenjen pravemu letalskemu usposabljanju ali navigaciji.
