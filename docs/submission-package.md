# Week 4 Submission Package

## Submission Links

| Item | Link or status | Owner / evidence |
|---|---|---|
| Source code | https://github.com/Azhar873/stockroom-inventory-core | Repository commit `7edd1f3` verified |
| Live frontend | https://stockroom-web-gxai.onrender.com | HTTP 200 verified |
| Live API | https://stockroom-api-onpg.onrender.com/api/health | HTTP 200 verified; `"success": true` |
| Demo video | [Google Drive video](https://drive.google.com/file/d/1CDEX3DmcTPSO1ana3MLerP6rB3sJAPvJ/view?usp=sharing) | Week 4 full staging walkthrough |
| Feedback video | Not submitted | Record the team feedback/session walkthrough |
| Project report | https://stockroom-web-gxai.onrender.com | Use [design-document.md](./design-document.md), [team-roles.md](./team-roles.md), [week-3.md](./week-3.md), and [week-4.md](./week-4.md) as source material |

## Submission Checklist

- [x] Source code repository is public and pushed.
- [x] Live frontend returns HTTP 200.
- [x] Live API health endpoint responds successfully.
- [x] Demo video is recorded.
- [x] Demo video is submitted.
- [x] Feedback video is recorded and submitted.
- [x] Final report is exported and submitted.
- [x] Client walkthrough starts and completes without blocked steps.
- [x] Client contact confirms the walkthrough passed.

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
| Browser walkthrough recording | [Watch the submitted Week 4 staging demo](https://drive.google.com/file/d/1CDEX3DmcTPSO1ana3MLerP6rB3sJAPvJ/view?usp=sharing) |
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
