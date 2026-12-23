# Tender BOQ app: QC report

**Date:** 23 December 2026
**Scope:** all 9 screens, checked against the SRS

## Result

The code problems found are fixed. The app is ready for the 10 testers once the setup steps below are done.

The code fixes are on the development copy only. They must be published before testing starts.

## How it was tested

- Every screen was run with sample data, using correct and wrong inputs, on desktop and phone width.
- The full cycle was run from the screens on the real Dataverse: project, file, department, room, equipment, price, exchange rate, offer, evaluation, budget and reports. It used 39 temporary records, all deleted afterwards. Existing data was not changed.
- Each Tender role did its own work in the app, checked against the permissions that role really has in Dataverse.
- Saves were made to fail half way, then repeated.
- **Not tested:** the published app inside Power Apps with a real tester's account, and several people editing the same project at once.

## Setup steps before testing

1. Publish the app.
2. Give each tester one Tender role: Project Planner, Biomedical Engineer, Supply Chain Officer or Commercial Officer. Nobody has one yet.
3. Share the app with the testers.
4. Have one tester of each role open the app first. The permissions were tested, but not yet with a real user's account.
5. Add today's exchange rates in Price Master > Exchange Rates.

## Found and fixed

| # | Severity | Problem | Now |
|---|---|---|---|
| 1 | High | Lists stopped at 500 rows with no message, so a large project would show a budget that is too low. | All rows load. Checked with a 1,204-line project. |
| 2 | High | A project with no budget currency added USD and EGP together. | Lines show "No budget currency". Currency is required, and can be set in Project Setup if missing. |
| 3 | High | Any user could approve or reject a price. The SRS allows only Biomedical. | Only Biomedical Engineers, or an administrator with no Tender role. |
| 4 | High | When data failed to load, five screens looked empty, as if there were no projects. | The error shows on every screen. |
| 5 | Medium | A deactivated room did not appear under Inactive until the page was refreshed, so it could not be restored. | It appears at once. |
| 6 | Medium | In the Tender Summary, the rows did not add up to the total when the same manual item was priced in one room only. | Rows always match the total. |
| 7 | Medium | Renaming or restoring could create two rooms with the same name, or the same department twice. | Refused with a message. |
| 8 | Medium | Future dates were accepted. A price dated 2030 would be used in every budget until 2030. | Refused for prices, offers and CSV import. |
| 9 | Medium | Removing the End User from an evaluation was not saved. | Saved. |
| 10 | Low | An offer quantity such as 1.5 was accepted. | Whole numbers only. |
| 11 | Low | Reports listed room R10 before R2. | R2, then R10. |
| 12 | Low | Just after midnight, new prices and offers got yesterday's date. | Uses the local date. |
| 13 | Low | Required Qty accepted any size of number. | Limit of 100,000. |
| 14 | Blocker | The four Tender roles had no permission on any Tender table, so only administrators could use the app. | Each role can read everything and change only what its job needs (see below). |
| 15 | High | A price stored an FX rate without saying which currency it was for, so a USD to EGP rate was also used for a SAR project. | Rates are entered once, per pair of currencies, in Price Master > Exchange Rates. Budget uses the latest one. |
| 16 | High | If saving an evaluation failed half way, trying again created a second evaluation for the same offer. | It continues the first one. If another engineer has already approved the offer, their decision is kept. |
| 17 | High | If copying a project or department failed half way, an incomplete copy stayed in the plan and its name was taken. | The incomplete copy is made inactive and you can try again with the same name. |
| 18 | Medium | If changing the bed count failed half way, the room was saved but its quantities were not. | Saving again completes it. |
| 19 | Medium | File names with Arabic letters or symbols appeared as codes such as `%D8%B9`. | The real name shows. |
| 20 | Low | Offers with the same score were ranked by price without looking at the currency. | Compared through the exchange rates. An offer without a rate comes last. |
| 21 | Low | Manual lines and the equipment reference accepted any size of quantity. | Limit of 100,000. |

## What each role can change

| Role | Can change |
|---|---|
| Project Planner | Projects, departments, rooms, equipment lines, design files, MEP |
| Biomedical Engineer | Department Equipment Reference, Equipment Specs, MEP, prices and approvals, evaluations |
| Supply Chain Officer, Commercial Officer | Offers, exchange rates |

Every role can open every screen. If someone saves something outside their role, the app says they don't have permission. A Project Planner can also add new equipment to Equipment Specs from a manual line.

## Passed

- Required fields, bed count 0 to 300, duplicate project, department and equipment names, 10 MB file limit
- Arabic text in project, room and file names, and in Excel export
- Copy project, copy department, clear room, restore line, restore department
- Bed count change recalculates Per Bed lines
- Status Done freezes budget prices; Pending releases them
- Mandatory gate, N/A answers, final score, and an approved offer becoming a price once only
- Offer buttons by role, double click on Save (one record), save error messages

## Known limits to tell testers

- Changes made by another person appear only after a refresh. If two people edit the same item, the last save wins.
- A price in another currency shows "No FX rate" in Budget until a rate between the two currencies is added.
- Suppliers are typed as free text.
- A project marked Done can still be edited in the Workspace. Only its prices are frozen. The business should confirm this is wanted.

## Live data to clean up

- 13 of 14 projects have no Business Unit linked.
- 3 projects have no budget currency. Their Budget shows no total until it is set in Project Setup.
- Specs that look like test entries: `F`, `ll`, `Test`, `HHJJ`, `jkl`.
- 5 reference items are not linked to Equipment Specs.

## Tester checklist

Name every test project with your initials, for example "AB Test 1".

| # | Do this | Expected |
|---|---|---|
| 1 | Create a project with no name, then with a name that already exists | A clear message, nothing saved |
| 2 | Create a project with hospital and currency | It opens with a project code |
| 3 | Upload a PDF in Project Setup and open it | It opens in the app |
| 4 | Add a department, then the same one on the same floor | The second is refused |
| 5 | Add 3 rooms, one with 301 beds | 301 is refused, the rest save |
| 6 | Add equipment from Standard, then change the beds | Per Bed quantity follows the beds |
| 7 | Add a manual line for equipment that isn't in the list | You can add it to Equipment Specs from there |
| 8 | Deactivate a room, then restore it | It returns with its equipment |
| 9 | Add a Purchase Order price, then open Budget | The price is used at once |
| 10 | Add a Market Benchmark price | It waits for Biomedical approval |
| 11 | Submit an offer (Supply Chain or Commercial) | It is pending evaluation |
| 12 | Evaluate it with low gate scores (Biomedical) | Rejected; the other criteria stay locked |
| 13 | Evaluate another offer fully and approve it | Its price appears in Price Master and Budget |
| 14 | Add an exchange rate (Supply Chain or Commercial), then open the Budget of a project in another currency | The price is converted, and Price Source shows the rate |
| 15 | Export the Budget and the 3 reports | Excel totals match the screen |
| 16 | Refresh the page | Everything you saved is still there |

**When reporting a problem, include:** the screen, project name, steps, what you expected, what happened, and a screenshot.
