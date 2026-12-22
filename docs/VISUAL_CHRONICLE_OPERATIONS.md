# SEVEN SISTERS — Visual Chronicle production and selection policy

This document is the operational source of truth for selecting, composing, reviewing, and publishing Visual Chronicle stills. Read it on every run before choosing a scene. It supplements, and never overrides, character canon in VISUAL_GUIDE.md, WORLD_BIBLE.md, and character profile files.

## 1. Selection principle: ordinary moments count

Produce at most one new still per run. The default is to create one still whenever a diary contains a drawable moment. Do not require a major event, multiple characters, a fully specified venue, or a completed interaction.

Prioritize moments such as:
- One character quietly doing something expressive: thinking, sketching, preparing, resting, or looking at an object.
- A character smiling at a message on a phone, rereading a reply, waiting for a response, or reacting to a message.
- Two characters who are not together, represented in a deliberate split composition (for example, one half per character) when both sides are independently supported by diary records.
- A small disappointment or wistful moment, such as a plan not working out, shown through a restrained expression without inventing a reason.
- A promise or invitation being considered, accepted, or awaited. Depict only the recorded stage; do not depict the later meeting before it is recorded.
- A quiet everyday creative moment, including sketches, notes, books, practice objects, or other diary-supported details.

A single character can carry an entire still. A quiet moment is not a weak candidate merely because it is not an event.

## 2. Evidence and narrative boundaries

- Diary entries are the primary evidence for the moment, action, emotional context, and relationship state. Cross-check identity, appearance, clothing, and setting against canonical repository references.
- Translate diary-supported emotion into modest facial expression, posture, gaze, and hand movement. Happy, expectant, thoughtful, relieved, or slightly disappointed expressions are appropriate only where the diary supports that reading.
- Do not invent dialogue, confessions, romantic progress, consent, attendance, meetings, replies, actions, motives, rejection reasons, or important props.
- Do not treat an invitation as accepted unless the record establishes acceptance. Do not depict a promised meeting as already happening when the diary only records the promise.
- When the place is not specified, use a neutral/abstract background, a close crop, or a generic environment that does not assert a new canonical location. Do not reject an otherwise strong single-character scene solely because the exact location is unknown.
- For split compositions, each character's pose and emotional state must be independently supported. Do not imply they are physically together unless the record says so.
- Preserve uncertainty as uncertainty. The illustration must not settle facts the diary leaves open.

## 3. Selection workflow

1. Review recent diary entries and current manifest entries.
2. Build a short candidate list based on visual clarity, emotional readability, and story relevance—not event size.
3. Check for near-duplicates by moment, character, prop, and composition. Avoid redrawing the same beat with only a camera change.
4. Prefer the freshest concrete moment with a distinct visual hook. Rotate between solo, two-person, split-screen, action, and still-life compositions where evidence permits; do not force variety at the expense of canon.
5. Confirm the scene against diary evidence and canonical character references.
6. Generate and review one still. If the first result has a fixable defect, revise the image rather than abandoning a viable scene.
7. Use no-op only when no candidate can be illustrated without contradicting diary/canon, when all viable candidates are duplicates, or when a genuine technical/safety blocker prevents production. “Only one person,” “ordinary day,” “location unknown,” and “the promised meeting has not happened yet” are not sufficient reasons by themselves.

## 4. Visual quality and continuity

- Follow ART_DIRECTION_GUIDE.md for light-novel illustration style, clean readable faces/hair/hands/clothing, restrained watercolor backgrounds, and scene-appropriate lighting.
- Follow VISUAL_GUIDE.md and character JSON files for fixed hair/eye colors, hairstyles, height, and individual outfit rules.
- Do not let one character drift toward another character's color palette or silhouette.
- Keep the main action and facial expression readable at phone-thumbnail size. Choose portrait or landscape framing to suit the scene rather than mechanically repeating one aspect ratio.
- Avoid generated text, UI lettering, logos, decorative clutter, excessive particles, and sexualized framing. Students are minors; keep depictions age-appropriate and nonsexual.
- Important props must be supported by the diary or canon. Do not add an object merely to make the composition more attractive if it introduces a new story fact.

## 5. Publishing and recovery

- Follow docs/GITHUB_WEBP_UPLOAD.md for WebP staging, chunk transfer, hashes, atomic image+manifest commit, and post-commit verification.
- If a publish step fails, diagnose and retry autonomously where safe; do not wait for the user to repeat the publish instruction. Use the bounded recovery policy in the upload procedure.
- Never claim success from a commit response alone. Re-fetch the image and manifest, verify hashes and references, then confirm Validate and Pages Deploy success and inspect the published page when possible.
- If a previous attempt may have succeeded but its response was lost, inspect main and the manifest before retrying. Continue verification if the intended asset is already present; do not create duplicates.
- Preserve the currently published version until the replacement is fully verified. Never bypass hash checks, schema validation, or compare-and-swap protection to force publication.

## 6. Per-run reporting

Report the selected diary moment and why it was chosen, the actual depicted scene, any intentional uncertainty/abstraction, image dimensions and WebP byte size, asset path, commit SHA, image Blob SHA verification, Validate and Pages Deploy conclusions, and visual page verification. If no-op or blocked, explain the concrete reason and what recovery was attempted.
