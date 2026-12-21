# The hero experiment

Written before any data. Flagsmith experiment 641 on the Spool project.

**Question:** should a developer tool that needs a GitHub token lead with the token ask, or with a demo?

**Hypothesis:** leading with the sample board gets more visitors into a board. It may also cut how many connect a token, because the demo is enough for some people.

**Variants** (only the hero and the nav button change, everything else stays the same):
- **A, control (today):** hero main button "Connect GitHub", quiet link "Open the sample board". Nav button "Connect GitHub".
- **B, demo first:** hero main button "Open the sample board", quiet link "Connect GitHub". Nav button "Sample board".

**Unit:** an anonymous visitor ID in a first-party cookie. Never tied to a GitHub login.

**Exposure:** the landing page is served with a variant (Flagsmith records it when the experiment flag is read).

**Metrics:**
- **Primary, `board_opened`:** the visitor opens any board in the same visit: the sample board, their own board, or Find as a guest. Expected base rate 20 to 40%.
- **Secondary, `token_connected`:** the sign-on form verifies a token. Expected base rate 3 to 10%. Read as a direction, not a verdict.

**Traffic needed** (per variant, 80% power, two-sided 5%):

| Base rate | Lift to detect | Visitors per variant |
| --- | --- | --- |
| 20% | to 30% | about 290 |
| 10% | to 15% | about 680 |
| 5% | to 7.5% | about 1,470 |

**Decision rule** (applied once, at 4 PM IST on 29 Nov, no stopping early):
1. Under 200 exposures per variant: report it as underpowered, give the interval, and say how many more visitors would settle it.
2. B's chance to beat A on `board_opened` is 90% or more: B wins the primary metric.
3. That chance is 10% or less: A wins the primary metric.
4. Anything in between: inconclusive. Report lift and credible interval honestly.
5. Whatever the primary result, check `token_connected`. If B looks worse there (chance B is worse 80% or more), report the trade-off and don't ship B blindly.

**Change during the test** (28 Nov, about 1 AM IST, the variants and metrics are untouched):
After two days the experiment showed 122 exposures but only 2 board opens. Link previews from X, LinkedIn and Slack fetch the home page without keeping the cookie, so each fetch counted as a new visitor who could never convert. From this change on, bots, scripts, prefetches and non-GET requests get the plain home page and are not enrolled. Exposures before it still include those fetches, so the readout reports board opens as counts as well as rates.

**Change after the test** (22 Dec): the username form for Three moves is now the hero's main action, and the two buttons under it are quiet in both variants. The result was read on 29 Nov, so visitors after this change don't belong to the test.

**Reading it:** `node scripts/readout.mjs --env <environment key> --experiment 641 --refresh` asks Flagsmith to recompute the results, waits for them, and applies the rule above. It uses Flagsmith's lift, interval and chance to win when Flagsmith has them. When Flagsmith has no inference yet (too few conversions), it falls back to a Beta-binomial model with a flat prior. On the simulated run the two agree closely: 89.6% against Flagsmith's 87.0% chance that demo wins `board_opened`. `--since <ISO time>` also counts the visitors and conversions after a point, such as the bot filter above.
