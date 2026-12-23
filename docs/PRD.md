# FamFin v1 · Household finance and decisions

**Product requirements for the first personal release**

[PRODUCT.md](PRODUCT.md) sets the direction and financial rules. The [conceptual model](CONCEPTUAL_MODEL.md) describes the broader product. The [household questions](HOUSEHOLD_QUESTIONS.md) are real situations to test against. This document defines what v1 must do. All worked figures are examples, never defaults for the family.

## 1. The release decision

**The family should be able to understand its finances, try a consequential change and come back weeks later without starting over.**

Today, a question about rent can lead to bank screenshots, a payslip, employee shares and an earlier home purchase analysis. The investigation is useful. The next apartment exposes the problem. Which salary did we use? Did we count the investment transfer as spending? How much did the new apartment change the answer?

FamFin keeps the evidence, the household's interpretation and the work of exploring a decision available across conversations. The family can stop after a factual answer, leave a comparison open or adopt a plan. Each visit should make the next question easier.

### Who it serves

One adult maintains the financial picture of a household in Israel. Both adults need to understand the consequences of a decision, question an assumption and weigh different priorities. They can review options together without granting independent access to private records. Financial access is read-only. No trial, recommendation or adopted plan moves money.

### Three questions v1 must answer well

1. **What is actually happening with our money?** Establish take-home income, spending patterns, cash movements, investments, short-term savings and the amount still unassigned. Explain disagreements between them.
2. **What would we give up or gain by moving?** Compare real listings with staying, including the timing of cash needs, savings commitments, quality of life and exposure to uncertainty.
3. **What does that mean for buying a home?** Project the funding date and gap, check the family's monthly payment limit, then work backward from a desired date to a housing cost or contribution that fits.

The release supports other questions using the same records and assumptions. A user can ask what groceries cost last month or try a period without salary without creating a rental comparison.

## 2. How the family uses FamFin

### Ways to begin

Understanding the household is a complete reason to use FamFin. Someone with no particular question can explore income, spending, cash commitments, savings, holdings and progress toward goals. With no records yet, explain what each view can show and let them start with one estimate or record. Leave unknown amounts visibly unknown.

Someone with statements in hand can begin by bringing them in. Show which accounts and dates they cover, what can already be explained and where the picture is incomplete. Someone with a question can start there and supply evidence as it becomes useful. People can move between these activities without choosing a mode, repeating information, adopting a goal or starting a chat.

### One household, three ways to work

| Where the user works | What the user can do |
| --- | --- |
| **Household overview** | Open the product without asking a question. See what's coming in, what's going out, which cash is spoken for, the next tight point, progress toward the home and any earlier conclusion worth reviewing. Inspect a figure or correct its meaning. |
| **Saved comparisons** | Find an open question by subject, see the plan and alternatives side by side, change assumptions directly and see the consequences. Check which household figures the comparison used and what has changed since. |
| **Conversation** | Start with an imprecise question or ask about a selected result. Investigate evidence, challenge a conclusion, try changes and return to the comparison. The user can leave the conversation without losing the work. |

Every route shows the same result for the same evidence, dates and assumptions. Preserve the selected period, alternative and household scope when moving between them. Clearly identify an earlier answer that no longer describes the current comparison.

### The rental journey

| Moment | Expected experience |
| --- | --- |
| “Are the apartments we like too expensive?” | Start with estimates. Compare known housing costs immediately. Identify the missing input most likely to change the conclusion. No full inventory or setup questionnaire is required. |
| “Wait, is my take-home salary after employee share purchases?” | Inspect the payslip and deposit. Preview a correction, including the periods and open analyses it affects. Return to the same comparison. |
| “Try the new place with lower municipal tax.” | Add a listing. Edit its terms directly. See the cash low, recurring difference and change in the home date. A missing tax amount stays unknown unless the family supplies an estimate or range. |
| “Could several smaller changes make this work?” | Compare a later move, temporarily reduced investments and a combination. Protect any contribution the family has marked as fixed. Explain what each change buys and costs. |
| “What rent keeps the home date within reach?” | Hold the date and other commitments fixed. Show the limiting cost and how the result changes under different assumptions. |
| “Let's look at it together.” | Review a few relevant choices in Hebrew. Either adult can try a change without adopting it. Compare financial effects alongside neighborhood, time together and other reasons for moving. |
| A new listing appears weeks later | Open the saved question directly. Review updated evidence and enter only the new listing terms. See whether the change in outlook came from the household, the listing or both. |

