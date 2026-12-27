# NEXUS Windows release steps (from 0.1.34, with automatic updates)

Nothing here is done without the Owner saying "live". Building and checking are fine before that.

## Why the upload list changed

From 0.1.34 the installed app updates itself. It reads `latest.yml` from the newest GitHub release in
`karthikpandiyan10-ai/nexus-ai-os-releases` (public, HTTPS). If a release has no `latest.yml`, nobody
gets that version automatically. If `latest.yml` and the installer do not match (for example the
installer was rebuilt after `latest.yml` was written), every download fails its sha512 check and
nobody updates. So the three feed files must come from the same build, uploaded together.

People on 0.1.33 or older have no updater. They must download 0.1.34 once by hand from
nexusaios.space. From 0.1.34 on, updates are automatic.

## Files to upload to every GitHub release (Windows)

All from `dist/windows/` of the same build. Names use the version, for example 0.1.34:

| File | What it is | Needed for |
| --- | --- | --- |
| `NEXUS-AI-OS-Setup-<v>-win-x64.exe` | The installer | Website download and automatic updates |
| `NEXUS-AI-OS-Setup-<v>-win-x64.exe.blockmap` | Map of the installer's blocks | Smaller update downloads (next version compares against it) |
| `latest.yml` | Update feed: version, file name, size, sha512 | Automatic updates (without it, no one updates) |
| `NEXUS-AI-OS-Portable-<v>-win-x64.exe` | Portable copy | Website download only (the portable copy never updates itself) |
| `SHA256SUMS.txt` | SHA-256 of the Setup and Portable files | People who check the download by hand |

Keep the blockmaps on older releases; never delete them. Never edit `latest.yml` by hand.

## Steps

1. Build in `Projects\nexus-build-win` (clean clone, no `.env`, detached at the release commit):
   - `npm ci` at the root if `package-lock.json` changed.
   - `npm ci --prefix desktop` (installs `electron-updater` from `desktop/package-lock.json`).
   - `npm run build`, then `npm run desktop:build:win` (it runs with `--publish never`, so it never uploads).
2. Check the output in `dist/windows/`:
   - The five files above exist and carry the new version.
   - `latest.yml` names `NEXUS-AI-OS-Setup-<v>-win-x64.exe`, and its `sha512` equals the installer's
     sha512 in base64 (`node desktop/scripts/check-update-feed.mjs dist/windows <v>` does this).
   - `win-unpacked/resources/app-update.yml` exists, says `provider: github`,
     `owner: karthikpandiyan10-ai`, `repo: nexus-ai-os-releases`, and has no `publisherName`.
3. Write `SHA256SUMS-<v>.txt` (Setup + Portable, `\n` line endings) and `RELEASE-NOTES-<v>.md`.
   Then make a fresh, empty folder `dist/release-<v>/` and copy in exactly the five files, with
   `SHA256SUMS-<v>.txt` copied as `SHA256SUMS.txt`. Never upload the `SHA256SUMS.txt` that sits in
   `dist/windows/`: it is left over from an older version. Check that both lines of the copied
   `SHA256SUMS.txt` name version `<v>` and match `sha256sum` of the two files. The feed check from
   step 2 must still pass, and the folder copies must be byte-identical to `dist/windows/`.
4. Test on a spare user-data folder (see `RELEASE-NOTES-0.1.34.md` test section). The Owner tests on
   his own PC and says "live".
5. Only after "live": create the release as a **draft** first, upload all five files, check the list,
   then publish it (not as a pre-release, and marked Latest). Users only see it once it is published.
   ```
   gh release create v<v> -R karthikpandiyan10-ai/nexus-ai-os-releases --draft --title "NEXUS AI OS <v>" --notes-file dist/windows/RELEASE-NOTES-<v>.md \
     dist/release-<v>/NEXUS-AI-OS-Setup-<v>-win-x64.exe dist/release-<v>/NEXUS-AI-OS-Setup-<v>-win-x64.exe.blockmap \
     dist/release-<v>/latest.yml dist/release-<v>/NEXUS-AI-OS-Portable-<v>-win-x64.exe dist/release-<v>/SHA256SUMS.txt
   gh release view v<v> -R karthikpandiyan10-ai/nexus-ai-os-releases --json assets -q '.assets[].name'
   gh release edit v<v> -R karthikpandiyan10-ai/nexus-ai-os-releases --draft=false --latest
   ```
   The tag must be `v<version>`: that is what the updater looks for.
6. Update the website download links and checksums (`nexus-landing-page`, `download.html`) as before.
7. Afterwards, check the live feed: `https://github.com/karthikpandiyan10-ai/nexus-ai-os-releases/releases/latest/download/latest.yml`
   shows the new version.

## If a release is bad

- Stop it spreading: edit the release back to draft (`gh release edit v<v> --draft`), or publish a fixed
  higher version. People who already updated keep the bad version until the next one: the updater
  never downgrades. (Once immutable releases are on, check whether GitHub still lets a published
  release go back to draft; publishing a fixed higher version always works.)
- Never upload a different installer under the same version: the sha512 in `latest.yml` will not
  match and every download is refused. Build a new version number instead.

## Who can push code to every user

Anyone who can publish a release in `karthikpandiyan10-ai/nexus-ai-os-releases` can make every
installed NEXUS download and install their file within about 4 hours. `latest.yml` and the installer
come from the same release, so the sha512 check only proves the file was not damaged; it does not prove
who made it. Until the installer is signed, the GitHub account is the only lock. So:

- Keep two-factor sign-in (a passkey or security key is best) on the GitHub account, and no other
  collaborators, deploy keys or Actions workflows with write access on the releases repository.
- Turn on **immutable releases** in the releases repository settings, so a published release's files
  can never be swapped.
- The `gh` sign-in on the build PC can publish releases. Only the Owner, or an agent he has told to
  release, may run `gh release create/edit/upload` on this repository.

## Signing

The installer is not code-signed. `app-update.yml` has no `publisherName`, so electron-updater skips
its Windows signature check; the sha512 check from `latest.yml` (over HTTPS from GitHub) still runs on
every download. When a code-signing certificate is added, set `win.signtoolOptions.publisherName` (or
let electron-builder write it from the certificate). From then on the updater refuses installers that
are not signed by that publisher, so an unsigned build must never be released after that.
