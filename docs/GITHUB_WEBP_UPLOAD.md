# GitHub WebP image upload procedure

This is the verified direct Git Data API workflow for adding or replacing binary WebP assets in `garena123-git/seven-sisters`. It does not require a custom GitHub connector upload endpoint or a local `git push`.

## Verified production run (2026-12-21)

- Repository: `garena123-git/seven-sisters`
- Path: `assets/stills/2026-05-03_toko-nonoka-courtyard-photo.webp`
- Image: 1280 × 854 WebP, 219,422 bytes
- Base64: 292,564 characters; transferred as 25 text files (24 × 12,000 chars + 1 × 4,564 chars)
- SHA-256: `38632a0654f9af6a4ed09cfffaf2ee5693e61c0cd6ea12e4a8c9d6fba71c719f`
- Git Blob SHA: `fc53af8e6c85e4d2afe87f258c0a52a6b26b44a9` (matched local `git hash-object` and the blob fetched back from GitHub)
- Commit: `75d1586ee810af0a9ceda9d8f52b8c5cc0fc0c57`

## Image export standard

- Standard output: 1280 px wide, WebP, quality 84, aspect ratio preserved.
- Start from the high-resolution generated/master image. Do not upscale an already-downsampled 640 px gallery image and call it a high-resolution master.
- Keep the long edge at or below 1536 px. For portrait images where a 1280 px width would exceed that cap, preserve the aspect ratio and obey the 1536 px long-edge ceiling.
- Keep a sensible source/master copy until the registered image has been fetched back and verified.
- Existing image filenames and asset IDs should remain stable when replacing an asset rendition. Update the manifest only when its metadata or references actually change.

## Procedure

1. From the repository's Git working tree, run:

   ```bash
   node scripts/stage-webp-upload.mjs /absolute/path/to/image.webp
   ```

   Optionally provide a second argument for an explicit output directory. The script creates a unique temporary folder by default. It writes `chunk-0001.txt`, `chunk-0002.txt`, etc., plus `manifest.json`. The manifest includes source byte count, Base64 character count, SHA-256, local Git Blob SHA, and per-chunk lengths and SHA-256 values.

2. Transfer every `chunk-NNNN.txt` as a plain-text file through the ChatGPT Files Library into a temporary folder. Preserve the zero-padded numeric order. Transfer `manifest.json` too. Do not copy the large Base64 payload through a truncated terminal display or into a JSON field.

3. Read the chunks back from the Files Library in numeric order. Concatenate their text exactly. Remove only CR and LF characters if the Files transport inserted line breaks. Do not trim spaces, change character case, normalize, or re-encode the Base64.

4. Before any GitHub write, validate all of the following against `manifest.json`:
   - number of chunks and each chunk's character count;
   - per-chunk SHA-256 where available;
   - total Base64 character count;
   - valid Base64 alphabet and padding;
   - decoded byte count;
   - decoded image SHA-256;
   - locally calculated Git Blob SHA (`git hash-object`).

5. Call GitHub `create_blob` with the reconstructed complete Base64 string and `encoding: "base64"`. Compare the returned SHA with `git_blob_sha` in the staging manifest. Stop immediately if they differ. Do not attempt to repair or upload damaged data.

6. Re-fetch the latest `main` head immediately before preparing the commit. Fetch that parent commit and its `commit.tree.sha`. Re-fetch the current `records/visual_assets.json`, check for duplicate asset IDs/paths, and prepare the complete manifest change. Build one tree containing the image blob and the updated manifest. Include documentation/script changes in that same tree only when they are part of the same release.

7. Create one commit with the fetched `main` HEAD as its parent. Update `main` with the GitHub connector's compare-and-swap form: `force: true` **and** `expected_sha: <the exact HEAD fetched in step 6>`. In this connector, that pair is the guarded force-with-lease operation; it is not an unguarded force push. Never use `force: true` without `expected_sha`. If the expected SHA check rejects the update, stop, re-fetch the new `main`, rebuild the tree/commit, and revalidate; do not retry against stale state.

8. Re-fetch the image from `main` as Base64 and re-fetch the manifest. For the image, remove only transport-added CR/LF before decoding; verify the byte count, SHA-256, and Git Blob SHA again. Verify that the manifest references the exact image path and correct diary entry IDs / character IDs. Do not call the upload successful based on `update_ref` alone.

9. Check the repository's Validate and Pages Deploy workflow runs for the new commit. Confirm both conclusions are `success`. Then open the published gallery and verify that the new or replaced still renders in the intended card and diary view. Report any browser-side visual check that could not be performed as unverified, rather than assuming success from CI alone.

10. After the GitHub image and manifest have been re-fetched and verified, delete only the temporary transfer files created for this upload from the Files Library. Do not delete unrelated files or the local master image.

## Safety rules

- Never send a large Base64 string through a terminal output that may be truncated. Use the chunked Files Library transfer pack.
- Never silently repair damaged data. CR/LF are the only characters that may be removed, and only when inserted by text transport.
- Do not call `create_blob` or update `main` until all byte-count and hash checks pass.
- Keep the image and manifest changes in the same commit so the gallery cannot reference a missing or mismatched asset.
- Use the fetched HEAD as the commit parent and `expected_sha`; stop on a lease conflict and rebuild from the new HEAD.
- Do not replace the live 1280 px image with a smaller fallback just to make a transfer succeed. Preserve the currently published asset until the replacement is verified.
- Never store the Base64 image payload in `records/visual_assets.json`; store only metadata and the image path.
- If the source image is not high enough resolution, regenerate from the approved scene and character references rather than upscaling a small gallery export.

## Reusable staging script

`scripts/stage-webp-upload.mjs` creates the Base64 transfer pack and hash manifest. It does not call GitHub or modify the repository. It refuses a non-empty output directory and never deletes pre-existing files. It requires Node.js and Git, and should be run from inside a Git working tree.