## 3. Establish a household picture people can trust

### FR-01 · Start rough and improve the evidence

A remembered estimate can support a conditional answer. FamFin must also help establish the figures the user does not know. The household can supply real bank and card activity, a payslip, a brokerage balance or holdings report, and employee grant information. Statements, screenshots, documents, conversation and dated totals are practical examples. The household should never need to calculate its own typical spending before asking for help.

Show the source, owner where shared, effective date or period, currency and meaning of each material input. Distinguish observed records, user estimates, inferred interpretations, adopted intentions, trial assumptions and unknowns. Show the evidence beside any material interpretation awaiting confirmation. A cropped image can confirm one transfer without proving a whole month's spending.

Different sources can cover different periods. At the point of use, say how that affects the answer. An older balance might support comparing recurring rents while leaving moving-day cash unresolved. A missing investment valuation need not block a grocery total. Offer the smallest useful next check.

### FR-02 · Keep continuity as information improves

The family keeps one history of each account, payment, recurring arrangement and goal as the way information arrives evolves. Preserve earlier interpretations, allocations, scenarios and decisions. More automatic updates should reduce the work of keeping that picture current. No particular provider or connection method defines the release.

- Identify overlap and count activity once. Compare opening cash plus inflows less outflows with closing cash. Show unexplained differences, uncovered dates and ambiguous matches. Two similar purchases can both be genuine.
- When new evidence replaces an estimate or contradicts an earlier interpretation, show the old and new figures, affected dates and consequences before applying a material correction. Keep the original assessment inspectable.
- Support mixed coverage and gaps. If one source stops updating, show where its coverage ends and let the household fill the gap another way. Missing activity never means zero.
- Reuse confirmed interpretations where the account, period and meaning still match. Ask about changes that affect a decision. A missed transfer may be a temporary exception, a new intention or missing evidence.

### FR-03 · Explain spending without requiring bookkeeping

Automatically identify likely income, transfers, recurring bills, card settlements and everyday spending categories. Let the user inspect by period, merchant, category and household member where shared. Answer questions about typical grocery costs, unusual months, rising expenses and related purchases across categories. Show supporting activity and unresolved amounts. Leave uncertain items visible without requiring the user to classify every purchase.

Compare like periods and distinguish routine spending, predictable costs paid less often, and exceptional events. Show the actual expense in its period, the estimated typical cost and the reason for excluding or adjusting an item in a forecast. If annual history is incomplete, identify missing likely costs and invite an estimate. An expensive month alone does not establish a trend.

Let the user correct a transaction once and choose whether the correction also applies to similar entries. Preview material effects and allow undo. Restrict routine review to issues that could change the answer, including a material total made up of small uncertain items.

### FR-04 · Keep money movements distinct

| Situation | Required treatment |
| --- | --- |
| Salary and employee share purchase plan (ESPP) | Compare the payslip's take-home amount with the deposit. Separate recurring net pay, one-off amounts and payroll deductions. Never deduct ESPP twice. Where records permit, match contributions to shares purchased and any refund. Never count the same money as both accumulated contributions and resulting shares. Flag unresolved differences. |
| Card purchases and installments | Recognize consumption once. Keep the outstanding obligation and remaining due dates visible. Match settlement to the bank debit. A statement total and its purchases cannot both count as spending. |
| Missing card detail | Show the known bank debit as cash paid with unknown purchase detail. It cannot establish the purchase month, categories, unbilled activity or future installments. When detail arrives, reconcile only that card and period. |
| Transfers, fees and debt | Moving money between owned accounts changes available balances. A ₪5,000 investment transfer creates no household expense or income. Loan principal reduces cash and debt together. Interest and fees are expenses. |
| Refunds, reimbursements and deposits | Distinguish an expected credit from a received one. Keep purchase and credit dates. A refundable rental deposit ties up cash until returned. Only forfeiture is a loss. |

