# Nexus Workforce · Singapore case review

**Release decision — ready for supervised evaluation with fictional records only. Live applicant use is blocked.**

This version prepares a consultant review pack for an individual Employment Pass holder. It has no connection to ICA or Singpass. It does not determine eligibility, certify documents, or submit applications. The three example items are a training checklist. A qualified consultant must validate the requirements for actual use.

## Double-click on the evaluation Mac

Open **Nexus Singapore Demo.app**. On first launch it prepares a private sample database and opens Meridian Advisory automatically. Choose **How to try a sample case** for the walkthrough inside the app. Close the main window or use **⌘Q** to quit. Reopen the same app to resume. Use **View → Case overview** to return to the case list. The applicant upload opens in a separate window with no consultant session.

The supplied evaluation build targets Intel macOS. It is unsigned and has no Apple notarization. A different Mac can block the app. Ask the release owner for a signed build before external distribution. No terminal, external Node installation, payment, AI key or personal documents are needed for this demo. The licensed **NEXUS AI OS.app** has its own activation and first-run setup. Its immigration module is off by default.

The native demo stores its data under `~/Library/Application Support/Nexus Singapore Demo/evaluation`. Keep this directory private and separate from any operational system. The browser demo and native demo use separate data stores. Closing the app stops local access. A link may need to be reissued after a port change.

## Browser alternative for the implementation team

On the prepared demonstration computer, open the address shown by the launcher and select **Sign in to synthetic demo**. If the server has stopped, open a terminal in the project folder and run `npm run demo:built`. The usual address is [the local demo](http://127.0.0.1:3000/demo). Only that computer can open its upload links.

On a fresh computer, the implementation team should install the locked dependencies, generate Prisma, build, and prepare the runtime first. See [the setup guide](../../README.md). Keep the synthetic installation separate from any operational database. Only use the sample files in the upload menu.

## Acceptance walkthrough

Use [the detailed walkthrough](RUNBOOK.md#walk-through-demo-001) for filenames and expected figures. On a first visit, **Start with a sample applicant** fills the form for review. On a returning installation choose an unused fictional reference.

| What to do | What to check |
| --- | --- |
| Create an individual EP case and confirm the checklist | Three items are missing and zero are verified. Family cases and other routes are unavailable. |
| Choose Open upload page, or use a private browser window on the same computer | The upload page has no case history or consultant notes. Send the example passport and employment letter. |
| Draft a reminder for the remaining item | Only the payslip appears. Leave the message unapproved. |
| Send the original sample payslip | The draft is cancelled. Follow the two citations to the different salary figures. |
| Send the corrected payslip and record a decision | Both versions are retained. Verify the three current documents individually. |
| Open Ready for review and export | Inspect the index, draft notes and evidence details. The pack links to private originals. Open the employment letter page 2 citation while signed in. |
| Replace a verified passport with the supplied different-name sample | The case leaves Ready for review and the old server download is withdrawn. Files already downloaded remain on the computer. |
| Approve a separate reminder for the test inbox | Exactly one local receipt appears. No applicant is contacted. |

**All workspaces** opens a keyboard-accessible grid. On wider screens **3D view** is optional. An unsupported graphics device returns to the grid. Use the operating system’s reduced motion setting to limit motion. The demo preserves data on restart. Sign out when finished and remove downloaded test packs according to the evaluation plan.

## Before any live use

| Owner | Evidence required before release |
| --- | --- |
| Consultancy lead | Complete an uncoached walkthrough. Approve the document list, applicability, sources, review decisions and escalation process. |
| Privacy and operations leads | Approve access, retention, deletion, provider processing, incident response and handling of downloaded copies. Demonstrate a restore and a deletion exercise with test data. |
| Hosting administrator | Select one authority. For hosted access, provision approved HTTPS, protected volumes and database, independent secrets, identity, malware scanning, and monitoring. Exercise membership and session revocation. |
| Messaging owner | Approve test recipient, template and webhook. Prove handling of duplicates, failures and uncertain acceptance in the sandbox. A production delivery adapter and separate approval are still required for live messaging. |
| Release engineer | Resolve outstanding lint failures, verify all target operating systems and representative hardware, and complete signing and a licensed installation if desktop delivery is selected. Record the exact approved release and recovery point. |

See [engineering test results](IMPLEMENTATION-STATUS.md) for what was measured and [the operating guide](RUNBOOK.md) for upgrade, backup and rollback. Keep real passports, applicant data, service credentials and private upload links out of support requests.
