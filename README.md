# Cessna SLO

Letalski simulator nad pravim reliefom Slovenije, kot Android aplikacija.

- Pet letal: Cessna 172, Pipistrel Virus SW 121, Pipistrel Velis Electro, Pilatus PC-9M Hudournik in potniški Airbus A320neo
- Pravi relief Slovenije, 16 letališč, mesta, vrhovi, reke in jezera
- **Promet v živo**: prava letala, ki so ta trenutek nad Slovenijo (ADS-B), z modeli po tipu letala, barvami letalskih družb in kondenznimi sledmi na višini
- **Sledenje**: gumb *Sledi* izbere letalo iz prometa, *Za njim* te postavi v zrak za njim; letalo lahko izbereš tudi na karti
- **Avtopilot**: sam leti za izbranim letalom (smer, višina in hitrost), brez izbranega letala drži višino, smer in hitrost; premik palice ali plina ga izklopi
- **Igralni plošček** prek Bluetootha (Xbox, PlayStation in podobni)
- Mehanika letenja: standardna atmosfera, indicirana hitrost in Mach, učinek tal, turbulenca (lahko jo izklopiš), počasno navijanje reaktivnih motorjev, zaščite letalnih omejitev pri Airbusu, padec krila pri izgubi vzgona pri malih letalih
- **Upravljanje z nagibanjem telefona** (privzeto izklopljeno): telefon držiš kot volan; vklopiš ga v nastavitvah ali med letom v meniju *Pavza*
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

Airbus vzleti z zakrilci 10° pri približno 270 km/h. Po vzletu dvigni kolesa, na potovalni višini (10 000 m) leti s približno 830 km/h. Za sledenje vklopi *Promet v živo* v nastavitvah, pritisni **Sledi** (vsak naslednji pritisk izbere naslednje letalo) in nato **Za njim**.

### Igralni plošček

| Tipka | Ukaz |
|---|---|
| Levi ročaj | palica (nagib in višina) |
| Desni ročaj | pogled naokoli, pritisk nanj ga poravna |
| RT / LT | plin gor / dol |
| LB / RB | smerno krmilo |
| A | zavore (v menijih potrdi) |
| B | kolesa |
| X / Y | zakrilca dol / gor |
| View | menjava pogleda |
| Menu | pavza |
| Smerni križ | gor avtopilot, desno *Sledi*, levo nehaj slediti, dol *Za njim* |

Android ploščka ne posreduje WebViewu, zato ga `MainActivity` bere sama in stanje ponudi strani prek `AndroidPad`.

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