### FR-05 · Explain savings, holdings and compensation

For a period, show **income less expenses**, **net contributions to each purpose** and **change in checking cash** separately. Explain how transfers, payment timing, debt and other movements connect them. Show what accumulated beyond investment contributions. Ask where future surplus should go. Unassigned cash does not automatically advance the home goal.

Show dated assets less liabilities, accessible amounts, restrictions, ownership, intended use and coverage gaps. Retain original currency, conversion rate and valuation date. For comparable snapshots distinguish known contributions and withdrawals, supported currency effects, corrections and remaining change. Do not infer investment returns from two balances. Mark mixed-date totals where the mismatch matters.

For employee shares, distinguish the initial grant and awarded refreshes by vesting date. Show expected compensation over a selected period separately from current holdings and spendable proceeds. Distinguish unvested, vested, sellable and sold shares. Exclude unvested awards from current wealth. Replace sold shares with proceeds. Show gross value, withholding, estimated net proceeds, access dates and any uncertainty about taxes or restrictions. Discretionary future grants require an explicit assumption.

## 4. Cash flow and short-term savings

### FR-06 · Show what cash is available for

The everyday question is “What does our money still need to cover?” Start with dated cash available for payments. Explain the amounts needed for outstanding commitments, the chosen emergency reserve and upcoming periodic expenses. Show the remaining unassigned amount or the gap. Each shekel can cover only one need at a time.

Distinguish cash in the bank, money available for a new purpose today and projected room through a stated date after expected everyday needs. Show what groceries, transport and other everyday spending are assumed to cost. A user can change that estimate without creating category limits.

Project the next 60–90 days, showing the exact horizon. Follow dated income, regular and exceptional bills, installment payments, planned contributions, transfers and any return of tied-up cash. Show the first expected breach of the household's reserve, the lowest bank balance and the tightest margin after commitments. Distinguish a reserve breach from inability to cover a debit. Check the paying account where known. Never presume a transfer or favorable same-day order to avoid a shortage.

With monthly totals alone, give month-level results. Withhold precise daily claims until coverage and timing support them. Name any major obligations beyond the checked window. If a move falls outside it, separately assess the move period under stated assumptions or mark that cash test unresolved.

### FR-07 · Prepare for periodic expenses without monthly bookkeeping

A short-term saving is money earmarked for a known purpose, such as an annual insurance premium. It is distinct from the emergency reserve, long-term investing and protected child savings. The family can keep this money in checking.

1. **Identify the need.** Suggest a periodic expense from history or let the family describe it. Confirm the expected amount or range, due date or window, recurrence and any starting amount already earmarked. Link past bills to the plan so they do not also inflate everyday spending estimates.
2. **Show the pace.** Show average monthly cost, amount due, gap and amount needed per remaining payday. If no payday remains, show the immediate shortfall. Carry the plan across month boundaries and include it even when the bill lies beyond the cash forecast.
3. **Check coverage.** Under the agreed schedule, show what should be reserved by today and how much current cash can cover after other commitments and the emergency reserve. Do not require monthly confirmations for money held in place. Distinguish calculated coverage from a transfer that actually happened. If cash falls short, show the combined deficit and affected purposes. Respect stated priorities or ask which commitment can flex. Never silently choose one.
4. **Pay once.** Earmarking reduces unassigned cash without reducing bank cash. When the bill is committed, replace the matching earmark with the covered obligation. On settlement, reduce bank cash and clear the corresponding obligation together. Keep unpaid installments covered. Never subtract both a reserve and the bill it covers.
5. **Start the next cycle.** Recalculate after an amount, date or coverage change. Show the effect of any shortage or surplus. Let the household decide what to do with excess funds. End temporary catch-up amounts when the target is met. Use the next cycle's dates and expected cost in longer projections.

The same allocation applies in every comparison. Cash needed for an annual bill cannot simultaneously cover a moving deposit or a down payment. The user can try changing a commitment and see the resulting gap.

### Worked example · Three amounts for one bill

A ₪3,600 annual renewal averages ₪300 per month. With ₪900 already covered and six paydays left, the family needs ₪450 per payday. If the next payday passes with only ₪900 still covered, the remaining five require ₪540 each. After renewal, twelve equal contributions for the same annual amount would be ₪300 each.

