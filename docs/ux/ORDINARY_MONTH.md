# An ordinary month · Where did the money go?

[Project status](../PROJECT.md) · [May statement](FIRST_USE.md#h2) · [Financial meanings](../CONCEPTUAL_MODEL.md#savings-holdings-and-wealth) · [Release requirements](../PRD.md#fr-04--keep-money-movements-distinct)

## What the household sees

The fictional May statement shows ₪25,600 deposited and ₪24,000 leaving checking. One of the debits is an unidentified ₪5,000 transfer. The user opens May, recognizes the destination as their brokerage account and confirms the transfer. The household summary can now say more about the same month.

> **מאי · מה קרה לכסף שלנו?**
>
> העברנו 5,000 ₪ לחשבון ההשקעות שלנו. בנוסף, היתרה בעו״ש גדלה ב־1,600 ₪, מ־20,000 ₪ ל־21,600 ₪.
>
> מתוך 24,000 ₪ שיצאו מהעו״ש, 7,000 ₪ שולמו לשכירות, 12,000 ₪ ירדו בכרטיס האשראי ו־5,000 ₪ עברו להשקעות. כדי לדעת כמה הוצאנו במאי עצמו, חסר פירוט הקניות בכרטיס.

The household can stop here. Selecting the transfer explains where it appeared and why. The family still has no basis to call ₪6,600 its May income less expenses, count the transferred cash as shares purchased or commit it to a home.

## What one action reveals about the model

| What happens next | What the person should observe | What a technical design must preserve |
| --- | --- | --- |
| Confirm the transfer as internal | The unidentified amount falls by ₪5,000. The bank balance stays put. The transfer contributes nothing to consumption. | The recorded debit, the household's interpretation and its consequences for each measure are distinguishable. |
| Bring in the brokerage statement showing the corresponding credit | The user can inspect both sides of one transfer. No second contribution, new income or gain appears. | Multiple records can support one movement. A record can arrive before its counterpart. |
| Include that brokerage balance in a home purchase trial | Only this trial gains access to the eligible balance. Total household wealth is unchanged. | Ownership, liquidity and permission to use an asset for a goal are separate. |
| Try reducing next month's contribution by ₪1,000 | In the trial, projected checking cash rises by ₪1,000 and contributions fall by the same amount, all else equal. May and the adopted plan stay intact. | A past event, a standing intention and a hypothetical change can refer to the same purpose without overwriting one another. |

For the last row, assume the household separately confirmed a monthly ₪5,000 plan. A single transfer cannot establish that intention.

## Questions for architecture

1. **What makes two records evidence of the same event?** Test the bank record arriving first, the brokerage record arriving first, an overlapping statement and two genuine transfers of the same amount. The final explanation should agree in either order. An ambiguous match stays visible.
2. **How does a correction reach every relevant result?** Confirm the transfer from the overview or in conversation. Check that both routes produce the same current amounts, preserve the original evidence and explain the difference from a previously saved assessment.
3. **What can a trial change?** Compare the household, home trial and contribution trial side by side. Reopen them after new evidence arrives. The user should be able to separate changes in evidence from changes they tried and recover the earlier assessment.

## A second case that challenges the first

A card purchase in May and its bank settlement in June also have related records. Here the purchase creates an expense and an obligation. The settlement uses cash and clears the obligation. A single settlement can cover many purchases. Simply treating related records as duplicates would lose the timing or the spending detail.

## When a statement changes a saved decision

This fictional exercise rewinds May to the day the family learns something new. It tests what FamFin should notice during an ordinary visit. The household has made no decision to move.

### What was known and when

- **10 May.** The household saved a comparison of staying and taking apartment A. A requires an ₪8,000 refundable deposit on 3 June. Both alternatives use a ₪10,000 emergency floor. A separate trial would pause six monthly ₪5,000 investments from 12 June through 12 November. The standing plan continues.
- **Before the update.** The May cash movements above were all known or scheduled on 10 May and have settled by 20 May. The ₪12,000 card debit paid an earlier statement. Checking holds ₪21,600. Of that, ₪1,600 is set aside for a ₪4,800 July insurance renewal. The other ₪3,200 was to come from later paydays. There are no other cash needs through 3 June in this example.
- **20 May.** A new statement reports a ₪4,800 insurance purchase on 16 May in four equal installments due on 2 June, July, August and September. A one-off ₪3,500 repair on 18 May is also due on 2 June. Neither purchase was in the earlier debit. The next salary arrives on 10 June.

### 1 · Reviewing the statement

> **מצאנו חיוב ביטוח של 4,800 ₪ בארבעה תשלומים. זה החידוש שחיכינו לו ביולי?**
>
> אם כן, 1,600 ₪ שכבר שמרנו יכסו חלק מהחיוב. נצטרך לייעד עוד 3,200 ₪. לא נמשיך לחסוך בנפרד לאותו חידוש ביולי.
>
> **זה אותו ביטוח** · **זה חיוב אחר** · **לבדוק אחר כך**

Record the documented charges and due dates once. Ask about the uncertain match because it changes which obligation the earmark covers. If deferred, show the known payment dates and flag possible overlap. Withhold a single unassigned amount until the link is resolved. If separate, retain the July need. The remaining steps assume the household confirms the match and identifies the repair as exceptional. The next renewal needs its own date and estimate.

### 2 · Opening May on 21 May

> **מה השתנה במאי?** נוספו הוצאות של 8,300 ₪ בכרטיס. הביטוח עולה 4,800 ₪ לשנה והתיקון החד־פעמי עלה 3,500 ₪. ב־2 ביוני ירדו מהבנק 4,700 ₪.
>
> **בעו״ש היום** יש 21,600 ₪. אחרי ששומרים 10,000 ₪ לחירום ומייעדים 8,300 ₪ לחיובי הכרטיס, נשארים 3,300 ₪ ללא ייעוד.
>
> **דירה א׳ · כדאי לבדוק שוב** אם נשלם את הפיקדון ב־3 ביוני, נרד ב־1,100 ₪ מתחת לסכום ששמרנו לחירום. **לראות מה השתנה**

Proposed behavior for an open alternative with no actual payment scheduled by the family. Show the consequence inline, leave the overview usable and offer the comparison. A breach on the adopted plan would deserve more prominence. Neither finding authorizes changing a commitment.

### 3 · Reopening the comparison

> **הפיקדון נשאר 8,000 ₪. מה שהשתנה הוא התשלום בכרטיס יום קודם.**
>
> ב־10 במאי הערכנו שאחרי הפיקדון יישארו בעו״ש 13,600 ₪. עכשיו התחזית היא 8,900 ₪. גם אם נעצור את ההשקעות לחצי שנה, ההעברה הראשונה שנחסוך תהיה רק ב־12 ביוני.
>
> כדאי לברר אם אפשר לדחות את הפיקדון לאחר כניסת השכר. לפני שמסתמכים על כך, צריך לבדוק גם את שאר התשלומים עד התאריך החדש.

| 3 June after scheduled payments | Stay | A | A with pause |
| --- | ---: | ---: | ---: |
| Checking projected on 10 May | ₪21,600 | ₪13,600 | ₪13,600 |
| Checking projected on 21 May | ₪16,900 | ₪8,900 | ₪8,900 |
| Position against the ₪10,000 floor on 21 May's forecast | ₪6,900 above | ₪1,100 below | ₪1,100 below |
| After protecting the floor and the remaining ₪3,600 installments | ₪3,300 left | ₪4,700 short | ₪4,700 short |

The expected bank debit on 2 June is ₪1,200 plus ₪3,500. Once settled, it reduces cash and the unpaid obligation equally. Paying the deposit would tie up another ₪8,000. The bank could cover it, but the family would cross its reserve. The relative cash difference between moving and staying remains ₪8,000. This checks one dated constraint only. It cannot establish affordability over the full forecast.

### 4 · Tests for a proposed model

| Change to test | Required result |
| --- | --- |
| Supply the statement twice, then the 2 June bank debit | May contains ₪8,300 of new purchases once. June settlement creates no additional spending. The repair stays out of routine estimates. |
| Confirm the insurance match | The existing ₪1,600 covers part of the ₪4,800. The old July catch-up ends. Today's unassigned cash falls from ₪10,000 to ₪3,300, a change of ₪6,700. |
| Settle the first installment and repair on 2 June | Checking falls to ₪16,900. Unpaid commitments fall to ₪3,600. Unassigned cash stays at ₪3,300 before any deposit. |
| Open the original assessment, then recalculate | Reproduce both dated answers. Attribute the ₪4,700 change to shared outflows. Keep the original terms and trial dates. The trial cannot free cash before 12 June. |
| Leave the comparison unopened | No deposit enters the actual cash plan. No transfer is paused. The potential breach belongs only to the move. |

The unresolved design question is how prominently to surface a problem confined to an open alternative. Compare the inline note with leading the visit with the rental warning. Check whether the person notices it and still understands that their current plan remains above the floor through 3 June.
