#!/usr/bin/env python3
"""
Napsugár Virágbolt – weboldal build.

Mit csinál?
  1. Végignézi a képmappákat (slideshow/, galeria/, unnepi/, rolunk/).
  2. Minden képből több, kisebb WebP változatot készít (telefonra kicsit,
     nagy kijelzőre nagyobbat), így az oldal nem tölt le 5 MB-os fotókat.
  3. A képek listáját beleírja az index.html-be – nem kell images.json-t
     kézzel szerkeszteni.
  4. Mindent a _site/ mappába tesz; ezt publikálja a GitHub Actions.

Helyi futtatás:
  pip install -r requirements.txt
  python scripts/build.py
  python -m http.server -d _site 8000     # majd: http://localhost:8000
"""
from __future__ import annotations

import base64
import hashlib
import io
import json
import re
import shutil
import sys
import unicodedata
from pathlib import Path

from PIL import Image, ImageOps

try:  # iPhone HEIC fotók támogatása (opcionális csomag)
    from pillow_heif import register_heif_opener

    register_heif_opener()
except ImportError:  # pragma: no cover
    pass

Image.MAX_IMAGE_PIXELS = 400_000_000  # nagy panorámaképek is beférjenek

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "_site"
CACHE = ROOT / ".cache" / "img"
IMG_URL = "img"  # a kész képek helye a weboldalon

IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".tif", ".tiff",
             ".bmp", ".heic", ".heif", ".avif"}

# Ami változatlanul kimegy a weboldalra.
STATIC = ["assets", "logo.ico", "CNAME", "robots.txt", "LICENSE"]

# Ha a beállításokat módosítod, emeld meg: minden kép újragenerálódik.
VERSION = 1

# Képváltozatok. widths = szélességek (px), box = leghosszabb oldal (px), q = minőség.
VARIANTS: dict[str, dict] = {
    # Nyitókép: max. 16:9-re vágva, hogy a széles panoráma se legyen csík.
    "slide": {"crop": "hero", "widths": [640, 1024, 1600, 2048], "q": 72},
    # Galéria bélyegkép: négyzet, széles panoráma esetén 2:1.
    "thumb": {"crop": "gallery", "widths": [400, 800, 1200], "q": 72},
    # Nagyításhoz (lightbox), vágás nélkül.
    "full": {"box": [1600, 2560], "q": 82},
    # Ünnepi nyitvatartás plakát: éles szöveghez jobb minőség.
    "poster": {"box": [900, 1600, 2400], "q": 88},
    # „Rólunk” kép: 4:5 álló.
    "card": {"crop": "portrait", "widths": [600, 1000, 1400], "q": 78},
}


def log(msg: str) -> None:
    print(msg, flush=True)


def natural_key(name: str):
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", name)]