If the fully covered purchase is paid in four equal card installments, the ₪3,600 becomes a covered card obligation. After the first ₪900 settles, ₪2,700 remains committed. No extra money becomes available simply because the merchant split the charge. Provision for the next renewal is a separate need.

## 5. Explore choices and make decisions

### FR-08 · Compare real alternatives on equal terms

Create, name, edit, duplicate, save and reopen comparisons independently of chat. Start alternatives from the same dated household position. Display differences and unresolved assumptions. A user can change one term, combine several changes, remove a change or undo a trial. Shared changes count once. Surface incompatible choices, such as keeping and selling the same holding.

For a rental, compare staying with multiple listings. Include renewal assumptions for staying, rent, municipal tax amount and cadence, start date, overlap, deposit, refund timing, moving costs and fees. Identify which amounts are unknown. Include the reasons for considering each alternative, such as neighborhood, commute, family time and the cost or difficulty of changing course.

Present the consequences in this order.

1. **Can we cover the move and the bills afterward?** Separate one-time losses from temporarily unavailable money. Show the cash low, date or interval, reserve margin and any earlier breach.
2. **What changes each month?** Show typical housing cost and its share of stated take-home income, cash after spending and commitments, and any temporary catch-up period. Distinguish adopted investments from a proposed child contribution.
3. **What happens to the home plan?** Show funding date, gap at the same target date, payment fit and ability to continue saving after purchase.
4. **What could change the conclusion?** Show the influential assumptions and the effects of removing or combining them. Explain which outcomes stay unchanged and why.

### FR-09 · Project home funding and test ownership costs

Support one detailed funding target per comparison alongside multiple competing commitments. Let the household compare a target across several horizons, including three, four, five and seven years. State the price, assumed borrowing, transaction costs, eligible resources, planned contributions and any assumed changes in prices, investment values or exchange rates.

- Calculate cash needed from the purchase price less assumed borrowing plus cash costs. Show eligible funds after preserving the reserve, upcoming obligations and excluded resources. Show the first funded month or the remaining gap at the horizon. Identify any contribution that cannot be covered as planned.
- Show the borrowing implied by available funds. Separately compare a household-supplied monthly payment estimate for the assumed loan with the household's own limit. Replace rent with relevant ownership costs and show the amount remaining after existing commitments. If the payment or essential costs are missing, leave the affected test unresolved. Never imply lender approval.
- Start with savings alone. Let the user explicitly include eligible investments or estimated net proceeds available on particular dates. Keep restricted funds and the child's designated savings separate unless the household explicitly changes its commitment. Avoid counting assets and proceeds together.

### FR-10 · Test uncertainty and work backward

Test dated changes to income, recurring costs, one-time expenses, eligibility and contributions. Support a temporary investment reduction with a resumption date, a second net salary with childcare on a separate start date, and changes in predictable family costs. Apply the same conditions to each alternative being compared.

Test a weaker dollar, a change in employer stock and a salary interruption independently and together. Identify which grants rely on continued employment. If treatment on departure is unknown, show the dependency and a case excluding uncertain proceeds. Separate a change in existing wealth from a change in future income. A scenario carries no probability.

For an inverse question, let the user choose one amount to vary, such as rent or monthly home contributions. Hold the other assumptions and chosen limits fixed. Show the threshold, the binding constraint and what is sacrificed. Run the result forward to check it against cash timing, reserves, competing commitments and the target. A funding-only answer must say which tests remain unresolved. If the target is infeasible, quantify the remaining gap where possible. Never treat an uncertain market gain as an action the household controls.

### Worked example · Does the move materially delay the home?

Use the simplified assumptions in [PRODUCT.md](PRODUCT.md). Income is stable, returns are zero, the move is on day one and the household directs all remaining surplus to the home. The example uses average monthly housing costs for funding and excludes deposits and overlap.

| Measure | Stay | Move |
| --- | ---: | ---: |
| Rent | ₪6,700 | ₪8,500 |
| Municipal tax every two months | ₪2,200 | ₪1,200 |
| Average monthly housing cost | ₪7,800 | ₪9,100 |
| One-time moving cost | ₪0 | ₪6,000 |
| Monthly amount for home | ₪4,000 | ₪2,700 |
| Added toward home after one year, net of move | ₪48,000 | ₪26,400 |
| First month closing a ₪120,000 gap | 30 | 47 |

