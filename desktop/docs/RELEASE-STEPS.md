# Desktop release checks

The CI builds are unsigned test packages. The Windows updater stays offline until an approved signing identity is pinned. Packaging uses `--publish never`. The source repository is the default feed location. Confirm the release owner and destination before enabling distribution.

1. Check out the intended commit in a clean directory without credentials or customer data. Install both lockfiles and use the [native packaging workflow](../../.github/workflows/desktop.yml) for the target architecture. Confirm the archive inspection and first-run and relaunch tests pass.
2. Use a dedicated signing environment. Sign Windows executables and verify the expected Authenticode publisher. Sign and notarize macOS releases with hardened runtime enabled. Verify the Linux package and publish a signed checksum manifest. Keep signing keys outside the repository and the built app.
3. For Windows updates, set the approved certificate publisher in the Windows builder settings and pin the exact same name in `TRUSTED_PUBLISHER` in `desktop/lib/updater.js`. Keep the GitHub owner and repository in sync with `desktop/electron-builder.yml`. Review repository write permissions. Run `npm run test:auto-update`.
4. From one signed Windows build, verify the Setup installer, its blockmap and `latest.yml` with `node desktop/scripts/check-update-feed.mjs dist/windows <version>`. This checks metadata and hashes. Verify signatures separately. Test an upgrade from the prior release on a disposable profile, including rejection of an installer signed by a different publisher.
5. Back up the database, data directory and encryption keys together. Rehearse a restore before rollout. Stage approved artifacts under a new version and verify downloads before making them public. Keep previous releases immutable.

For rollback, stop distribution of the affected build and ship a higher, corrected version. Restore compatible data and binaries together if a migration must be rolled back.
