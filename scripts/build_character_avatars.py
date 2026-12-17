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
DIARY_ART_SIZE = (360, 600)
DIARY_SOURCE_CROP = (660, 1100)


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


def build_diary_art(source: Path, destination: Path) -> int:
    """Create a compressed upper-body illustration for subtle diary-card artwork."""
    with Image.open(source) as original:
        image = original.convert("RGB")
        width, height = image.size
        crop_width, crop_height = DIARY_SOURCE_CROP
        if width < crop_width or height < crop_height:
            raise ValueError(
                f"{source.name}: expected at least {crop_width}x{crop_height}, "
                f"got {width}x{height}"
            )

        # Keep the head, hair, shoulders, and upper uniform. The original white
        # background is retained intentionally and visually neutralized by CSS
        # mix-blend-mode:multiply at low opacity on the diary card.
        left = (width - crop_width) // 2
        upper_body = image.crop((left, 0, left + crop_width, crop_height))
        artwork = upper_body.resize(DIARY_ART_SIZE, Image.Resampling.LANCZOS)
        destination.parent.mkdir(parents=True, exist_ok=True)
        artwork.save(destination, format="WEBP", quality=70, method=6)
    return destination.stat().st_size


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--diary-output", type=Path, required=True)
    args = parser.parse_args()

    avatar_bytes = 0
    diary_bytes = 0
    for character_id, filename in CHARACTERS.items():
        source = args.source / filename
        if not source.is_file():
            raise FileNotFoundError(f"Missing approved standing illustration: {source}")

        avatar_path = args.output / f"{character_id}_avatar_v2.webp"
        avatar_size = build_avatar(source, avatar_path)
        avatar_bytes += avatar_size
        print(f"{character_id} avatar: {avatar_path.name} ({avatar_size:,} bytes)")

        diary_path = args.diary_output / f"{character_id}_diary_v1.webp"
        diary_size = build_diary_art(source, diary_path)
        diary_bytes += diary_size
        print(f"{character_id} diary art: {diary_path.name} ({diary_size:,} bytes)")

    print(f"Generated {len(CHARACTERS)} WebP avatars ({avatar_bytes:,} bytes total).")
    print(f"Generated {len(CHARACTERS)} diary artworks ({diary_bytes:,} bytes total).")


if __name__ == "__main__":
    main()
