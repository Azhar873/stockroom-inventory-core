# Week 4 Submission Package

## Submission Links

| Item | Link or status | Owner / evidence |
|---|---|---|
| Source code | https://github.com/Azhar873/stockroom-inventory-core | Repository commit `7edd1f3` verified |
| Live frontend | https://stockroom-web-gxai.onrender.com | HTTP 200 verified |
| Live API | https://stockroom-api-onpg.onrender.com/api/health | HTTP 200 verified; `"success": true` |
| Demo video | [week4-staging-walkthrough.webm](file:///C:/Users/Dell/.copilot/session-state/3671c7bb-5e29-4aea-a060-3076af8060dc/week4-staging-walkthrough.webm) | 1.79 MB staging walkthrough recorded; script: [week4-staging-walkthrough.js](file:///C:/Users/Dell/.copilot/session-state/3671c7bb-5e29-4aea-a060-3076af8060dc/week4-staging-walkthrough.js) |
| Feedback video | Not submitted | Record the team feedback/session walkthrough |
| Project report | https://stockroom-web-gxai.onrender.com | Use [design-document.md](./design-document.md), [team-roles.md](./team-roles.md), [week-3.md](./week-3.md), and [week-4.md](./week-4.md) as source material |

## Submission Checklist

- [x] Source code repository is public and pushed.
- [x] Live frontend returns HTTP 200.
- [x] Live API health endpoint responds successfully.
- [x] Demo video is recorded.
- [ ] Demo video is submitted.
- [ ] Feedback video is recorded and submitted.
- [ ] Final report is exported and submitted.
- [ ] Client walkthrough starts and completes without blocked steps.
- [ ] Client contact confirms the walkthrough passed.

## Staging Walkthrough

1. Open the live frontend.
2. Register or sign in to a test organisation.
3. Confirm the database status is connected.
4. Create or open a test site.
5. Create or open a test item.
6. Create a purchase order for five units and receive three units.
7. Confirm the order shows three received and two outstanding.
8. Create and dispatch a transfer.
9. Record a partial receipt and confirm in-transit stock decreases.
10. Create a stock count with a difference, submit it, and approve the adjustment.
11. Create a stock count without a difference and confirm no approval or adjustment is required.
12. Open the ledger in two browser tabs and confirm a new movement updates both tabs.
13. CSV-import a test file and confirm the row report and idempotent re-upload.
14. Log in to a second organisation and confirm its ledger/items are isolated.

## Walkthrough Evidence

| Evidence | Status |
|---|---|
| Frontend availability | HTTP 200 |
| API health | HTTP 200, `"success": true` |
| Browser walkthrough recording | Recorded as `week4-staging-walkthrough.webm` |
| Feedback/response recording | Pending |
| Client confirmation | Pending |

## Submission Owners

| Item | Suggested owner |
|---|---|
| Source and live links | Ali Azhar |
| Demo video | Madhava Reddy |
| Feedback video | Vaibhav |
| Final report | Niku |
| Client walkthrough and confirmation | Team Lead / Ali Azhar |
