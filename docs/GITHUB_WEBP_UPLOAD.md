# GitHub WebP image upload procedure

This is the verified direct Git Data API route used to register binary WebP files without a custom connector or a local Git push.

## Verified run (2026-12-21)

- Repository: `garena123-git/seven-sisters`
- File: `assets/stills/2026-05-03_toko-nonoka-courtyard-photo.webp`
- Image: 1280 × 854 WebP, 219,422 bytes
- Base64: 292,564 characters, transferred as 25 text chunks of at most 12,000 characters
- SHA-256: `38632a0654f9af6a4ed09cfffaf2ee5693e61c0cd6ea12e4a8c9d6fba71c719f`
- Git Blob SHA: `fc53af8e6c85e4d2afe87f258c0a52a6b26b44a9` (matched local `git hash-object`)

## Procedure

1. Create a Base64 transfer pack with `node scripts/stage-webp-upload.mjs <image.webp> [output-dir]`. The script emits 12,000-character chunks (a multiple of four) and a manifest containing byte count, Base64 length, SHA-256, and Git Blob SHA.
2. Transfer each chunk as a plain-text file through the ChatGPT Files Library. Use a temporary folder and preserve numeric chunk order. Keep the manifest alongside the chunks.
3. Read the chunks back in numeric order. Concatenate them exactly; remove only CR and LF if the file service inserted line breaks. Do not trim, normalize, or otherwise rewrite Base64 data.
4. Validate the complete Base64 character count against the staging manifest and validate the Base64 alphabet/padding. Decode it and compare byte count and SHA-256 with the manifest.
5. Call GitHub `create_blob` with the complete Base64 string and `encoding: base64`. Compare the returned Git Blob SHA with the locally calculated `git hash-object` SHA. Stop if they differ.
6. Fetch the current `main` head and current manifest. Build one tree containing the image blob and updated manifest (plus any procedure files). Create one commit with the current head as parent.
7. Update `main` with `force: true` and `expected_sha` set to the head fetched in step 6. This is a force-with-lease guard; stop and re-read if rejected.
8. Re-fetch the image and manifest from `main`; verify the image Blob SHA and manifest entry. Check Validate/Deploy workflows and the published gallery.

## Safety rules

- Never send a large Base64 string directly from a terminal output into a tool argument; use the chunked Files Library transfer pack.
- Never silently repair damaged data. Only CR/LF may be removed, and only when inserted by text transport.
- Do not update the branch until byte count, SHA-256, and Git Blob SHA all match.
- Keep image and manifest changes in the same commit so the gallery cannot reference an absent or mismatched asset.
- Preserve the previous main head and use `expected_sha` to avoid overwriting concurrent work.

## Reusable staging script

`scripts/stage-webp-upload.mjs` creates the transfer pack locally. It does not call GitHub or modify the repository.
