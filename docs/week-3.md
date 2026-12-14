# Week 3: Receiving, Transfers and Counts

**Dates:** 8 Dec to 14 Dec

## Step 1: Receiving Against a Purchase Order

Allow partial receipts against a purchase order, and reject any receipt that would exceed the ordered quantity.

### Done when

- [ ] Receiving 3 of 5 ordered units saves successfully and shows 2 units still open on the order.
- [ ] A receipt that would take the total above the ordered quantity returns an API error.
- [ ] A test covers both a partial receipt and an over-receipt attempt.

**Start here:** Review the purchase-order section of the BRD and write down the rule for partial receipts. Then create a purchase-order table in Prisma with ordered-quantity and received-quantity fields.

## Step 2: Two-Step Stock Transfers

Transfers move through dispatched and received states. Show stock in transit while dispatched, and reject invalid state changes through the API.

### Done when

- [ ] A transfer moves from dispatched to received, and stock in transit decreases by the same amount.
- [ ] Trying to receive a transfer that was never dispatched returns an API error.
- [ ] Stock in transit is shown on screen or in an API response while the transfer is dispatched.

**Start here:** Write down the allowed transfer states: draft, dispatched, and received. Then add a status field to the transfer table in Prisma with those three values.

## Step 3: Stock Counts and Approval

Record counted quantities. Differences must wait for approval and only become stock adjustments after approval.

### Done when

- [ ] A count with a difference creates a pending record and does not move stock yet.
- [ ] Approving the count creates an adjustment movement in the ledger.
- [ ] A count with no difference completes without approval or an adjustment.

**Implemented:** Counts capture system quantity when created. Variance counts are submitted for approval without changing stock; approval posts the difference against that captured quantity. Counts without a variance are completed immediately and create no adjustment.

## Step 4: Company Data Isolation and Client-Specific BRD Requirements

Prove with an automated test that a user cannot read another company's stock, and verify each client-specific BRD requirement.

### Done when

- [x] The automated test creates stock for two companies and runs as an authenticated user from one company.
- [x] That user's request for the other company's stock returns no data or an access error, and the test passes.
- [ ] Each client-specific BRD requirement is checked off against a test or screen.

**Verification:** `api/src/ledger.company-isolation.test.ts` seeds two companies, each with an item and stock movement, then requests the ledger using Company A's authenticated context while also supplying Company B's ID as an untrusted query parameter. Only Company A's stock is returned. The repository does not contain the client-specific BRD, so its additional requirements still need that source document for verification.