def slugify(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    text = re.sub(r"[^A-Za-z0-9]+", "-", text).strip("-").lower()
    return text[:40] or "kep"


def list_images(folder: str) -> list[Path]:
    d = ROOT / folder
    if not d.is_dir():
        return []
    files = [p for p in d.iterdir()
             if p.is_file() and p.suffix.lower() in IMAGE_EXT and not p.name.startswith(".")]
    return sorted(files, key=lambda p: natural_key(p.name))


def open_image(path: Path) -> Image.Image:
    im = Image.open(path)
    im = ImageOps.exif_transpose(im)  # telefonos fotók elforgatása
    has_alpha = im.mode in ("RGBA", "LA", "PA") or (im.mode == "P" and im.has_transparency_data)
    return im.convert("RGBA" if has_alpha else "RGB")


def crop_to(im: Image.Image, ratio: float) -> Image.Image:
    w, h = im.size
    r = w / h
    if abs(r - ratio) < 0.01:
        return im
    if r > ratio:
        nw = round(h * ratio)
        x = (w - nw) // 2
        return im.crop((x, 0, x + nw, h))
    nh = round(w / ratio)
    y = (h - nh) // 2
    return im.crop((0, y, w, y + nh))


def apply_crop(im: Image.Image, mode: str | None) -> Image.Image:
    r = im.width / im.height
    if mode == "hero":
        return crop_to(im, 16 / 9) if r > 16 / 9 else im
    if mode == "gallery":
        return crop_to(im, 2.0 if r >= 1.9 else 1.0)
    if mode == "portrait":
        return crop_to(im, 4 / 5)
    return im


def target_sizes(size: tuple[int, int], spec: dict) -> list[tuple[int, int]]:
    w, h = size
    out: list[tuple[int, int]] = []
    if "widths" in spec:
        for tw in spec["widths"]:
            nw = min(tw, w)
            out.append((nw, max(1, round(h * nw / w))))
            if nw == w:
                break
    else:
        for b in spec["box"]:
            s = min(1.0, b / max(w, h))
            out.append((max(1, round(w * s)), max(1, round(h * s))))
            if s == 1.0:
                break
    seen, uniq = set(), []
    for t in out:
        if t[0] not in seen:
            seen.add(t[0])
            uniq.append(t)
    return uniq


def lqip(im: Image.Image) -> str:
    """Pici, elmosott előnézet, ami azonnal látszik, amíg a kép töltődik."""
    small = im.copy()
    small.thumbnail((24, 24))
    buf = io.BytesIO()
    small.save(buf, "WEBP", quality=30)
    return "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode()


class Processor:
    def __init__(self) -> None:
        CACHE.mkdir(parents=True, exist_ok=True)
        self.used: set[str] = set()
        self._img_cache: dict[Path, Image.Image] = {}

    def _source(self, path: Path) -> Image.Image:
        if path not in self._img_cache:
            self._img_cache.clear()  # egyszerre csak egy nagy kép a memóriában
            self._img_cache[path] = open_image(path)
        return self._img_cache[path]

    def variant(self, path: Path, vname: str) -> dict:
        spec = VARIANTS[vname]
        src_hash = hashlib.sha1(path.read_bytes()).hexdigest()[:10]
        var_hash = hashlib.sha1(
            (json.dumps(spec, sort_keys=True) + str(VERSION)).encode()).hexdigest()[:5]
        key = f"{slugify(path.stem)}-{src_hash}-{vname}{var_hash}"
        meta_path = CACHE / f"{key}.json"

        meta = None
        if meta_path.exists():
            meta = json.loads(meta_path.read_text())
            if not all((CACHE / f).exists() for f, _, _ in meta["files"]):
                meta = None

        if meta is None:
            base = apply_crop(self._source(path), spec.get("crop"))
            files = []
            for nw, nh in target_sizes(base.size, spec):
                out = base if (nw, nh) == base.size else base.resize(
                    (nw, nh), Image.LANCZOS, reducing_gap=3.0)
                name = f"{key}-{nw}.webp"
                out.save(CACHE / name, "WEBP", quality=spec["q"], method=5)
                files.append([name, nw, nh])
            meta = {"files": files, "lqip": lqip(base)}
            meta_path.write_text(json.dumps(meta))
            log(f"   + {path.parent.name}/{path.name} → {vname} "
                f"({', '.join(str(f[1]) for f in files)} px)")

        for f, _, _ in meta["files"]:
            self.used.add(f)
        files = meta["files"]
        largest = files[-1]
        return {
            "srcset": ", ".join(f"{IMG_URL}/{f} {w}w" for f, w, _ in files),
            # Tartalék (src): egy közepes méret
            "src": f"{IMG_URL}/{files[min(1, len(files) - 1)][0]}",
            "w": largest[1],
            "h": largest[2],
            "lqip": meta["lqip"],
        }

    def item(self, path: Path, variants: list[str]) -> dict | None:
        try:
            item: dict = {"name": path.stem}
            for v in variants:
                item[v] = self.variant(path, v)
            return item
        except Exception as exc:  # egy hibás kép ne állítsa le az egészet
            log(f"   ! HIBA, kihagyva: {path.relative_to(ROOT)} ({exc})")
            return None

    def group(self, folder: str, variants: list[str]) -> list[dict]:
        paths = list_images(folder)
        log(f"{folder}/: {len(paths)} kép")
        return [it for it in (self.item(p, variants) for p in paths) if it]


def pick_about_image() -> Path | None:
    """rolunk/ első képe; ha nincs, a galéria első álló képe; végül a galéria első képe."""
    own = list_images("rolunk")
    if own:
        return own[0]
    gallery = list_images("galeria")
    for p in gallery:
        try:
            with Image.open(p) as im:
                w, h = im.size
                if im.getexif().get(0x0112) in (5, 6, 7, 8):
                    w, h = h, w
            if h > w:
                return p
        except Exception:
            continue
    return gallery[0] if gallery else None


def main() -> int:
    proc = Processor()

    media = {
        "slideshow": proc.group("slideshow", ["slide"]),
        "gallery": proc.group("galeria", ["thumb", "full"]),
        "holiday": proc.group("unnepi", ["poster"]),
        "about": None,
    }
    about = pick_about_image()
    if about:
        media["about"] = proc.item(about, ["card", "full"])

    # --- _site összeállítása ---
    if OUT.exists():
        shutil.rmtree(OUT)
    (OUT / IMG_URL).mkdir(parents=True)
    for name in sorted(proc.used):
        shutil.copy2(CACHE / name, OUT / IMG_URL / name)
    for name in STATIC:
        src = ROOT / name
        if src.is_dir():
            shutil.copytree(src, OUT / name)
        elif src.exists():
            shutil.copy2(src, OUT / name)

    html = (ROOT / "index.html").read_text(encoding="utf-8")

    # Verziózás: ha a CSS/JS változik, új URL-t kap, így a Cloudflare és a
    # telefonok gyorsítótára sem adhatja ki a régi változatot.
    for asset in ("assets/style.css", "assets/app.js"):
        digest = hashlib.sha1((ROOT / asset).read_bytes()).hexdigest()[:8]
        if f'"{asset}"' not in html:
            log(f"HIBA: nem találom a(z) {asset} hivatkozást az index.html-ben")
            return 1
        html = html.replace(f'"{asset}"', f'"{asset}?v={digest}"')

    # Képlista beírása az oldalba (nincs külön letöltés).
    data = json.dumps(media, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    html, n = re.subn(r'(<script id="media" type="application/json">).*?(</script>)',
                      lambda m: m.group(1) + data + m.group(2), html, flags=re.S)
    if n != 1:
        log('HIBA: nem találom a <script id="media"> elemet az index.html-ben')
        return 1

    head = []
    if media["slideshow"]:
        first = media["slideshow"][0]["slide"]
        # Az első nyitókép azonnal induljon (gyorsabb első megjelenés).
        head.append(f'<link rel="preload" as="image" fetchpriority="high" '
                    f'imagesrcset="{first["srcset"]}" '
                    f'imagesizes="(orientation: portrait) 220vw, 100vw">')
    domain = (ROOT / "CNAME").read_text().strip() if (ROOT / "CNAME").exists() else ""
    og_src = media["slideshow"][0]["slide"] if media["slideshow"] else (
        media["gallery"][0]["full"] if media["gallery"] else None)
    if domain and og_src:
        og = og_src["srcset"].split(", ")[-1].split(" ")[0]
        head.append(f'<meta property="og:image" content="https://{domain}/{og}">')
    html = html.replace("<!--BUILD:HEAD-->", "\n    ".join(head))

    (OUT / "index.html").write_text(html, encoding="utf-8")
    if domain:
        (OUT / "sitemap.xml").write_text(
            '<?xml version="1.0" encoding="UTF-8"?>\n'
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
            f"<url><loc>https://{domain}/</loc></url></urlset>\n")


    # Régi gyorsítótár-fájlok takarítása
    for f in CACHE.glob("*.webp"):
        if f.name not in proc.used:
            f.unlink()
            meta = CACHE / (f.name.rsplit("-", 1)[0] + ".json")
            meta.unlink(missing_ok=True)

    total = sum(f.stat().st_size for f in (OUT / IMG_URL).iterdir())
    log(f"\nKész: _site/  ({len(proc.used)} képfájl, {total / 1e6:.1f} MB)")
    if not media["holiday"]:
        log("Ünnepi nyitvatartás: nincs kép az unnepi/ mappában → nem jelenik meg.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
