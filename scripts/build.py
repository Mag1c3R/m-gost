"""Сборка M-GOST: zip для загрузки в Chrome Web Store.

Иконки перерисовываются, только если их нет или передан флаг --icons:
  python3 scripts/build.py           # только zip
  python3 scripts/build.py --icons   # иконки + zip
"""
import json
import pathlib
import sys
import zipfile

from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
ACCENT = (47, 91, 234, 255)
# Нужен жирный шрифт с кириллицей (в иконке надпись «ГОСТ»).
FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",       # Linux
    "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf",
    "/Library/Fonts/DejaVuSans-Bold.ttf",                         # macOS, если ставили DejaVu
    "/System/Library/Fonts/Supplemental/Arial Bold.ttf",          # macOS
    "C:/Windows/Fonts/arialbd.ttf",                               # Windows
]


def font_path():
    for p in FONT_CANDIDATES:
        if pathlib.Path(p).exists():
            return p
    # Без шрифта Pillow рисует крошечным встроенным — иконки выходят пустыми. Лучше упасть.
    sys.exit("Не найден шрифт для иконок. Поставьте DejaVu Sans или запустите сборку без --icons.")


def font(size):
    return ImageFont.truetype(font_path(), size)


def make_icon(size):
    scale = 4  # рисуем крупно и уменьшаем — так края ровнее
    s = size * scale
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=int(s * 0.22), fill=ACCENT)
    if size >= 48:
        f_big, f_small = font(int(s * 0.5)), font(int(s * 0.17))
        d.text((s / 2, s * 0.42), "M", font=f_big, fill="white", anchor="mm")
        d.text((s / 2, s * 0.78), "ГОСТ", font=f_small, fill="white", anchor="mm")
    else:
        d.text((s / 2, s * 0.52), "M", font=font(int(s * 0.68)), fill="white", anchor="mm")
    return img.resize((size, size), Image.LANCZOS)


def main():
    icons = ROOT / "icons"
    sizes = (16, 32, 48, 128)
    missing = [s for s in sizes if not (icons / f"icon{s}.png").exists()]
    if "--icons" in sys.argv or missing:
        icons.mkdir(exist_ok=True)
        for size in sizes:
            make_icon(size).save(icons / f"icon{size}.png")
        print("иконки перерисованы")

    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    assert len(manifest["description"]) <= 132, f"description слишком длинный: {len(manifest['description'])}"
    assert len(manifest["name"]) <= 75

    dist = ROOT / "dist"
    dist.mkdir(exist_ok=True)
    out = dist / f"m-gost-{manifest['version']}.zip"
    include = ["manifest.json", "icons", "popup", "list", "src"]
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for item in include:
            p = ROOT / item
            files = [p] if p.is_file() else sorted(
                x for x in p.rglob("*")
                if x.is_file() and not any(part.startswith(".") for part in x.relative_to(ROOT).parts)
            )
            for f in files:
                z.write(f, f.relative_to(ROOT).as_posix())
    print(out, out.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
