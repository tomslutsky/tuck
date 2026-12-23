# FamFin · A candidate domain model

[Project status](PROJECT.md) · [Product requirements](PRD.md) · [Conceptual model](CONCEPTUAL_MODEL.md)

**Working draft.** The conceptual model describes what matters to the family. This document asks what has to exist independently, how those things relate and what may change together. The names describe financial meaning. Storage, application boundaries and implementation remain open.

## 1. Start with one result

In the [May example](ux/ORDINARY_MONTH.md#when-a-statement-changes-a-saved-decision), the family wants to know whether the apartment deposit would take checking below its emergency floor. A useful answer needs all of the following qualifiers.

| Which question are we answering? | Example |
| --- | --- |
| Measure and unit | Checking balance in ILS after scheduled payments |
| Account and audience | Household checking, private review |
| Date being assessed | End of 3 June |
| Evidence and interpretations known when | 10 May or 21 May |
| What is assumed to happen | Stay, take A, or take A and pause investing from 12 June |
| What matters to the family | Maintain a ₪10,000 floor in this account |
| What the evidence supports | A forecast through 3 June. Later costs and affordability remain open. |

The original projection for A was ₪13,600. The revised projection for the same day is ₪8,900. Both are recoverable. If the family stays, only staying can later have an observed balance. Calling the revised projection an actual result would rewrite the family's history.

## 2. What exists independently

| Concept | Identity and relationships | Why it has a separate meaning |
| --- | --- | --- |
| Person, household and account | People own or share resources. Each account has a holder, currency and dates of coverage. A household view identifies its included accounts and people. | A person can own an asset, keep it private and exclude it from a goal. |
| Evidence | A dated statement, entry, estimate or user explanation supports one or more claims. Keep source, coverage, effective date, date learned and any conflict. | Two records may describe one event. One statement can support many events. |
| Interpretation | A specific claim about evidence, with author, scope, status and reason. Revisions retain the earlier interpretation and affected period. | A posted insurance charge is known before the family confirms which renewal it covers. |
| Expectation | A person's stated outlook or FamFin's own estimate of a future outcome. Keep whose view it is, when it was formed, the period and circumstances it concerns, and its basis and uncertainty where known. | Two people and FamFin may reasonably expect different outcomes under the same plan. Each can revise their view independently. |
| Financial event | A purchase, transfer, receipt or settlement with dated effects on accounts, expenses, income or obligations. Preserve original amounts and currencies. | A transfer can have two account effects and no expense. A purchase can create an expense without reducing checking that day. |
| Obligation and installment | An amount owed with one or more due amounts. A settlement can cover parts of several obligations. Record how much was applied to each. | A single bank debit can cover both a repair and one installment of a premium. |
| Resource and allocation | A dated balance or holding has an owner, value, accessibility and restrictions. An allocation identifies which portion covers a purpose during a period. | Reserving cash reduces the amount still available to allocate. It leaves bank cash unchanged. A shortfall stays visible. |
| Commitment and occurrence | A household intention names amount or rule, dates, purpose and flexibility. Individual expected occurrences may be fulfilled, missed, revised or still unknown. | An exceptional skipped transfer cannot cancel a standing commitment. Past activity alone cannot create one. |
| Goal and constraint | A desired outcome has a date or horizon, eligible resources and criteria. Each limit has a scope, source and degree of flexibility. | The emergency floor, ability to pay a debit and ability to fund a purchase are three different tests. |
| Life decision and financial effects | A choice can affect income, costs, assets, obligations or access to money. Each effect has its own timing, conditions and basis. Keep the reasons for considering the choice alongside it. | Childcare may start before a parent receives their first salary. Both can matter to several comparisons. |
| Plan and alternative | The plan brings together the choices and commitments the household has made so far. It can be incomplete. An alternative contains specific departures from a dated starting point, including their end dates where relevant. | A pause can belong only to A and expire automatically. Adopting a choice requires a separate decision with reasons and effective date. |
| Assessment and decision | An assessment preserves the question, evidence, interpretations, assumptions, calculation rules, alternatives, results and limits as understood then. A decision records the user's choice and may refer to that assessment. | A saved comparison can remain open indefinitely. A later assessment explains a changed result without replacing its predecessor. |

### One choice can have several financial effects

Suppose a parent is considering returning to work in September. The family values career continuity and time with their child. They can compare the financial consequences without putting a price on either reason.

| Effect in this fictional trial | Amount | What determines when it starts |
| --- | ---: | --- |
| Take-home pay | ₪10,000 monthly | First deposit at the end of the first working month |
| Childcare | ₪4,000 monthly | The place is reserved from 1 September even if work starts later |

Starting work in September adds ₪6,000 by month-end, but the family first needs ₪4,000 for childcare. Starting in October leaves September down ₪4,000 instead. Over those two months the first option adds ₪12,000 and the second adds ₪2,000. Both eventually add the same ₪6,000 per month.

**Check.** When the user tries a later start, move the pay linked to that start. Keep childcare on its agreed date. If its timing is unknown, show what either arrangement would change. When the same childcare place also appears in a rental comparison, count it once in the combined alternative. Neither trial changes the household's plan.

### Whose expectation is it?

Suppose someone intends to invest ₪5,000 next month, expects to manage ₪4,500 and asks FamFin to try ₪3,000. FamFin estimates ₪3,500 given the upcoming bills. The trial, the intention and the two expectations coexist. A historical average can inform a forecast but says little about whether the same circumstances will recur.

If the person points out that a recurring bill has ended, FamFin should reconsider its estimate. If the person simply asks for a calculation using ₪4,500, the result is conditional on their assumption. Running that calculation says nothing about whether FamFin agrees. Preserve the basis used for each saved answer.

**Check.** Next month, a verified ₪4,000 transfer is ₪1,000 below the intention, ₪500 below the person's expectation and ₪500 above FamFin's estimate. Compare against the forecasts as they stood at the time. The unchosen trial stays hypothetical.

## 3. Follow the insurance through time

| When | What changes | What must stay true |
| --- | --- | --- |
| 10 May | A July renewal is expected at ₪4,800. Checking has ₪1,600 earmarked for it. Save the rental comparison. | A planned renewal has no settled debit. The saved comparison uses what was known that day. |
| 16 and 18 May, learned on 20 May | Record insurance of ₪4,800 and a repair of ₪3,500 as May expenses. Four ₪1,200 installments and the repair are outstanding. | Repeating the statement changes nothing. The bank's earlier ₪12,000 debit remains separate. |
| Before confirmation | Suggest a match between the insurance and July renewal. Show the 2 June payment either way. | If the match is uncertain, show the consequences of each interpretation. Never count a speculative match as confirmed. |
| Match confirmed | Retire this cycle's expected July bill and catch-up schedule. Apply the earmarked ₪1,600 to the insurance and cover the remaining ₪3,200 plus the repair from unassigned cash. | The next annual cycle needs its own dates. The temporary catch-up ends. No money moved between accounts. |
| 2 June, once the debit is observed | Apply ₪1,200 to the insurance and ₪3,500 to the repair. Reduce checking by ₪4,700 and clear the same amount of obligations. | Three insurance installments remain. A statement of what is due establishes the forecast until evidence of payment arrives. |
| 3 June in A only | Tie up ₪8,000 as a refundable deposit. | Staying is unchanged. The deposit reduces accessible cash. A loss requires evidence of forfeiture. |

**A distinction that matters before confirmation.** Using the same ₪21,600 checking balance and ₪10,000 floor, the two purchases leave ₪3,300 after coverage if the insurance matches. A separate July renewal would retain the extra ₪1,600 earmark, leaving ₪1,700 at this point. The June bank debit is ₪4,700 in both cases. Uncertainty about the match limits the allocation answer while leaving the dated payment answer intact.

**Check a settlement in both directions.** Before the debit, ₪21,600 less ₪10,000 and ₪8,300 leaves ₪3,300. After it, ₪16,900 less ₪10,000 and ₪3,600 still leaves ₪3,300. Only the previously uncovered portion reduces unassigned cash when the obligation is recognized. Paying an already covered charge cannot reduce it again.

**A confirmed interpretation can later prove wrong.** [Reversing the insurance match](ARCHITECTURE_OPTIONS.md#a-correction-that-challenges-both-approaches) restores the separate renewal and its earmark. That affects allocations and future saving needs while leaving the recorded purchase and payment dates intact.

## 4. Rules for revisiting work

1. Keep the date something happened, the date it became known, the payment date and the date being assessed separate. A correction to past evidence and a new event must produce distinguishable explanations.
2. Group supporting records only when they describe the same event. Link related events through their amounts and purposes. A settlement fulfills an earlier obligation. It cannot erase the purchase.
3. Start a reassessment from the same question, horizon and option terms. Change shared facts first, then the selected option's terms. Show any horizon change separately. Identify interactions or unexplained differences when a clean split is impossible.
4. A changed result can prompt a review. It cannot change a goal, a commitment, a trial or the family's chosen plan. If new facts invalidate a trial assumption, show the conflict and let the user revise or retain it.
5. Connect each material result to the inputs that support it. Missing evidence limits only conclusions that depend on it. A known reserve breach can be shown even when longer-term affordability is unknown.

## 5. What the other two cases changed

### A result has an audience

In [partner review](ux/PARTNER_REVIEW.md), permission to discuss a listing says nothing about permission to reveal income. A private result plus a public number can disclose the private amount. Hiding individual fields after calculating the whole household answer fails this test.

Separate three ideas. **Ownership** identifies whose resource it is. **Eligibility** expresses whether the household is willing and able to use it for a goal. **Sharing approval** identifies the people, facts, derived results, permitted trials and purpose of a review. Each adult controls their own information. These choices can differ for the same holding.

The household can preview and approve a limited comparison. Every shared action, follow-up and assistant suggestion stays within that scope. When a result depends on a private assumption, recompute a narrower answer or say what the approved figures can establish. A dated copy preserves exactly the approved version. A later private correction cannot change the copy.

**Test.** In the June case, vary private pay while holding approved listing terms fixed. The private residual changes. The shared premium, wording and suggestion to verify tax must stay the same. A changed shared result would indicate a leak.

### An inverse answer has a limiting date

The [six-month break](ux/TIME_OFF.md) needs the same payments, alternatives and constraints as the rental case. It introduces a **question about one adjustable amount**. Record what may vary, what stays fixed, the date range, success criteria and any unknowns. A proposed answer must identify the limiting condition and pass the original forward calculation.

For a fixed cash schedule, check every due date. At each point, count receipts available by that point and compare cash with the required floor. Here the largest requirement occurs on 5 June. Five receipts must close an ₪18,000 gap. A sixth receipt later that month cannot help. An earlier shortfall before the first receipt would be impossible to fix by varying that receipt's amount.

**Test.** Keep six receipts of ₪3,000 but move only the last one from 25 June to 1 June. The minimum rises from ₪17,000 to ₪20,000 while closing cash remains ₪20,000. An answer based only on monthly totals fails. The timing change is an optional suggestion outside the original amount-only question.

## 6. What the assistant may do

| Situation | Initiative | Boundary |
| --- | --- | --- |
| A documented event arrives | Reflect supported dates and amounts once. Show coverage and reconcile matching evidence. | Keep uncertain matches open. Preview material reinterpretations before applying them. |
| An assumption may be wrong | Explain the proposed correction and identify which results would change. | Confirmation applies to the stated period and scope. An inferred pattern cannot change a commitment. |
| A conclusion changes | Explain the cause once where it matters. Surface opportunities and risks. | Distinguish the adopted plan from an open alternative. Do not present a hypothetical shortfall as a current one. |
| A better option exists | Offer a reversible trial and compare it against the same constraints. | Changing dates or sacrificing savings must be visible. Only the user can adopt a plan. |
| Someone asks in a shared review | Answer from the approved comparison and allow permitted variations. | Do not use the private explanation to steer the shared answer. |

The family's preferred degree of initiative can affect prominence and detail. It cannot change a calculation, consent or the scope of a trial.

## 7. Candidate design checks

These are behavioral tests for [architecture alternatives](ARCHITECTURE_OPTIONS.md). They cover selected high-risk interactions. Multi-currency grants, mortgage affordability, partial refunds and overlapping source coverage need further tests before implementation.

| Check | Observable failure |
| --- | --- |
| May · supply the same evidence in another order | A repeated debit, resurrected July bill, lost confirmation or unexplained difference in coverage |
| May · reopen the saved comparison | The ₪13,600 original projection disappears or the plan unexpectedly contains an ₪8,000 deposit |
| June · change only private evidence | An approved housing comparison reveals a different result or recommendation |
| June · fill a missing fact | The new tax bill replaces a saved trial, mutates a copy or silently fills missing card activity |
| Break · move one receipt | The computed minimum is unchanged or the sixth receipt appears twice |
| Break · ask through another route | Conversation and the directly edited comparison disagree on the limiting date or amount |
