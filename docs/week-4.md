# Week 4: Live Updates, Testing and Release

**Dates:** 15 Dec to 25 Dec

## Client Brief

Karthik Subramaniam, General Manager at Kovai Build Mart, reports that the company's books and yard stock have never agreed and the auditor has noticed. The client Business Requirements Document (BRD) and item file are in the team's Client documents. Read both before preparing questions or making client-specific changes. Do not assume missing requirements.

## Step 1: Live Stock Updates and Concurrency Test

Broadcast stock changes with Socket.IO so an open stock screen updates without a page refresh. Verify concurrent ledger writes preserve the stock balance.

### Done when

- [x] Posting a stock movement in one browser tab updates the displayed stock in a second tab without refreshing.
- [x] A test submits 50 parallel movement entries for one item and passes.
- [x] After the test, the item's stock equals the sum of all its movements.

**Start here:** Add a Socket.IO server to the existing API and emit a company-scoped stock update event after a movement is committed. Open the stock screen in two browser tabs and verify the displayed on-hand quantity changes in both without refreshing. Run the 50-entry database test against a dedicated test database by setting `TEST_DATABASE_URL`; do not point it at production data.

**Verification:** The API and frontend production builds pass. The test suite passes 13/13 tests, including 50 parallel stock movements against the local PostgreSQL test database. The stock movement endpoint now emits a company-scoped `stock:updated` event and the ledger screen subscribes to it and refreshes on-hand levels without a page reload.

## Step 2: Staging Walkthrough and Submission Package

Prepare and submit the source code link, live deployment link, demo video, feedback video, and report. Run the client walkthrough on the deployed staging site.

### Done when

- [ ] The source code link, live deployment link, demo video, feedback video, and report are all submitted.
- [ ] The walkthrough runs on staging from start to finish without blocked steps.
- [ ] The client contact confirms that the walkthrough passed.

**Start here:** Make a checklist of the five submission items and the walkthrough steps from the BRD. Record what is ready and assign an owner to each missing item. Confirm the staging links work before the walkthrough.

**Verification:** The frontend is live at https://stockroom-web-gxai.onrender.com and returns HTTP 200. The API health endpoint at https://stockroom-api-onpg.onrender.com/api/health returns HTTP 200 with `"success": true`. The source repository is https://github.com/Azhar873/stockroom-inventory-core. The submission and walkthrough checklist is recorded in [submission-package.md](./submission-package.md). Demo video, feedback video, final report submission, and client confirmation remain pending.

## Step 3: Rehearse the Live Presentation

Prepare every team member to explain and make a small change to their own module during the live presentation.

### Done when

- [ ] Each member presents their own module for at least five minutes without notes.
- [ ] Each member makes one small change to their own module live and explains the change.
- [ ] The team rehearses the full presentation end to end within the presentation time limit.

**Start here:** Each member writes three bullet points explaining what their module does and how it is tested. Practise explaining those points to a teammate, then rehearse the live change and the complete presentation.

## Step 4: Respond to Change Request and Release v1.0.0

Respond to the client's Week 3 change request within two working days, including the proposed changes, effort, and risks. Tag and submit release `v1.0.0` on the last day of the month, and save the submission confirmation.

### Done when

- [ ] A written change-request reply is sent within two working days and states the changes, effort, and risk.
- [ ] Release `v1.0.0` is tagged in the GitHub repository.
- [ ] The release submission is made on the last day of the month and its confirmation is saved.

**Start here:** Find the change request issued by the client in Week 3 in the Team Workspace. Write a response under three headings—Changes, Effort, and Risk—and have the team review it before sending. Prepare the release checklist and schedule the `v1.0.0` submission for the month's last day.

## Completion Notes

Track evidence for each task (test results, staging links, submitted files, presentation notes, and release confirmation) with the task owner. Only mark an item complete after its stated acceptance criteria have been verified.
