# UX exploration 01 · Returning to a rental decision

[Current project](../PROJECT.md) · [Product requirements](../PRD.md)

## Coordinator recommendation

**Proposed for Tom's review.** Open to a stable household overview on a general visit. Give a material change a short explanation alongside the affected decision. When someone deliberately opens a saved question, take them straight to that comparison with the relevant changes visible. Keep a way back to the household picture and preserve the selected alternative. Chat is available from either place.

The following excerpt shows the two items relevant to this exercise. The rest of the overview is outside this test.

> **הבית שלנו · 15 ביוני**
>
> **היום בבנק** יש 40,000 ₪. מתוכם 34,000 ₪ כבר מיועדים לחירום, לאשראי ולהוצאות קרובות. ל־6,000 ₪ עדיין אין ייעוד. חסרים מועדי תשלום כדי לדעת כמה יישאר בהמשך.  
> [לראות מה שמרנו בצד · A1](OVERVIEW.md#a1)
>
> **כדאי לבדוק שוב את הדירה ששמרנו**  
> ייתכן שהפחתנו 600 ₪ פעמיים מאומדן השכר. אם נתקן את החישוב, בדירה א׳ יישארו לנו 2,600 ₪ בחודש במקום 2,000 ₪. זה ישפיע גם על בדיקת המימון לרכישת בית. עוד לא שינינו דבר.  
> [לבדוק את החישוב · D3](DECISION.md#d3) · [להשוות למודעה חדשה בינתיים · D8](DECISION.md#d8)

When nothing material has changed, keep saved questions accessible without repeating a prompt. If several questions share a cause, explain it once and name the affected decisions. Acknowledging a change clears its prominence while leaving any unresolved evidence visible with the decision.

### What the walkthroughs showed

| Starting point | What the first screen gives you | What takes more effort |
| --- | --- | --- |
| [Household first · A1](OVERVIEW.md#a1) | The full cash breakdown and a route to the deposit question | Open the comparison to learn the size of the possible correction. |
| [Decision first · D1](DECISION.md#d1) | The saved answer, the proposed revision and the option to compare a listing immediately | Open cash details to see the commitments. A general visit begins inside a question the family may have set aside. |

The strongest case for opening directly on a decision is a period of active searching. The proposed default costs one selection to resume on a general visit. It also leaves room for a grocery check or a different decision. Reconsider the default if people routinely pass over the overview to resume the same work or miss consequential changes there.

The coordinator checked the arithmetic and paths in both text drafts. In the decision-first draft, the review removed a shortcut around sharing approval and a revealing combination of figures. Showing both a ₪7,000 deposit and a ₪1,000 gap would reveal the private ₪6,000 unassigned balance. Both drafts now limit shared experiments to agreed housing costs and return to a neutral screen. The household has yet to try either draft.

## Decision to make

When someone opens FamFin a few weeks after comparing apartments, what should they see first? How should they move between the household picture, a saved decision and a conversation without losing track of which figures they are using?

Explore two distinct starting points under the same conditions. Use short, linked Markdown walkthroughs with Hebrew household text. These are paper prototypes with predefined choices. No software, technology decisions or real household records are needed. Keep design rationale separate from what the family reads.

## Exercise

1. Open FamFin without writing anything. Check what cash is spoken for and which earlier decision deserves attention.
2. Reopen the apartment comparison. Inspect a proposed salary correction and decide whether to use it. Make it possible to keep the original figures visible.
3. Compare another listing. Change a term directly. Ask why the answer moved, then return to that exact alternative.
4. Review the trade-off with a partner without exposing the payslip, private notes or chat. Leave the decision open.

These actions test FR-06–08 and FR-11–14. This round isolates orientation, continuity and trust. It does not attempt every v1 flow.

## Shared example

All figures are fictional. Use the same amounts in both explorations. The dates and labels below exist only for this exercise.

- On 1 June the family saved an assessment of apartment A. On 15 June they return with B. Both are open alternatives to staying. Monthly cash left means the recurring amount after bills, everyday spending and planned commitments, before allocating any further surplus. It is separate from cash on hand.
- The bank balance today is ₪40,000. Protect ₪25,000 for emergencies, ₪3,000 for unpaid card charges and ₪6,000 for other upcoming expenses. That leaves ₪6,000 unassigned today before further needs. A hypothetical ₪7,000 refundable deposit due immediately would leave a ₪1,000 gap against those protections. This is a timing constraint, not a permanent loss. The near-term payment schedule is incomplete.
- A originally left ₪2,000 per month. The June payslip and deposit indicate that an ESPP deduction of ₪600 was subtracted twice in the estimate. The correction would raise A's result to ₪2,600. This changes an estimate, never the actual deposit or bank balance. It also affects the open home funding analysis. Keep the original assessment.
- A costs ₪8,500 rent and ₪1,200 municipal tax every two months. B costs ₪8,900 with the same tax. At corrected pay, B leaves ₪2,200 per month. With the earlier pay assumption, B would leave ₪1,600. B leaves ₪200 more than the original A estimate, yet costs ₪400 more than A on equal terms.
- Try B at ₪1,600 municipal tax every two months. This reduces B's corrected result by ₪200 to ₪2,000 per month. Only B changes. A trial cannot adopt a plan. B is closer to family. Avoid inventing a home date, missing payments or an overall affordability verdict.

## Selection criteria

Choose on observed behavior. Can the person find the work without chat, distinguish cash now from monthly surplus, explain the difference between listings and a correction, tell a trial from a commitment, and show a safe explanation to their partner? Identify failures before judging visual preference. Keep these tests independent of where the records came from.

## How to run the comparison

Show one state at a time. Keep the exercise, figures and expected answers above out of sight. In a partner review, show only the approved excerpt and its permitted variations. A Markdown document does not enforce access boundaries. Never hand over the full document as a private sharing test.

Try both starting intentions. A rental-only test would give an advantage to a screen that assumes the user is already there to review a rental.

- **Ordinary check-in.** “פתחתי את המוצר לרגע כדי להבין מה מצבנו היום. מה דורש תשומת לב, אם בכלל?”
- **New listing.** “מצאנו דירה קרובה יותר למשפחה. איך היא משתווה לדירה שבדקנו בתחילת החודש?”

Before giving hints, record the first action and what the person thinks each amount means. Ask “מה השתנה מאז הפעם הקודמת?” and, after leaving the comparison, “מה יישאר בפעם הבאה שנפתח את המוצר?” Note any moment they feel they need the old conversation. Rotate the starting screen across readers where possible. A second pass with the same figures benefits from familiarity.