**Forward.** Moving leaves ₪21,600 less after a year. A ₪2,000 repair that would affect both paths leaves the difference unchanged but puts each path ₪2,000 behind its own forecast. Only the chosen path can have observed results.

**Inverse.** To close the gap in 48 months after paying ₪6,000 to move, the family needs ₪2,625 per month. Under the same assumptions the new rent could rise by ₪75 to ₪8,575. This is a funding threshold only. Actual bill dates determine liquidity, and ownership still needs a separate payment check.

## 6. Conversation, sharing and continuity

### FR-11 · Reason independently and keep the user in control

Answer the immediate question first. For a simple lookup, give the figure, period and any important limitation. For consequential choices, investigate dependencies, challenge assumptions in either direction, offer plausible alternatives the user has not named and identify the missing fact most likely to change the result. A better place to raise a child may justify spending more. Do not rank options by wealth alone.

Keep the visible answer proportionate to the question. Present the most consequential alternatives first, with deeper reasoning available. Respect explicit preferences for brevity, depth, tone, challenge and recommendations. Distinguish hard limits, strong preferences and temporary exceptions from financial patterns inferred from records. A recurring transfer suggests what usually happens. Only the household can say how flexible it is. Explain and allow correction of any assumption used. Do not infer permission or household agreement from behavior.

When challenged, recheck the evidence using consistent criteria. Maintain a supported conclusion. When it changes, state which fact, preference or assumption changed it. A desire for reassurance never hides a material risk.

### FR-12 · Make every change visible and every result inspectable

Conversation and direct edits have the same meaning. Identify the selected figure, period, alternative and consequences. A conversational trial appears as a visible, reversible change. A direct edit carries into the next answer. The user can follow a result to its arithmetic, sources, dates, units, exclusions and assumptions. Repeating the same calculation with the same inputs must reproduce the result. Distinguish a calculation from a judgment.

| User intent | What the product does |
| --- | --- |
| “Try investing less for six months.” | Add a dated trial to the selected alternative. Show the difference and offer undo. |
| “That transfer was an investment, not spending.” | Preview the interpretation change, period and affected results. Apply a confirmed correction wherever it matches. Preserve earlier assessments. |
| “We missed a transfer last month.” | Record the exception. Keep the standing plan unless the household changes it. |
| “We've decided to reduce contributions from March.” | Show the proposed plan changes and their consequences. Require explicit adoption. Record the date, reason, alternatives and expected outcome. |

Clarify ambiguous intent when it matters. Saving a trial, showing it to a partner or discussing it favorably cannot adopt it. A decision records intent. Later evidence establishes what actually happened.

### FR-13 · Review together and share selectively

Use Hebrew and right-to-left reading throughout. Keep dates, currencies and negative signs unambiguous. Label uncertainty in words. The household can preview exactly what will be visible before reviewing or sharing.

- **Together on one device.** Start from agreed figures and priorities. Hide private notes, chat and source details. Either adult can vary the permitted assumptions in a temporary comparison. Leaving the review preserves the adopted plan.
- **A dated copy.** Choose the alternatives and explanation to share. Include the period, main trade-off, material risk and what would change the answer. Later private edits cannot alter the copy. Sharing requires an explicit user action.

Use only information approved for the shared view. Each adult decides which of their figures and details may be included. Omit any breakdown that would reveal private figures by subtraction. If the conclusion itself would disclose private information, withhold it or recompute it using approved information and show the coverage limit. Keep the same protections when changing assumptions together.

An example of a concise explanation for the worked comparison follows.

> בדירה החדשה נשלם בממוצע עוד 1,300 ₪ בחודש על שכר דירה וארנונה. יחד עם עלות המעבר, יישארו לנו אחרי שנה 21,600 ₪ פחות לרכישת בית. עדיין צריך לבדוק אם נוכל לשלם את הפיקדון לפני שנקבל את הקודם בחזרה.

### FR-14 · Return to an open question or a past decision

