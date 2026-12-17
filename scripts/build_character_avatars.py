#!/usr/bin/env python3
"""Build compact square WebP face avatars from the approved standing illustrations."""

from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image

CHARACTERS = {
    "student_A": "student_A_sakuraba_nonoka_v1.png",
    "student_B": "student_B_shirase_mio_v1.png",
    "student_C": "student_C_amane_hiyori_v1.png",
    "student_D": "student_D_kuon_sumire_v1.png",
    "student_E": "student_E_takanashi_mashiro_v1.png",
    "student_F": "student_F_kamiya_riko_v1.png",
    "student_G": "student_G_minase_toko_v1.png",
}

AVATAR_SIZE = 192
SOURCE_CROP_SIZE = 360


def build_avatar(source: Path, destination: Path) -> int:
    with Image.open(source) as original:
        image = original.convert("RGBA")
        width, height = image.size
        if width < SOURCE_CROP_SIZE or height < SOURCE_CROP_SIZE:
            raise ValueError(
                f"{source.name}: expected at least {SOURCE_CROP_SIZE}x{SOURCE_CROP_SIZE}, "
                f"got {width}x{height}"
            )

        # The approved standing sheets use a consistent centered head-and-shoulders
        # framing. A square crop from the top-center keeps the full hair silhouette
        # while keeping the face and hair prominent and excluding most of the torso.
        left = (width - SOURCE_CROP_SIZE) // 2
        top = 20
        face_crop = image.crop(
            (left, top, left + SOURCE_CROP_SIZE, top + SOURCE_CROP_SIZE)
        )
        avatar = face_crop.resize(
            (AVATAR_SIZE, AVATAR_SIZE),
            Image.Resampling.LANCZOS,
        )
        destination.parent.mkdir(parents=True, exist_ok=True)
        avatar.save(
            destination,
            format="WEBP",
            quality=78,
            method=6,
            exact=True,
        )
    return destination.stat().st_size


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    total_bytes = 0
    for character_id, filename in CHARACTERS.items():
        source = args.source / filename
        if not source.is_file():
            raise FileNotFoundError(f"Missing approved standing illustration: {source}")
        destination = args.output / f"{character_id}_avatar_v2.webp"
        size = build_avatar(source, destination)
        total_bytes += size
        print(f"{character_id}: {destination.name} ({size:,} bytes)")

    print(f"Generated {len(CHARACTERS)} WebP avatars ({total_bytes:,} bytes total).")


if __name__ == "__main__":
    main()
