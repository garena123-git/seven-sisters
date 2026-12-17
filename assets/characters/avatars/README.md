# SEVEN SISTERS Character Avatar Assets

## Student avatar generation

The seven student avatar files are generated during the GitHub Pages build from the approved full-body reference illustrations in `assets/characters/students/standing/`.

- Output directory in the deployed site: `assets/characters/avatars/`
- Output names: `student_A_avatar_v2.webp` through `student_G_avatar_v2.webp`
- Output format: WebP, 192 × 192 px, quality 78.
- Source crop: centered 360 × 360 px square from 20 px below the top of each approved 1024 × 1536 standing illustration.
- The build script is `scripts/build_character_avatars.py`.
- Original PNG reference illustrations are never modified.

The top-center crop is shared because the seven approved standing illustrations use the same centered portrait framing. If a future reference illustration changes its framing, update the crop coordinates in the build script and record the adjustment here.

## Teacher fallback atlas

`seven_sisters_avatar_atlas_v1.webp` remains the compact fallback artwork for teacher_T1 until a dedicated approved teacher portrait is added. The atlas sprite order is:

| Grid | Character ID | Name |
|---|---|---|
| Row 1, Col 1 | student_A | 桜庭 乃々花 |
| Row 1, Col 2 | student_B | 白瀬 澪 |
| Row 1, Col 3 | student_C | 天音 ひより |
| Row 1, Col 4 | student_D | 久遠 すみれ |
| Row 2, Col 1 | student_E | 小鳥遊 ましろ |
| Row 2, Col 2 | student_F | 神谷 莉子 |
| Row 2, Col 3 | student_G | 水瀬 透子 |
| Row 2, Col 4 | teacher_T1 | 篠宮 千紗 |

Character identity, hair, eye, age, height, and clothing rules remain governed by each character JSON, `VISUAL_GUIDE.md`, and `WORLD_BIBLE.md`.