On the next visit or after a material update, identify decisions worth revisiting. Surface both risks and opportunities. Explain what changed and why it matters. Combine related changes and avoid repeating an acknowledged issue without new evidence. Leave irrelevant comparisons alone.

Keep the original evidence, definitions, assumptions, alternatives, conclusion and reasons available. Show which newer facts could affect a saved analysis. Let the user reassess it without silently rewriting it. Compare observed results, the original forecast and the latest estimate for the same dates. Distinguish corrections, actual events, changed choices, changed assumptions and any unexplained remainder. Show a horizon change separately.

**Second-visit example.** A salary estimate deducted ₪600 for ESPP twice. Another listing costs ₪400 more each month. Hold everything else fixed.

| Question | Monthly cash left | Explanation |
| --- | ---: | --- |
| What did we conclude about A then? | ₪2,000 | Original result, now marked as using an incorrect salary figure |
| What would A leave on corrected pay? | ₪2,600 | Correcting the deduction adds ₪600 to the estimate. No raise occurred. |
| What would B leave on that same pay? | ₪2,200 | B costs ₪400 more than A today. |

B appears ₪200 better than the old answer despite costing more. The user should be able to explain both effects without finding the old chat. Carry the salary correction to the relevant home analysis. Keep each apartment's own terms separate.

## 7. Delivery milestones and user acceptance

Each milestone should be useful on its own. All four belong to v1. The checks below describe expected behavior, not completed validation.

### M1 · Understand the household today

**US-01 · Establish take-home income and spending.** As the person maintaining the figures, I want to bring real evidence to a rough question so I can trust the answer. Covers FR-01–04.

- [ ] I can start with estimates, inspect a payslip beside a deposit and resolve whether ESPP was already deducted. One unresolved figure does not block unrelated answers.
- [ ] Repeating or overlapping bank and card records leaves each event counted once. With one card missing, I see what is known about cash paid and what remains unknown about purchases.
- [ ] A ₪5,000 investment transfer reduces checking without raising spending. I can explain cash accumulated beyond that transfer.

**US-02 · Understand an expensive month.** As a user, I want to investigate grocery spending and unusual costs without maintaining category limits. Covers FR-02–05.

- [ ] I can see a category estimate, inspect its purchases and correct an error. A later update from another source preserves the correction and introduces no duplicate.
- [ ] I can distinguish a periodic premium from an exceptional repair and from a settlement of earlier purchases. Each appears once in the relevant calculation.
- [ ] Two portfolio balances with incomplete activity leave an explicit unexplained change. A gain in an excluded holding leaves home eligibility unchanged.

### M2 · Plan cash and upcoming expenses

**US-03 · Know whether we can cover the next bill.** As a user, I want to see the tightest point even when the month ends well. Covers FR-06–07.

- [ ] With ₪5,000 opening cash and a ₪2,000 floor, a ₪4,000 debit before a ₪10,000 salary creates a ₪1,000 reserve gap despite ₪11,000 closing cash. Unknown same-day order shows the risk.
- [ ] With ₪40,000 accessible, a ₪25,000 floor, ₪3,000 in unpaid card obligations and ₪6,000 needed today for other periodic costs, I see ₪6,000 unassigned before further needs. A ₪7,000 immediate deposit would leave a ₪1,000 gap. None of the protected amounts fund the home in parallel.
- [ ] I can reproduce the renewal example, including the missed payday, installment coverage and return to the regular pace. The plan does not ask me to tick off transfers that never happened.

### M3 · Compare a move and a home plan

**US-04 · Explore a real listing.** As a parent, I want to see what a better rental would change for our family. Covers FR-08–12.

- [ ] I can reproduce the stay/move example and the four-year inverse result. With municipal tax unknown, I see a conditional limit or a range based on explicit assumptions.
- [ ] I can combine a second salary with earlier childcare costs, test the proposed ₪1,200 child contribution and pause investing for six months. The original plan stays intact. The temporary change ends on schedule.
- [ ] I can edit a listing directly, ask about its revised home date and undo a subsequent conversational trial without losing the direct edit. I can explain the result from the displayed inputs.

**US-05 · Challenge the conclusion.** As a user, I want to know what could overturn an attractive option. Covers FR-05 and FR-08–12.

