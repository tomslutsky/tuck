# How could FamFin preserve a decision as the household changes?

[Domain model](DOMAIN_MODEL.md) · [Roadmap](ROADMAP.md) · [Requirements for revisiting decisions](PRD.md#fr-14--return-to-an-open-question-or-a-past-decision)

**Design comparison only.** These candidates differ in how they reconstruct what the household knew at a given time. Both could satisfy the three fictional cases. No architecture, technology or implementation has been chosen. The comparisons below are reasoning exercises. They provide no measured evidence about performance, reliability or usability.

## Constraints shared by both candidates

1. Evidence can arrive late, repeat or conflict. A verified interpretation has an effective period and a date when it became known. An observed payment and a scheduled payment have separate meanings.
2. A calculation needs an explicit audience, evidence cutoff, horizon, household plan, alternative terms, amounts, units, coverage and calculation rules. Preserve the original explanation and result as well as enough information to reproduce it.
3. Overview, comparison and conversation must agree on the same inputs. The assistant can request a calculation, explain it or propose an alteration. Applying a correction, sharing and adopting a plan have different permissions.
4. Shared results must be supportable from the approved information. Readers can learn something from follow-up answers, exclusions and suggestions as well as totals. A private result with selected lines removed is insufficient.
5. Cash timing, obligations and earmarks must agree throughout a forecast. Verify a proposed inverse answer by running the same dated calculation forward. Preserve why the result is conditional or impossible.

## Two ways to retain history

### A · Versioned household records and saved assessments

Keep identifiable financial records with their revisions and links to evidence. Retain their periods of validity and when each interpretation became known. A saved assessment refers to the exact selected versions, assumptions and calculation rules, and preserves what the family saw. A trial records its differences from a named starting point. Reassessment selects current records and carries forward the trial terms for review.

**May example.** The insurance purchase has four scheduled amounts. Confirming the match revises the connection between this purchase and the expected July renewal. The assessment from 10 May continues to reference the earlier renewal expectation. The 21 May assessment can explain the additional obligations and why the July catch-up disappeared. The later settlement points to two amounts it clears.

**Main risk.** A saved calculation can accidentally use today's category, household preference or allocation if even one material input has no retained version. Reconstructing why something changed needs explicit reasons and relationships across revisions. An exact copy of the displayed result alone cannot support a new comparison.

### B · Event history with reconstructed household views

Retain the sequence of accepted changes, including evidence received, interpretations confirmed, obligations settled and plans adopted. Record when changes were learned and when they apply. Derive the view for a cutoff by applying the relevant history with the applicable rules. Preserve trial assumptions, saved outputs and explanations. A later correction adds information about an earlier period.

**May example.** By 10 May only the expected renewal is known. On 20 May the family learns of two earlier purchases. A separate confirmation ties one to the renewal. Reconstructing the 10 May view excludes these later discoveries. Reconstructing June after the bank debit clears exactly the first installment and repair. A rejected suggestion never becomes an accepted fact.

**Main risk.** Learning order can differ from financial order. Replaying changes under revised interpretation rules can accidentally change a past result. Evidence arriving twice must not create two purchases. Durable private history also raises questions about correction, deletion and which audience can reconstruct what.

## Compare on the same cases

| Case and expected behavior | A · Versioned records | B · Event history |
| --- | --- | --- |
| [May](ux/ORDINARY_MONTH.md) · preserve ₪13,600 then explain ₪8,900 | Compare saved inputs and settlement links. Need a reason for the renewal revision and a complete set of earlier inputs. | Follow the evidence and confirmation sequence. Need independent knowledge and effective dates and repeatable historical rules. |
| [Partner review](ux/PARTNER_REVIEW.md) · changing private salary has no shared effect | Select approved versions for the comparison. Check references to private related records and changes in permissions. | Reconstruct approved facts for this review. A filtered activity history can omit context or expose a private change, so verify the resulting shared facts independently. |
| [Break](ux/TIME_OFF.md) · moving the sixth receipt raises the minimum by ₪3,000 without changing the closing balance | Vary one occurrence on a trial and evaluate the dated schedule. Prevent an edit from changing the recurring rule. | Apply a trial change to one occurrence and evaluate the same schedule. Prevent a trial event from entering actual history. |
| Explanation and maintenance | Direct inspection of current facts and saved versions is straightforward. Cross-record causality needs deliberate capture. | The sequence of accepted actions is explicit. Reconstructing current facts and preserving old meanings requires additional work. |

The history strategy makes the largest difference in May. Neither strategy can infer sharing rights or resolve the cash question from month-end balances. Those require separate product rules and tests.

## A second choice independent of history

How should a changed fact lead FamFin back to affected comparisons?

- **Recalculate relevant open comparisons from their full inputs.** Check a new assessment against the saved one and show consequential differences. This gives a useful reference result. It may repeat substantial work, and the family's old assumptions must remain inspectable.
- **Track dependencies and update affected results selectively.** Link inputs to affected calculations and explanations. This can narrow the work and clarify causes. A missing link can leave a stale conclusion. A newly arrived card record must affect a forecast even if that record did not exist when the forecast was saved.

Both approaches must catch a new obligation in a previously incomplete period. Neither should claim that a price change moved a home date when the holding was excluded. Recalculation in a private view never authorizes changing a shared copy.

## A correction that challenges both approaches

On 22 May, the household discovers the insurance charge was for another vehicle. The separate July renewal still needs its original ₪1,600 earmark. There are no new cash movements. Compare the same forecast date under three bodies of evidence.

| What was known | Unassigned cash projected for 1 June | New debit expected 2 June | Checking after the deposit in A on 3 June |
| --- | ---: | ---: | ---: |
| 10 May · before either purchase | ₪10,000 | None in that forecast | ₪13,600 |
| 21 May · matched insurance | ₪3,300 | ₪4,700 | ₪8,900 |
| 22 May · separate policies | ₪1,700 | ₪4,700 | ₪8,900 |

**A** needs a revised relationship between the purchase and the renewal. Changing only the label on the purchase fails. The original match, the reason it was reversed and the associated allocation and catch-up schedule all matter to the explanation. The 21 May assessment must still recover its matched version.

**B** needs a dated reversal of the earlier match. Forgetting an earlier event or creating a second insurance purchase would corrupt history. Reconstructing the 22 May view must revive the July plan exactly once and leave the original card purchase intact.

For either design, a repeated statement provides no new reason to restore the incorrect match. The allocation changes, the bank forecast does not, and there is no new crossing of the floor to announce. A notice should explain the changed July need without repeating the earlier rental warning.

## Recommendation for evaluation

Explore **A** first with full recalculation as a reference. The household needs to recover particular assessments and understand changes to them. The three examples have yet to demonstrate a need to reconstruct every intermediate action. B becomes more attractive if reproducing the sequence of interpretations is essential and A repeatedly loses the reasons for cross-record changes. This preference remains provisional.

**Open product question.** If the family removes an uploaded payslip, what should survive? Removing just the document can preserve approved figures and saved calculations while losing the ability to inspect the original source. Removing its financial information as well may require withdrawing results that disclose those figures and marking affected assessments incomplete. Either architecture must explain that consequence before a destructive action. A previously exported copy is outside the product's control.
