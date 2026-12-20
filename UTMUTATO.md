# Útmutató – Napsugár Virágbolt weboldal

## Képek cseréje (ennyi a dolgod)

| Mappa        | Mi ez?                                   | Mi történik?                                                       |
|--------------|------------------------------------------|--------------------------------------------------------------------|
| `slideshow/` | Nyitókép, váltakozó képek                | Minden kép, amit ide teszel, bekerül a slideshow-ba                |
| `galeria/`   | Galéria                                  | Minden kép bekerül, kattintásra nagyítható                          |
| `unnepi/`    | Ünnepi nyitvatartás plakát (PNG/JPG)     | **Ha van benne kép:** felső sáv + kiemelt doboz + megjegyzés a nyitvatartásnál. **Ha üres:** semmi sem jelenik meg |
| `rolunk/`    | (nem kötelező) a „Rólunk” rész képe      | Ha nincs, a galéria első álló képét használja                      |

- Bármilyen formátum jó: **JPG, PNG, WebP, HEIC (iPhone)**. Nem kell előre kicsinyíteni.
- A sorrend a **fájlnév szerint** alakul (`1.jpg`, `2.jpg`, … vagy `IMG_3810`, `IMG_3811`, …).
- Ha beszédes a fájlnév (pl. `rozsacsokor.jpg`), az lesz a kép leírása (keresőknek is jó).
- **Nem kell `images.json`-t szerkeszteni** – megszűnt.

Feltöltés után (GitHub webes felületén: *Add file → Upload files*, vagy git push)
1–2 perc alatt frissül az oldal. Az állapotot az **Actions** fülön látod.

## Egyszeri beállítás GitHubon

1. **Settings → Pages → Build and deployment → Source: „GitHub Actions”**
2. Ellenőrizd, hogy a *Custom domain* továbbra is `napsugarviragbolt.eu`.

Ezután minden feltöltés automatikusan: képeket kicsinyít (WebP, több méret),
beírja őket az oldalba, és kiteszi a weboldalt.

## Helyi kipróbálás (nem kötelező)

```bash
pip install -r requirements.txt
python scripts/build.py
python -m http.server -d _site 8000    # majd: http://localhost:8000
```

## Jogi dolgok

- **`LICENSE`** – szerzői jogi nyilatkozat (minden jog fenntartva) + a betűtípus és ikonok licence.
- Ha új külső szolgáltatást teszel az oldalra (pl. Google Analytics, Facebook beágyazás),
  azt az adatvédelmi tájékoztatóba is be kell írni, és sütiknél hozzájárulás kell.

## Szöveg módosítása

Az `index.html`-ben a magyar szöveg látható, a szlovák a `data-sk="…"` részben.
Mindkettőt írd át. Stílus: `assets/style.css`, működés: `assets/app.js`.