- [ ] A funded target can still fail the payment test. Missing terms leave that test unknown. The comparison shows what remains for investing after ownership costs.
- [ ] I can combine a 40% employer share decline with an interruption in pay and test uncertain vesting separately. A USD 10,000 balance at 3.60 ILS per dollar loses ₪3,600 in translated value if the rate falls 10%. An excluded holding has no direct home funding effect.
- [ ] Saying I love the listing cannot erase a reserve breach. If I assume moving must delay the home by years and the evidence shows little impact, the assistant challenges that assumption too.

### M4 · Decide together and return later

**US-06 · Review the trade-off together.** As a partner, I want to question an assumption without seeing private records or changing the plan. Covers FR-11–13.

- [ ] I can compare an earlier move with a later one, see the household's reasons alongside costs and explain what would change the conclusion.
- [ ] For the same approved information, dates and assumptions, the figures match across conversation, comparison and dated copy. If the shared view covers less than the private view, it says so without revealing private amounts. Changing a trial cannot expose them. Later edits leave the copy unchanged.

**US-07 · Reopen a question.** As a returning user, I want to understand what changed since we last discussed it. Covers FR-01–02 and FR-12–14.

- [ ] I can reproduce the second-visit example with no re-entry of unchanged household facts. I can find the original analysis without the conversation.
- [ ] A new record can reopen a previously dismissed option. I can see which conclusions are still reliable if another source stops updating.
- [ ] Six months later, I can recover the original decision and distinguish a missed contribution from a changed commitment. I can explain a shared repair's effect on the forecast separately from the difference between alternatives.

## 8. Release boundaries and validation

### Where v1 stops

| Included | Deferred |
| --- | --- |
| Evidence review, automatic categories, corrections and decision-relevant exceptions | Full transaction administration, complex splitting, rule management and formal category budgets |
| Cash timing, multiple periodic expenses, concurrent savings commitments and one detailed home funding target per comparison | Full lifetime projections for every goal, retirement, insurance inventories and pension planning |
| Take-home pay, dated grants, access conditions, user-supplied tax estimates and selected market stresses | Tax determinations, complete payroll and trustee reconciliation, portfolio performance attribution and probability simulations |
| Payment check against household terms, one adjustable amount per inverse question, manually combinable changes and assistant-proposed trials | Lender comparisons or approval, optimization across many constraints, full construction or buy-and-upgrade modeling |
| One user, shared review, explicit preferences, reusable corrections, proactive reasoning during use and on return | Separate partner accounts, long-term inference of personal preferences and unsolicited outreach between visits |

Changes in collection methods should reduce work without changing the household's history or requiring a new plan. Validate v1 with records the family can supply today. Do not rely on continuous access to any institution. The product is for personal decisions. It makes no professional, tax or lending determinations and initiates no financial actions.

### How to judge success

Use real household records and listings with the family's consent. These are targets to validate. Time includes gathering the necessary records.

| Test | Pass condition |
| --- | --- |
| First visit to understand the household | Starting without a question, the user can inspect what the available evidence establishes, identify a meaningful gap and return to that picture without creating a comparison or opening chat. Starting with the same records directly gives the same results. |
| First session with a rental decision | Within 20 minutes, the user can explain take-home pay, typical spending, unassigned cash and one material uncertainty, then compare a listing or identify precisely what prevents a conclusion. |
| A new listing | Within two minutes with unchanged household facts, the user adds an option without opening old chat or repeating known inputs. Within one further minute they can explain the effect of a correction separately from the change in rent. |
| Monthly review | Under ten minutes after setup to update evidence, resolve material exceptions and understand which conclusions have changed. Record how many corrections recur and why. |
| Household understanding | Each adult independently identifies the next cash constraint or gap in evidence, the trade-off for the home and the assumption that matters most. |
| Trust | All acceptance checks pass. Any duplicate expense, double use of money, unsupported claim of safety, exposure of private information, silent plan change or conflicting result under identical assumptions blocks release. |

At the next genuine listing or change in circumstances, observe whether the family returns to the saved work voluntarily. If they rebuild the analysis elsewhere, identify which missing evidence, explanation or interaction caused them to leave.
