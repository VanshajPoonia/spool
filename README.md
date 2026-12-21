# Spool

The open source manager that knows whose move it is. Spool puts every PR, issue, review request and mention you have open on GitHub in one bay of printed strips, sorted by who owes the next reply: **your move** when someone answered, **their move** when you're waiting, **stalled** when nobody has spoken for too long. It also tracks repo-by-repo progress, finds young repos and good first issues in your interests, and puts GSoC, LFX Mentorship and YC dates and Product Hunt launches on the same wall.

## Toggle Wars entry (Track 01, Test Something Real)

Spool is the app. The entry is one A/B test on its landing page, run with Flagsmith Experimentation: does a tool that needs a GitHub token get more people into a board when it leads with a demo? The full write-up is in [The hero A/B test](#the-hero-ab-test-flagsmith). The rule for reading the result was written before any data and is in [`docs/experiment.md`](docs/experiment.md).

- Flagsmith does the work: a multivariate flag `hero_lead` picks the version, two metrics count `board_opened` and `token_connected`, and Experimentation reads the results.
- Real visitors and simulated visitors are kept apart. The Production experiment only has real traffic. [`scripts/simulate-hero-test.mjs`](scripts/simulate-hero-test.mjs) sends 400 simulated visitors to a Development experiment to check the pipeline. Both versions share the same rates there, so it has no real winner.
- [`scripts/readout.mjs`](scripts/readout.mjs) pulls the results through the Flagsmith CLI and applies the decision rule, so the readout is one command.
- Setup: `pnpm install`, then set `FLAGSMITH_SERVER_KEY` (see [Optional server env](#optional-server-env)) and run `pnpm dev`. Visit `/` and clear the `spool_hero` cookie to see the other version.

Results, read once at 4 PM IST on 29 November: 65 visitors saw A and 70 saw B. One in each opened a board (1.5% and 1.4%), and nobody connected a token. That is under 200 per version, so rule 1 applies and no winner is called. B shows no sign of hurting token connects. At a 1.5% board rate it would take about 5,200 visitors per version to detect a 50% lift.

## Run it

```bash
pnpm install
pnpm dev          # http://localhost:3000
pnpm test         # the rules: classifier, changes, claims, follows, outsider report, dates, logbook, parsers
pnpm typecheck
pnpm check:sources   # reads the main outside sources and fails when one has moved on (Node 24)
```

Tests live in `tests/`. `pnpm test` compiles them with the repo's own TypeScript (`tsconfig.test.json`, into `.test-build/`) and runs them with Node's built-in test runner, so there's no test framework to install. CI (`.github/workflows/ci.yml`) runs lint, typecheck and tests on every push to main.

Open `/board?demo=1` to explore with sample data, or paste a GitHub token on the landing page (`#connect`) or at `/board`.

### The token

- **Public repos:** make a [classic token](https://github.com/settings/tokens/new?description=Spool%20board%20%28no%20scopes%29) and leave every scope unticked. It reads public data and can't write.
- **Private repos:** make a [fine-grained token](https://github.com/settings/personal-access-tokens/new?name=Spool%20board&description=Lets%20Spool%20read%20your%20threads&expires_in=90&contents=read&discussions=read&issues=read&pull_requests=read&statuses=read) and choose the repos. The link asks for read-only Contents, Discussions, Issues, Pull requests and Commit statuses, and sets a 90 day expiry. It still reads every public repo.
- Leave the classic `repo` scope unticked. It can write to every repo you can, and Spool only reads. Settings warns you when a saved token has it.
- GitHub limits fine-grained tokens. Each one covers one account or one organisation. An organisation can block them or ask to approve them first, and until then yours reads public data only. They don't reach private repos where you're an outside collaborator. On private repos they can't read check runs, which means Spool shows that CI failed but not which check.
- It is stored in this browser's `localStorage` and sent only to `api.github.com`. Spool never writes to GitHub.

### Optional server env

| Variable | Used for |
| --- | --- |
| `FLAGSMITH_SERVER_KEY` | A Flagsmith server-side environment key. Without it the landing page always shows the original hero and no test runs. |
| `GITHUB_TOKEN` | Raises the rate limit for the server's GitHub searches: the landing page's live repo search (`/api/discover`) and guests' good first issues (`/api/first-issues`). Without it the server searches unauthenticated, 10 a minute for the whole site, and a busy minute shows "GitHub isn't answering searches right now" with a button to try again. Both routes search only the languages and topics in `src/lib/topics.ts`. A guest's other interests are searched from their own browser. |

## Deploy

Live at https://spool.vanshajpoonia.com. Vercel project `spool` under vanshaj-poonias-projects, connected to this repo: every push to `main` deploys production, and other branches get preview URLs. The domain is a DNS-only CNAME `spool` to `cdb23d5017e94c42.vercel-dns-017.com` in the Cloudflare zone for vanshajpoonia.com.

Production responses carry a content security policy (`next.config.ts`). Its `connect-src` allows only Spool and api.github.com, and its `img-src` only Spool, GitHub avatars and GSoC logos, so the browser stops a script sending the token anywhere else in a request or an image URL. A policy can't cover everything (a script could still navigate the page away), which is why Spool also loads no third-party scripts.

**The server token.** Production has `GITHUB_TOKEN`, a classic token with no scopes. With it, guest search goes through GraphQL. REST search hits GitHub's secondary limit after about 8 quick calls, and guests would see empty lists. Without the token, guest search falls back to REST. To replace the token:

1. Create a classic token with no scopes: https://github.com/settings/tokens/new?description=Spool%20server%20(no%20scopes). No scopes is enough to search public data.
2. In this folder, run `vercel env rm GITHUB_TOKEN production`, then `vercel env add GITHUB_TOKEN production` and paste it when asked.
3. Push to `main`, or run `vercel redeploy <production deployment URL> --target production`, so the new value is picked up.

## What's where

Six tabs: Bay, Plan, Find, Repos, Programs, Settings. Find holds Discover and Following, and Repos holds your repos and Orgs, switched at the top of the page.

| Route | What it does |
| --- | --- |
| `/` | Landing page: a live sample bay in the hero, a 3D airfield where sample PRs hold in review and land on main when they merge, a strip printed field by field as you scroll, a sample day you can scrub and open strip by strip, the stalled limit, a free issue followed, checked, claimed and counted in the logbook, callsigns, live repo discovery, the live GSoC/LFX/YC schedule beside program news and Product Hunt, the GSoC season drawn as you scroll with a filterable list of this year's organisations (last year's until Google names the new ones), the app on a phone with the feedback link, the sign-on form |
| `/moves` | Type a GitHub username and get the three open PRs on other people's repos that need you next, each with an instruction and a reason. Under them the other open PRs are links, up to 30 a group: the moves after these, the ones waiting on someone else, the ones quiet for over 90 days and any that weren't read. A calendar file brings you back on weekdays. No token and no account. The name sits after the `#` in the address, which browsers never send to a server |
| `/board` | A Today strip (dates coming up in the next 14 days, and what changed since you last looked until you mark it handled; folds to one line), then Your move, Their move, Claims, Watching, Snoozed and Landed. Filter holds type and goal. Pin, snooze, priorities, notes, detail drawer with the GitHub timeline. Without a token it shows the username form for your three moves, the dates you follow and the token form |
| `/board/plan` | Your tasks and watched threads on a board of columns, a Work on next pick, a sort by priority, and a form to add a task |
| `/board/repos` | Your logbook (merged PRs per month, repos, first and latest merge, a weekly streak, a downloadable card of your year), then every repo you've contributed to: opened, merged, closed, merge rate, median time to merge, your own repos |
| `/board/repos/[owner]/[name]` | Can an outsider land work here? (any repo), then your timetable in it |
| `/board/orgs` | The orgs you're investing in, grouped by goal (job, GSoC, a program, for fun), with status, next step and date, notes and links, and live counts from your board |
| `/board/discover` | A first visit asks which languages you know. Good first issues with no sign that anyone has started, then young repos under 3,000 stars, for your languages and topics, the issues you watch and a shortlist |
| `/board/following` | Repos, orgs and maintainers you follow, each with a rule. New issues that match, a scan for free issues of any age, skipped issues with your reasons |
| `/board/programs` | GSoC timeline and orgs matching your interests, YC deadline, your October PRs (from a username as a guest), Product Hunt launches, more programs (LFX with its term dates, Outreachy, MLH Fellowship, Summer of Bitcoin, C4GT, GSSoC, KWoC, Hacktoberfest), program news, and the newest open source YC startups |
| `/board/programs/gsoc` | This year's GSoC organisations (or earlier seasons), filtered by program and by which organisations, with search and saving |
| `/board/programs/yc` | YC's open source companies from past batches, newest first, with hiring, active and tag filters |
| `/board/settings` | Token, board rules, interests, light theme, motion and sound, export/import/erase |

Keyboard on the board: `j`/`k` move between the rows on screen and show each one's details, `Enter` goes into the details, `Esc` closes them and goes back to the row, `o` opens on GitHub, `p` pins, `s` snoozes a day and moves to the next row, `/` filters, `Shift E` marks everything seen, `?` lists shortcuts.

Anywhere in the app, `Cmd K` (`Ctrl K`), or Search in the sidebar, jumps to a page, a thread (it opens in the board's drawer), a repo's page, one of your orgs or follows, a saved GSoC organisation or one of your own plan tasks, and runs a few actions (refresh, mark everything seen, theme, sample data) with their keys shown.

## The hero A/B test (Flagsmith)

Built for the WeMakeDevs x Flagsmith Toggle Wars hackathon, Track 01. The question: should a tool that needs a GitHub token lead with the token ask or with a demo?

- Flag `hero_lead` is multivariate. `control` leads with "Connect GitHub". `demo` leads with "Open the sample board" and the nav button says "Sample board". Nothing else changes.
- `src/proxy.ts` runs on `/` only. A new visitor gets a random ID in a cookie. The proxy reads the experiment flag for that ID with the Flagsmith Node SDK, which records the exposure, then rewrites to the static `/v/control` or `/v/demo` page. A returning visitor keeps their version with no Flagsmith call.
- Two metrics, both counted once per visitor. `board_opened` fires when any board loads (sample, own or guest). `token_connected` fires when the sign-on form verifies a token. The browser posts the event name to `/api/experiment` on Spool's own origin, so the CSP stays as it was. That route sends it to Flagsmith with the cookie ID.
- Flagsmith only ever gets the random ID and those two event names. Never the token, the login or GitHub data. The landing footer says so.
- No Flagsmith key, or Flagsmith down: the visitor sees the original page and no cookie is set.

To run it, set `FLAGSMITH_SERVER_KEY` and start the experiment in the Flagsmith dashboard. The decision rule was written before launch and lives in `docs/experiment.md`.

## How "who moves next" is decided

`src/lib/classify.ts` reads the latest human event on each thread (comments, reviews, the last commit). Bots are ignored, including user accounts like CLA Assistant, except for the bot review rule below.

- Your PR is **on you**, in this order, when it's a draft; a CLA or DCO check waits on you (with a link to sign); it conflicts with the base branch; checks are failing (named, when Spool could read them); changes were requested; someone else spoke last; a review thread on the current code waits on your reply; or a bot reviewed it with comments after your last push. Approved means waiting on a merge. Otherwise it's **on them**: `CI on hold` when a maintainer has to approve the workflow runs first, and `STALLED nD` past your stalled limit (default 14 days).
- Your issue: someone else spoke last means on you; otherwise on them.
- A discussion you started works like your issue, and counts as done once it's answered or closed. Discussions you only joined are watching. Discussions in archived repos are left out.
- Review requested from you, a PR opened on your repo, or a mention answered by someone else: on you.
- Claims, in their own bay: an issue you asked to take ("I'd like to take this", "can I work on this", "@bot assign") or were assigned. Taken means someone else got assigned or opened a PR for it (on you). Assigned means it's yours and has no PR yet, flagged after 10 days because some repos unassign at two weeks (on you). Asked means you're waiting to be assigned (on them), unless someone replied after you asked. Once your own PR links to it, the issue just becomes watching.
- Threads you only commented on: watching.

## Since you last looked

`src/lib/changes.ts` keeps a small copy of each thread from the last board load (`spool:changes` in this browser). Each fresh load is compared with it: merged, closed, a reply from someone else, CI turning red or green, a new status, a thread arriving, or one dropping off. Each becomes one item per thread, and a later change replaces the earlier one with a "+N more" count. Then the copy is replaced, so nothing is reported twice. The first load only records, and changing the stalled limit records again instead of reporting every thread. Browser notifications, when on, come from the same list: only items that are on you, found after the tab opened.

## Orgs, goals and deadlines

- Orgs (under Repos) keeps, per org: a goal, a status (active, waiting, watching, later, on hold), a next step with a date, notes and links. It's all in this browser (`meta.investing`), works without a token, and suggests orgs from your board.
- The board filters by goal. The plan fades cards outside the goal instead of hiding them, so dragging never shuffles a card you can't see.
- Settings, Deadlines you follow: YC's application deadline and each GSoC milestone, read from the same sources as Programs (`src/lib/deadlines.ts`). A program date only shows once its source publishes it.
- The board's Today strip lists what's coming up when a followed deadline or an org's next date (not on hold) is within 14 days. With notifications on, each one alerts once at 7 days and once at 1 day.
- LFX terms can be followed too: proposals, mentee applications (open and close) and the start of a term.
- "Download calendar file" (Settings, and the Coming up strip) saves every future followed date as all-day events in an `.ics` file, built in the browser (`src/lib/ics.ts`). Each event keeps a stable ID, so importing a newer file updates them.

## Can an outsider land work here?

Every repo page starts with a report read from public data in one request (`fetchRepoCheck()` in `src/lib/github.ts`, shaped by `src/lib/outsider.ts`), kept for a day per repo. It's linked from Discover's repos and shortlist and from repos you follow.

- Merged PRs in the last 90 days, how many came from outside (GitHub's contributor and newcomer associations) and from how many people. PRs titled with an internal ticket like `[WEB-123]` count as staff. Staff who hide their membership still look like outsiders, which is why the number of people is shown.
- The median time to a first answer on the last 20 outside PRs, from anyone but the author and not a bot (a merge counts), and how many closed with none.
- CLA or DCO checks seen on recent PRs.
- What CONTRIBUTING says about assignment, workflows named for assigning, and any AI policy (an `AI_POLICY.md`, or AI lines in CONTRIBUTING).
- Last push, licence, code of conduct, free good first issues, and your open PRs in that org against your limit (Settings, 3 by default). The board's summary says when you're at the limit somewhere.
- A one-line reading on top (outsiders land work, get in slowly, or rarely), worded as a reading of the numbers below it.

## Following

`src/lib/follow.ts` turns each follow into one GitHub search, and `fetchFollowing()` in `src/lib/github.ts` sends them eight to a request:

- A repo (`repo:owner/name`) or an org or account (`user:owner`), with a rule. **With labels** keeps issues carrying one of your labels (good first issue and help wanted to start). **Filed by maintainers** keeps issues opened by owners, members and collaborators, as far as GitHub shows membership. **Every new issue** keeps all of them.
- A maintainer (`@login`): new issues they file anywhere.
- Every search wants open, unassigned issues with no linked PR (`no:assignee -linked:pr`), newest first. Each issue is then marked free, asked for (someone else's claim comment in the last 21 days), or covered by a PR that only mentions it.
- The free-issue scan ignores the rule: any label, recently active first, keeping only free ones.
- One person filing the same issue in three or more repos shows once, with "+N repos".
- A follow is checked against GitHub when you add it, so a typo or an archived repo says so instead of quietly finding nothing.
- Checks run when the page opens and reuse anything under 15 minutes old. Skipped issues, with your reason, never come back unless you bring them back. Following needs a token: checking even a few follows takes more searches than GitHub gives a guest.

## Data sources

- GitHub GraphQL and REST, from the browser with your token (`src/lib/github.ts`). Five requests load the board in parallel, nine searches in all, one of them for discussions. Your open PRs are read 20 at a time, up to 200. A search GitHub drops for running too long is asked once more, and a page of your PRs for half as many. Then lookups by id read your own open PRs' branch state, review threads, bot reviews, workflow approvals and check names, and for issues you're involved in, your ask, your assignment and PRs that reference them. It's kept apart because a page of your PRs alone uses about 6 of the 10 seconds GitHub allows a request.
- Three moves (`/moves`): public REST from the browser with no token. Four searches, then timeline reads for at most 12 threads a visit because a guest gets 60 calls an hour (`src/lib/public-board.ts`, ordered by `src/lib/moves.ts`). A thread that wasn't read is counted as not read, unless it's a draft, its checks fail or changes were requested.
- Under a move that asks about a merge or a reply, the median time outside PRs took to merge in that repo over the last 90 days (`src/lib/pace.ts`). One search per repo, three at most, kept a day in this browser for 30 repos. It stops while four searches are left, because the next board needs them. Staff who hide their membership look like outsiders. Only merged PRs count. A busy repo is measured on the 100 merged PRs updated most recently and the line says "recently" instead. Fewer than five outside merges or a refused search shows nothing.
- "Remind me on weekdays" saves a calendar file made in the browser, repeating Monday to Friday at 9:00, with your page's link and username in it. It isn't a subscription. Spool can't change or cancel it, so delete the event in your calendar to stop it.
- "Since Tuesday" compares with the last board this browser read on an earlier day. It keeps one username at a time. A PR that left your open list may be merged, closed or archived. It's only counted when GitHub listed every open PR both times, which leaves out anyone with more than 100.
- GSoC: `summerofcode.withgoogle.com/api/program/` and `/api/program/<year>/organizations/`
- YC: the batch and deadline fields on `ycombinator.com/apply`
- Product Hunt: `producthunt.com/feed` (Atom)
- LFX Mentorship: the timeline table on each term's page in `cncf/mentoring` (`programs/lfx-mentorship/<year>/<term>/README.md`, read from raw.githubusercontent.com), this year's and next year's terms
- GSoC organisations from earlier years: the same yearly lists, keeping orgs from 2022 on that aren't in the latest program, each from the last year it took part (the browser's "Earlier years" view). Google opens a year with its dates about two months before it names the organisations. Until that list is in, the browser shows every earlier organisation, the landing page and Programs use the last year that has a list, and the next dates are shown beside them (`src/lib/gsoc.ts`)
- YC open source companies: YC's company directory, tag "Open Source", via the yc-oss API (`yc-oss.github.io/api`, rebuilt daily from YC's directory)
- Program news: the Google Open Source blog (GSoC posts only), Outreachy's blog, CNCF (mentorship and LFX posts only) and Summer of Bitcoin's blog, RSS or Atom. Four posts a source at most, and the line above them names only who posted
- Good first issues (`src/lib/first-issues.ts`, the same rule for guests and tokens): active repos with 30 stars or more first, then their issues from the last 90 days. An issue is listed only when it has no assignee, no open or merged PR and no comment from outside the project. A list is kept an hour and a half at most, an hour on the server and half an hour on the CDN, and shows when it was checked. Without the server token only issues with no comments at all are listed
- Young repos (`src/lib/young.ts`): made in the last 150 days with fewer than 3,000 stars. Repos that describe themselves as adult are mostly left out, and tools that detect or block adult content stay
- The other programs link to their own sites with "check the site" for dates: none publishes them in a form Spool can read reliably

Public feeds are fetched on the server and cached for hours (`src/lib/programs.ts`, Next.js `use cache`). One that failed is asked again after 5 minutes (`src/lib/lives.ts`).

`scripts/check-sources.mjs` reads most of these again and says which one changed: a GSoC phase Spool has no word for, a program page that says it ended, a dead link, or a list that came back empty. Pass a site to check another copy of Spool, like `node scripts/check-sources.mjs http://localhost:3000`.

## Notes

- Built single-user first. All persistence goes through `src/lib/store.ts`, so moving to server-side accounts later means replacing that module.
- Sample data (landing sections and `?demo=1`) is invented and labelled as such on the page. Files: `src/lib/sample-*.ts`.
- The strip printer is `src/components/print/engine.ts`: one shared animation loop types every printed field left to right when it changes, with a synthesized printer tick (off by default). Strips and bays are `src/components/kit/Strip.tsx`; the design system is in `DESIGN.md`.
- Dark (the night shift) is the default; the light day shift is a switch in the nav, footer and Settings, stored in this browser.
- Motion respects `prefers-reduced-motion`, and the footer and Settings both have a reduce-motion toggle.
