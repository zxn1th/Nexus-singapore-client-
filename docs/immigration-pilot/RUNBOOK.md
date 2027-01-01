# Singapore PR preparation in Nexus

This pilot prepares a consultant's review pack for an individual Employment Pass holder. The default three documents are an illustrative training list. They have no policy authority. Validate the checklist, sources, dates and applicability with a qualified consultant against [ICA guidance](https://www.ica.gov.sg/reside/PR/apply) before approving a real checklist. This workflow has no government submission, Singpass collection, authenticity certification, assessment of eligibility or approval prediction.

## Start locally

Use Node 24.15+ on the 24.x line, npm 11+ and the two lockfiles. From the repository root on a fresh machine run

```sh
npm run install:ci
npm ci --prefix desktop
npm run db:generate
npm run demo
```

Open [the synthetic workspace](http://127.0.0.1:3000/demo) using the printed address. Use the **Sign in to synthetic demo** button. The launcher supplies a random fixture password to the regular local sign-in handler on the server. No operator password or online account is necessary. The server binds to IPv4 loopback. Use `NEXUS_DEMO_PORT=3010 npm run demo` if 3000 is busy.

The synthetic database, private keys and files live together in `~/.nexus-workforce-synthetic-v1`. Use fictional information only. The scanner in this launcher accepts only exact bundled examples. `npm run demo` preserves prior work. After stopping the server, `npm run demo:reset` intentionally clears the marked synthetic installation and starts over. Never use that command for recovery. On a machine with multiple environments, run only one launcher per demo directory.

## Try the case assistant

### Automated KSK demo

Start the prepared loopback build with `npm run demo:built`, or use `npm run demo` from source. In **New case**, select **Use automated KSK demo workflow** and assign Priya Lim as the consultant. Use Sam Tan, `sam@example.test` and a unique reference. Staff can create a case they own and assign a consultant in the same action. The built-in `KSK-DEMO-1` uses a fictional checklist and questionnaire.

1. Open **Test inbox** from the case and wait for the initial draft. Stop here for a draft-only demonstration. For an isolated test of delivery, choose **Approve for test inbox** as the assigned consultant and open the delivered upload link in the separate applicant window.
2. Upload `passport.pdf` and `profile-letter.pdf` to see the source-backed name, employer and job title. Leave the payslip outstanding to exercise the 48-hour check. The clock starts at the test-inbox receipt. Nexus drafts one follow-up for any outstanding files and waits for another approval. New uploads cancel stale drafts, and Nexus rechecks the remaining list. Run `npm run test:ksk` to exercise the timing in a disposable database.
3. Upload `corrected-payslip.pdf`, answer the unsupported previous-name question and confirm the declaration yourself. Use the questionnaire correction control if an evidence value needs review. The assigned consultant resolves findings and verifies the current evidence. Nexus then prepares the draft pack.
4. Preview the pack, choose **Approve review pack** and download the approved revision. Evidence changes revoke the approval. Replaced evidence requires a fresh declaration. The downloadable pack records its approver, revision and approval time.

### Configure a KSK template and local OCR

An administrator can approve a version from **Settings → KSK templates**. Each new case stores the exact selected version. Use a fictional configuration for rehearsal. Obtain the actual blank questionnaire, checklist and declaration from KSK before approving their version. The [example template](./KSK-TEMPLATE-EXAMPLE.json) demonstrates the supported conditional fields and supporting note.

For a separate, authorized local workspace, set `NEXUS_KSK_LOCAL_PILOT_WORKSPACE` to its workspace ID, use private local storage, ClamAV and inbox delivery. Approve a workspace template before creating cases and select an active consultant. Use fictional `@example.test` contacts.

Supply approved absolute paths for `NEXUS_CASE_OCR_EXECUTABLE` (Tesseract) and optionally `NEXUS_CASE_OCR_DATA` (English trained data). Configure `NEXUS_CASE_PDF_RENDER_EXECUTABLE` (Poppler `pdftoppm`) for scanned PDF pages. OCR runs locally after the scanner accepts input. Scans with absent, unreadable or low-confidence text go to consultant review. Verify the installed tools with `node --import tsx scripts/verify-immigration-ocr.mjs`.

### Existing guided intake

Use fictional records only. The following steps apply to a new source build. An older packaged app will need rebuilding. The launcher applies the database migration to its separate demo store.

1. Open **New case** and enter Sam Tan, a unique reference and the sample contact. Before editing or confirming the checklist, choose **Create questionnaire link**. Open it in a separate signed-out browser on this Mac. A questionnaire expires after an hour and cannot upload files. A completed questionnaire, checklist edit or confirmation closes access to the original proposal.
2. Enter Example Studio and Designer. Choose **Yes** for a previous name. Submit once. The consultant can inspect the proposed name change record alongside the original three items. A job change and translation request each add their own proposed item. These are illustrative prompts for review. Staff can edit or remove them before confirming. Staff can also use the manual workflow without the questionnaire.
3. Confirm the checklist and create a separate upload link. Use **Automatic matching** with `profile-letter.pdf` and `name-change.pdf`. It checks the first page for a single known heading and only fills an empty authorised item. Choose the item manually for replacements, ambiguous headings or scans. Try `expired-passport.pdf`, then replace it with `passport.pdf`. Only explicit labelled YYYY-MM-DD dates are parsed. Check other formats, missing dates and older documents manually. The expiry check runs against the Singapore calendar day when a case or export is read.
4. With the payslip still missing, select **Schedule draft**. Choose 24, 48 or 72 hours. When the server is running the outbox checks for due work every five seconds. It checks access again and prepares one draft for the remaining required files. It skips an empty request or an existing pending reminder. For an immediate preview choose **Draft reminder** instead. Admin approval is required within the one-hour link lifetime. Delivery stays in the local test inbox or configured WhatsApp sandbox.
5. On **Home**, use **Ask Nexus**. Select an individual case from the dropdown or use all assigned cases. Try “Which clients have outstanding documents?” or “Who needs a follow-up today?” The latter includes unscheduled outstanding requests, drafts, due schedules and delivery checks. In progress counts assigned cases that have yet to reach consultant review readiness. The assistant has no submission capability.
6. Submit `corrected-payslip.pdf` and review the originals. Resolve any findings and verify the current versions. Prepare a draft, record explicit reviewer approval and then download. The review ZIP includes a draft `cover-letter.txt` with placeholders, verified notes and evidence citations. Review all text before use. Downloads use document category, version and opaque identifier. Drive sandbox objects retain opaque names under the case folder.

### Optional on-device model

The default demo needs no model. For local AI use an approved, already installed local Ollama model on the server at loopback port 11434. An example launch command is

```sh
NEXUS_CASE_LOCAL_MODEL=qwen2.5:0.5b npm run demo
```

The server accepts local tags in the llama3, qwen2.5, gemma2 and phi3 families. It makes no model downloads or cloud fallback requests. With the option enabled, applicants can choose **Suggest work details** for a short sentence. A reviewer can use **Compare with local AI** on a current employment letter for an applicant who completed the questionnaire. The local service receives up to 4,000 characters of the letter for that action. Check any returned phrases on the linked pages. Unknown dashboard questions can be sent to the local service for classification. Answers use the assigned case data in the dashboard. No model response changes verification, reminders or readiness.

Leave the option unset if local processing and logging have not been approved. The service requires the app and its server to be running. Continuous hosting, live Drive and WhatsApp, other application routes and real applicant use remain outside this evaluation.

## Walk through DEMO-001

1. Select **New case**. Use Sam Tan, DEMO-001, email `sam@example.test`, individual EP, no family, and the signed-in consultant as owner. Confirm the checklist only after reviewing all three illustrative items. At this point three are missing and zero are verified.
2. Choose **Create upload link**. Copy it to a separate signed-out browser on this computer. Do not paste the link into support tickets, chat or screenshots. Choose `passport.pdf` and `employment-letter.pdf` under the corresponding items. Upload each one. Back in the case, refresh, inspect both files and check that only Payslip is missing. Receiving a file does not verify it.
3. Choose **Draft reminder**. Confirm the request includes only Payslip. Leave the draft unapproved. Keep the original applicant tab open.
4. Upload `payslip.pdf`. Refresh in the case. The draft is cancelled. **Show discrepancies** opens a finding for SGD 6,500 on employment letter page 2 and SGD 6,000 on payslip page 1. Open both citations.
5. Upload `corrected-payslip.pdf` under Payslip. Review version 2 and the earlier version. Select **Resolve finding**, record what the corrected evidence established, and verify the three current files. Progress reaches 3/3.
6. On Home open **Ready for review**. DEMO-001 should appear once. Open it, choose **Prepare review pack draft**, preview it, choose **Approve review pack**, and then **Download review pack**. Read `INDEX.txt` and `draft.txt` and inspect `evidence.json`. Open the employment letter page 2 citation in a signed-in browser.
7. To demonstrate invalidation, upload `different-name.pdf` under Passport. Refresh to see the new finding, loss of verification and removal from Ready. The prior server pack URL is unusable. An already downloaded snapshot cannot be recalled.
8. For a separate test of approval, create DEMO-002 with a fictional `@example.test` contact. Confirm the list and draft a reminder. Edit it while keeping `{{upload_link}}` once. Approve the new draft for the test inbox. The worker polls every five seconds. The case should show exactly one local receipt. No external message goes out.

A link expires after an hour. **Revoke** invalidates the token and current upload session. Opening the same link again rotates its restricted session. Issue a fresh link after expiry or a desktop port change. The automatic reminders are drafts only. Issuing a new general upload link authorizes the applicable items, including replacements. A reminder link is limited to the outstanding items at issue.

## Staff handoff and delivery review

An assigned administrator cannot remove their own access until another active, eligible administrator is assigned. Add the successor first. Check workspace memberships and subscriptions before disabling accounts. After changing the server origin or port, issue a new grant and export a fresh review pack. Earlier packs can refer to the former server.

For an uncertain delivery, check the provider log independently. An assigned administrator can use **Review delivery** to record their decision and revoke the link. This preserves the uncertain attempt and sends nothing. If the provider cannot confirm what happened, keep the matter under review. A confirmed terminal provider failure can be followed by a new draft and a new approval. Never assume that a timeout proves a message was undelivered.

## Access and operation

- `NEXUS_IMMIGRATION` defaults off. To set up an authorized test workspace, set it to `on`, set an exact trusted `NEXUS_CASE_ORIGIN` with no trailing slash, and set `NEXUS_CASE_ROOT` to an absolute private directory outside application code. Use a fresh isolated SQLite database and independent secrets. Run `npm run db:migrate` and check `/api/ready` before admitting sessions. `/api/health` reports liveness only.
- A business owner or admin can use business settings → **Immigration case settings** → **Enable immigration** → **Enable workspace access**. Personal and inactive workspaces are excluded. A single active consultancy opens directly. Use **All workspaces** to return to Nexus. With more than one active business, select the consultancy explicitly.
- Case creation assigns the creating admin and chosen owner. Only assigned staff see the content. Preparers collect and draft. Reviewers edit proposed lists, confirm, resolve, verify and export. Assigned admins approve delivery. A person can hold both case roles. Use case assignments to change responsibility. Membership, subscription and case permissions are checked again for grants, document requests and background work.
- Disabling workspace access revokes links and cancels pending work. The global switch pauses the service after restart. For emergency shutdown disable workspace access before shutting down the host when possible. Review existing pending work, provider receipts and active grants before restoring service.
- A declined upload stores no usable document. Missing scanner, inconclusive results and malformed or oversized files fail closed. PDF, JPEG and PNG uploads are bounded at 5,000,000 bytes. Scanned images need manual inspection and transcription. Verify originals manually even when the text parser produces a high-confidence match. A mismatch or unreadable field needs an explicit reviewer decision.
- If storage confirmation fails, check storage permissions and restore access. Retry the same file. The upload journal reconciles the original identifier. Do not clear its records to force a new file. After a crash, allow the lease to expire. Unknown reminder outcomes require investigating the provider history before any further send. Do not manually reset dispatch state or assume a message was recalled.
- See [desktop instructions](../../desktop/README.md) for licensed local operation and hosted browser handoff. Do not run a separate writable case database for the same consultancy on desktop and host.

## Hosted sandbox checklist

Deployment is a separate authorized step. Use one dedicated HTTPS origin with one long-running Node process and a private, persistent local volume. Point `DATABASE_URL` at the absolute SQLite path. Keep the database and originals outside releases. Do not use a network-shared SQLite file or horizontally scaled writers. Restrict access to the operator and service account. Use independent high-entropy `SESSION_SECRET` and `NEXUS_CREDENTIAL_ENCRYPTION_KEY` values. Configure hosted identity without the emulator. Set `NEXUS_CASE_REMOTE=on`, turn off the demo, configure the workspace grant, and keep desktop remote mode browser-only.

Forward the exact approved Host and browser Origin. Restrict upload request sizes at the edge and rate-limit callers. Exclude intake, case and callback routes from analytics, body logging, query logging and shared caches. Protect callback verification parameters. Check TLS, backup restore, least privilege and service monitoring before any real access. Install `clamscan` with fresh signatures and set `NEXUS_CASE_SCANNER=clamav`. Verify scan failure and recovery on the target host. There is no fixture fallback on a hosted server.

| Option | Required setup and verification |
| --- | --- |
| Private local originals | `NEXUS_CASE_STORAGE=local`. Use a private filesystem supporting durable flush and hard links. Test readback, user isolation and access revocation. |
| Drive test storage | `NEXUS_CASE_STORAGE=drive`. Set the `NEXUS_CASE_DRIVE_` variables from the environment template. `WORKSPACE` is the sole approved ID. `ROOT` is the private My Drive folder ID. `OWNER` is the sole owner email. `TOKEN` is a dedicated short-lived test token. `CONSENT` must be `drive.file`. Renew expired authorization explicitly. Back up `drive-ids` together with originals. Test inherited sharing denial, checksums and timeout recovery in the sanctioned account. |
| WhatsApp sandbox | `NEXUS_CASE_DELIVERY=whatsapp-sandbox`. Under `NEXUS_CASE_WA_` configure the exact `WORKSPACE`, business `ACCOUNT` ID, sender `PHONE` ID, E.164 test `RECIPIENT`, `TOKEN`, `VERSION`, approved `TEMPLATE`, `LANGUAGE`, app `SECRET` and callback verify token `VERIFY`. Set `CONSENT=approved-test-template` only after the approved test template accepts the one text body parameter and the intended recipient has authorized the test. No live provider version or template is assumed. |
| Webhook | Register `/api/immigration/whatsapp` on the hosted origin. Verify challenge setup and raw-body signatures. Confirm account, sender, recipient and message ID correlation. A returned provider ID indicates acceptance. Only authenticated callbacks establish later status. Test duplicates and out-of-order delivery events. |

Review [Meta's webhook guide](https://developers.facebook.com/docs/graph-api/webhooks/getting-started) and [the official message template example](https://www.postman.com/meta/whatsapp-business-platform/request/o65u5m5/send-message-template-text) before configuring the sandbox. Hosted email delivery is outside this adapter. Do not route applicant information through generic agents, search or connector tools.

## Offline checks before a hosted sandbox test

With the service stopped, use the target operating system account and its provisioned environment. Supply a consistent, checkpointed database and private case directory outside the release. On POSIX keep private directories at 0700 and writable private files at 0600. Never delete SQLite journals to make a check pass. The CLI reads process variables and does not load a project environment file. Supply the approved workspace in `NEXUS_CASE_WA_WORKSPACE`. An optional `NEXUS_CASE_PREFLIGHT_WORKSPACE` must agree.

```sh
npm run test:immigration-preflight
npm run preflight:immigration
```

The first command verifies the checker using temporary fixtures. The second checks configuration for the hosted WhatsApp sandbox, including optional Drive, test billing and billing receipt settings. It checks the executable and credential shapes offline. It does not authenticate a provider, run a scan, confirm a DNS record, send a message, or certify the deployment. Exit 1 stops that sandbox rollout. Exit 0 still requires the live sandbox steps and human approvals in the [client handover](CLIENT-HANDOVER.md). This check is separate from the local synthetic demonstration.

## Upgrade, restore and incident response

1. Stop all writers. Make a consistent copy of the SQLite database, journals, complete private case directory including the Drive ID journal, and matching key material. Keep a separate inventory of provider-side originals. Protect backups under the same access controls. Retain the previous release.
2. Validate a restore on a separate private machine with delivery and public access disabled. Verify SQLite integrity, foreign keys, representative document checksums, upload replay handling, membership and the link between each verified version and its case. Restore the matching keys without logging them.
3. Use the repository migration command. Confirm readiness, login, workspace selection, isolated upload, review and restart before routing traffic. Roll back by stopping writers and restoring the previous code, data and keys as a matched set. Reconcile any external handoffs before resuming.
4. For suspected exposure, isolate intake and delivery, revoke affected grants and provider tokens, and preserve audit and provider evidence under restricted access. Notify the designated incident owner. Review downloaded copies separately. Restore only after investigating the incident and validating access.
5. Before real applicants, obtain consultant approval of the versioned checklist, an appropriate Singapore privacy review, a signed-off access and retention schedule, a tested deletion process covering local, Drive and backup copies, and a named reviewer for provider reconciliation. Complete a licensed installation test and an uncoached consultant walkthrough.


### Local retention exercise

Choose the workspace and UTC cutoff from the approved retention schedule. Disable the immigration workspace and stop all application instances that can write to its database and private evidence directory. Point `DATABASE_URL` and `NEXUS_CASE_ROOT` at that installation. Preview the count with `node --import tsx scripts/immigration-retention.mjs --workspace WORKSPACE_ID --before YYYY-MM-DD`. Use the same command with `--apply` after checking the count. The exercise removes local originals and their case records, including grants, workflow jobs and pack approvals. Already downloaded files and backups require separate handling. Use the storage administrator's verified deletion process for Drive copies.

### Reproduce the separate Mac bundle

On an Intel Mac checkout of the reviewed commit, run `npm ci`, `npm ci --prefix desktop`, `npm run build` and `npm run desktop:prepare`. Package the app using the installed Electron version with `npm run desktop:demo:ksk:mac -- --config.electronDist="$PWD/node_modules/electron/dist"`. The bundle uses its own app identifier and default data directory. Run `npm run test:desktop-demo -- "dist/ksk/mac/Nexus KSK Workflow.app"` against it. Set `NEXUS_TEST_SCREENSHOTS` to an absolute output directory to save the native acceptance screenshots.

## ICA reference for an individual Employment Pass case

The review template covers a salaried Employment Pass holder applying alone with a foreign passport. It requests a recent photograph, a passport, a current employer letter and six months of payslips. The employer letter should be within three months of the application and address occupation, start date, and basic and gross monthly pay. Verify these details and distinct payslip months during consultant review. [ICA document checklist](https://www.ica.gov.sg/docs/ica/ica/ipses/pr-document-checklist.pdf)

Check applicable education, name change, birth and family records before approving a case-specific template. Use the official translation guidance for records in languages other than English. Apply the appropriate ICA route for a sponsored, dependant, overseas employment or self-employed case. [ICA permanent residence guidance](https://www.ica.gov.sg/information-and-e-services/citizenship-and-permanent-residence/permanent-residence)

`ICA-PR-EP-REVIEW.json` is an importable draft for consultant review. Confirm the current source, tailor the checklist, assign a new version if you edit it, and publish it through the workspace's template approval screen. The declaration in the draft is for the consultancy's intake. The applicant completes ICA's own declarations through the official application process.
