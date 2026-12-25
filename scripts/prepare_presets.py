"""Optimize legacy Kiu PNG stickers (read-only) into crisp alpha-preserved WebP presets
and generate the FloatPad application icon (`resources/icon.png` and `resources/icon.ico`).
"""

from pathlib import Path
from PIL import Image, ImageDraw

LEGACY_STICKERS_DIR = Path(r"E:\程序\浮窗\web\assets\stickers")
REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_KIU_DIR = REPO_ROOT / "resources" / "presets" / "kiu"
RESOURCES_DIR = REPO_ROOT / "resources"

STICKER_SPECS = [
    ("kiu_badge.png", "kiu_badge.webp", 160, 160, 86),
    ("kiu_peek.png", "kiu_peek.webp", 480, 220, 86),
    ("kiu_empty_img.png", "kiu_empty_img.webp", 480, 260, 84),
]


def resize_with_alpha(img: Image.Image, max_w: int, max_h: int) -> Image.Image:
    rgba = img.convert("RGBA")
    bbox = rgba.getbbox()
    if bbox:
        rgba = rgba.crop(bbox)
    rgba.thumbnail((max_w, max_h), Image.Resampling.LANCZOS)
    return rgba


def save_webp(img: Image.Image, dst: Path, quality: int) -> int:
    dst.parent.mkdir(parents=True, exist_ok=True)
    img.save(dst, format="WEBP", quality=quality, method=6, exact=False)
    return dst.stat().st_size


def build_app_icon() -> None:
    size = 1024
    base = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(base)

    # Vertical ocean-to-indigo gradient clipped to a rounded squircle
    grad = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gpx = grad.load()
    for y in range(size):
        t = y / (size - 1)
        r = int(37 + (79 - 37) * t)
        g = int(148 + (70 - 148) * t)
        b = int(246 + (229 - 246) * t)
        for x in range(size):
            gpx[x, y] = (r, g, b, 255)

    mask = Image.new("L", (size, size), 0)
    mdraw = ImageDraw.Draw(mask)
    mdraw.rounded_rectangle((48, 48, size - 48, size - 48), radius=220, fill=255)
    base.paste(grad, (0, 0), mask)

    # Soft inner highlight ring
    draw.rounded_rectangle(
        (56, 56, size - 56, size - 56),
        radius=212,
        outline=(255, 255, 255, 70),
        width=8,
    )

    # Back floating card shadow
    shadow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(shadow)
    sdraw.rounded_rectangle((224, 232, 824, 832), radius=104, fill=(15, 23, 42, 72))
    base = Image.alpha_composite(base, shadow)

    # Translucent back card
    back_card = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    bdraw = ImageDraw.Draw(back_card)
    bdraw.rounded_rectangle((256, 196, 820, 740), radius=96, fill=(255, 255, 255, 118))
    base = Image.alpha_composite(base, back_card)

    # Front floating note card
    draw = ImageDraw.Draw(base)
    draw.rounded_rectangle((196, 260, 776, 824), radius=96, fill=(255, 255, 255, 248))

    # Subtle header bar and text lines on front card
    draw.rounded_rectangle((288, 372, 592, 412), radius=20, fill=(37, 99, 235, 235))
    draw.rounded_rectangle((288, 476, 684, 512), radius=18, fill=(148, 163, 184, 220))
    draw.rounded_rectangle((288, 560, 628, 596), radius=18, fill=(148, 163, 184, 185))
    draw.rounded_rectangle((288, 644, 520, 680), radius=18, fill=(148, 163, 184, 145))

    # Floating cyan pin dot in upper right corner of front card
    draw.ellipse((652, 206, 808, 362), fill=(56, 189, 248, 255), outline=(255, 255, 255, 240), width=18)

    RESOURCES_DIR.mkdir(parents=True, exist_ok=True)
    icon_256 = base.resize((256, 256), Image.Resampling.LANCZOS)
    icon_png = RESOURCES_DIR / "icon.png"
    icon_ico = RESOURCES_DIR / "icon.ico"
    icon_256.save(icon_png, format="PNG")
    base.save(
        icon_ico,
        format="ICO",
        sizes=[(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    print(f"Generated {icon_png.name} ({icon_png.stat().st_size} B) and {icon_ico.name} ({icon_ico.stat().st_size} B)")


def main() -> None:
    OUT_KIU_DIR.mkdir(parents=True, exist_ok=True)
    total_src = 0
    total_dst = 0

    for src_name, dst_name, max_w, max_h, quality in STICKER_SPECS:
        src_path = LEGACY_STICKERS_DIR / src_name
        if not src_path.exists():
            raise FileNotFoundError(f"Missing source sticker: {src_path}")
        src_size = src_path.stat().st_size
        total_src += src_size

        with Image.open(src_path) as im:
            resized = resize_with_alpha(im, max_w, max_h)
            dst_path = OUT_KIU_DIR / dst_name
            dst_size = save_webp(resized, dst_path, quality)
            # Ensure comfortably under budget without destroying crispness
            if dst_size > 55_000 and quality > 74:
                dst_size = save_webp(resized, dst_path, 76)
            total_dst += dst_size
            print(
                f"{src_name} ({src_size:,} B) -> {dst_name} "
                f"{resized.size[0]}x{resized.size[1]} ({dst_size:,} B)"
            )

    print(f"Total stickers: {total_src:,} B -> {total_dst:,} B ({total_dst / 1024:.1f} KiB)")
    if total_dst >= 150 * 1024:
        raise RuntimeError(f"Total WebP size {total_dst} B exceeded 150 KiB target")

    build_app_icon()


if __name__ == "__main__":
    main()
