"""Collect visual proof at the saved cameras for a selected candidate."""

import argparse
from pathlib import Path
import shutil

from PIL import Image, ImageDraw


def composite(path):
    with Image.open(path) as source:
        overlay = source.convert("RGBA")
    stage = Image.new("RGBA", overlay.size, "#eee8db")
    stage.alpha_composite(overlay)
    return stage


def eyes(base, candidate, output):
    angles = [
        ("front", (254, 141, 384, 222), "Front"),
        ("front-right-40", (224, 141, 354, 222), "Right 40°"),
        ("right", (229, 141, 359, 222), "Right profile"),
        ("left", (282, 141, 412, 222), "Left profile"),
    ]
    rows = [("004", base / "inputs", "baseline"),
            ("Previous fit", base / "fit-v2", "fitted"),
            ("New", candidate, "paint")]
    board = Image.new("RGB", (124 + 4 * 264, 30 + 3 * 168), "#202731")
    draw = ImageDraw.Draw(board)
    for column, (view, box, label) in enumerate(angles):
        x = 124 + column * 264
        draw.text((x + 9, 7), label, fill="#f7ecde", font_size=15)
        for row, (version, folder, prefix) in enumerate(rows):
            y = 30 + row * 168
            if column == 0:
                draw.text((12, y + 9), version, fill="#f7ecde", font_size=15)
            frame = composite(folder / f"{prefix}-{view}.png").crop(box)
            board.paste(frame.resize((260, 162), Image.Resampling.NEAREST), (x, y))
    board.save(output / "eyes.png")


def orbit(candidate, output):
    angles = [
        ("left", "L 90°"), ("azimuth--75", "L 75°"), ("azimuth--60", "L 60°"),
        ("azimuth--40", "L 40°"), ("front", "Front"), ("front-right-40", "R 40°"),
        ("azimuth-+60", "R 60°"), ("azimuth-+75", "R 75°"), ("right", "R 90°"),
    ]
    board = Image.new("RGB", (len(angles) * 145, 151), "#202731")
    draw = ImageDraw.Draw(board)
    for column, (view, label) in enumerate(angles):
        x = column * 145
        draw.text((x + 7, 6), label, fill="white", font_size=13)
        frame = composite(candidate / f"paint-{view}.png").crop((197, 80, 442, 269))
        board.paste(frame.resize((141, 112), Image.Resampling.LANCZOS), (x, 28))
    board.save(output / "orbit-eyes.png")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base", type=Path, required=True)
    parser.add_argument("--candidate", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    for name in ("face-comparison.png", "full-comparison.png", "size-96.png", "metrics.json"):
        shutil.copyfile(args.candidate / name, args.output / name)
    eyes(args.base, args.candidate, args.output)
    orbit(args.candidate, args.output)


if __name__ == "__main__":
    main()
