---
name: qa-report-bug
description: "Report bugs from an issue's failed cases: (A) right after a test run, show the failed cases to QA in chat and ask whether to create a Testlane BUG, creating only the ones QA picks; (B) when QA asks, post a bug comment on the original Jira issue tagging the Dev, drafted in chat first and posted only after QA approves; (C) when Dev reports a fix, re-run the bug's cases without asking and set the Testlane BUG to Done only when they pass (still failing → the same BUG stays open, no new BUG); (D) post the open questions (Q) and assumptions (A) from decisions.md as a Jira comment tagging the Dev, only after QA approves the draft shown at Gate 1. Each bug holds only: title, precondition, steps, actual, expected (citing a BR), evidence images. Use after an execute run with failed cases, or when the user says \"report bug\", \"create bug\", \"tạo bug\", \"log bug to Jira\", \"comment bug for dev\", \"dev fixed <KEY>/<BUG-id>\", \"dev đã fix\", \"gửi câu hỏi cho dev\", \"post Q&A\", \"đăng câu hỏi\"."
---

# qa-report-bug: Testlane BUG, Jira comment, close BUG when Dev fixes, Q&A comment

Shared rules: `.claude/qa-common.md`. This skill is the **only** place that creates or changes a Testlane BUG and the only place that writes to Jira (adding a bug comment or a Q&A comment, nothing else). Talk to QA in the language they use; bug content follows "Bug content" below.

| Action | When | Needs QA approval? |
|---|---|---|
| A. Create Testlane BUG | As soon as an execute run ends with `failed` cases (called by qa-issue-run; don't wait for other issues or Gate 2) | Yes: ask in chat, create the ones QA picks |
| B. Jira comment + tag Dev | When QA asks | Yes: draft first, post when QA says "post" / "đăng" |
| C. Re-test → BUG Done | When QA reports that Dev fixed it: Done only after the bug's cases pass again | **No**, don't ask again |
| D. Jira Q&A comment + tag Dev | Unsent open `Q` or unanswered `A` (Gate 1, or a short message when Gate 1 auto-passes) | Yes, always (also for assumptions only): post when QA says "post" / "đăng" |

## 1. Collect bugs

Input: issue key, optionally a list of cases (Testlane ids). Read:
- `runs/<KEY>/results.md` (`### Bug drafts`), `testcases.draft.json` (preconditions, steps, expected, `scopeRef`, `source`), `testcases.json` (real status), `analysis.md` (BR table), `evidence/<KEY>/`.
- No local files: read the cases from Testlane (`list_test_cases` by task) and their `actualResult`.

Picking bugs:
- Only `failed` cases. Skip cases labelled `expected-unconfirmed` or carrying an unanswered `Q` code (no one has confirmed the expected, so no bug), unless QA names them explicitly.
- Several cases failing from the same observed cause (same actual, same step) → **one** bug.
- Expected must cite a `BR`. A case that only points to `IA`/`R` cites the BR that regression protects; if no BR fits, ask QA, don't invent one.

## 2. Bug content (shared by A and B)

Write in English unless QA asks otherwise. Each bug has **only** these parts (the `@<Dev>` line is for the Jira comment only). No environment, severity, root-cause analysis, fix suggestion, TC ids or greetings:

```
@<Dev>

## QA report

**Bug 1: <short title: where + symptom>**
- Precondition: <concrete data/state in one line: id, value, config>
- Steps:
  1. <action>
  2. …
- Actual: <what was observed, exact number/string/HTTP status>
- Expected (BR2): <correct behavior per BR2>
- Evidence: [image: evidence/<KEY>/<file>.png]

**Bug 2: …**
```

Layout rules:
- One `## QA report` heading per message, above the first bug. No summary table.
- The whole `Bug N: <title>` line is bold. Every field sits one level under it as a bullet; numbered steps sit one more level under `Steps`. Indent exactly (2 spaces per level) so the list renders nested.
- Precondition is one line. Several items → join with `;`.

Style, so the Dev's agent can reproduce right away:
- One action per step, in order, with concrete input values. No "check" or "verify".
- Actual and Expected are short, parallel sentences (same subject, different result). Not "displays incorrectly": say what is wrong.
- Precondition holds only what is needed to reproduce, on one line. Don't repeat it in Steps.
- Images: only ones that prove Actual, at most 2 per bug, in the `Evidence` line of that bug. No image → drop the line.

**Dev to tag (B and D):** `dev` in `runs/<KEY>/state.json` (saved at analysis, before the ticket may move to QA). Don't read the assignee at posting time. No `dev` saved → the Jira issue assignee (`getJiraIssue` → `assignee.accountId`). QA can still change who is tagged when approving the draft. No assignee, or QA wants someone else → QA gives a name/email, look it up with `lookupJiraAccountId`. Never guess an account id; several matches → ask QA to pick.

## 3A. Create Testlane BUG

Show QA in chat, one message per execute run:

```
## Failed — <KEY>
**Cần bạn:** tạo Testlane BUG cho bug nào? ("all", "1, 3", hoặc "none")
(section 2 content, without the @<Dev> line; each bug adds `- Cases: <Testlane ids>`)
```

Severity is set from case priority (Critical/High → High, Medium → Medium, Low → Low; data loss, data leak, or main flow blocked → Critical). Don't block: the issue's other steps keep running while QA hasn't answered.

For each bug QA picks:
1. `report_bug` with `testCaseId` = the bug's first failed case (Testlane id in `testcases.json`), `title` = bug title, `description` = HTML of section 2 (without the Dev tag line), `severity`. Do **not** pass `reportTo` (no Slack/Jira) unless QA asks. A bug covering several cases: record the other cases in `bugs.json` only, don't create duplicate bugs.
2. Images: `add_bug_image` for each image of that bug.
3. Write `runs/<KEY>/bugs.json` (`bugId`, `title`, `cases` = Testlane ids, `br`, `evidence`, `severity`, `status: "To Do"`) and the `bugId` on the case in `testcases.json`.
4. Reply in one line: the bug ids created, with case and severity (e.g. `BUG-57 (TC-004, High)`).

## 3B. Jira comment (when QA asks)

Send QA the draft, ending with: `Post to <KEY>, tagging <Dev name>? (tell me what to change, or "post")`. QA edits → redo only that part and resend. **Never post without QA's approval of the exact draft currently shown.** QA approves only some bugs → post only those.

### Posting (after QA approves)

1. **Images:** for each image call `uploadAttachmentToJiraIssue` (via `executeWrite`) **phase 1** with an absolute `filePath` → run the returned `uploadCommand` in the shell → take `fileId` + collection. Skip phase 2 (the image lives in the comment, no separate attachment needed).
2. **Comment:** `addOrEditJiraIssueComment` with `contentFormat: "html"`, exactly the approved draft:
   ```html
   <p><span data-type="mention" data-user-id="<accountId>">@<Dev name></span></p>
   <h2>QA report</h2>
   <p><strong>Bug 1: <title></strong></p>
   <ul>
     <li><p>Precondition: …</p></li>
     <li><p>Steps:</p><ol start="1"><li><p>…</p></li><li><p>…</p></li></ol></li>
     <li><p>Actual: …</p></li>
     <li><p>Expected (BR2): …</p></li>
     <li><p>Evidence:</p></li>
   </ul>
   <figure data-type="media-single" data-layout="center" data-width="60" data-width-type="percentage"><div data-type="media" data-media-type="file" data-id="<fileId>" data-collection="<collection>" data-alt="<file>.png"></div></figure>
   ```
   Escape `<`, `>`, `&` in content. `<h2>QA report</h2>` appears once; each image follows its bug's list. No image → drop the Evidence item.
3. Image upload fails → post the text only if QA agrees to post without images; otherwise stop and report.
4. Add to that bug in `runs/<KEY>/bugs.json`: `commentId`, `postedAt`, `dev`.
5. Tell QA: issue link, comment id, number of bugs posted.

## 3C. Dev reports a fix → re-test → BUG Done

QA (or a Dev message QA pastes) says a bug (`BUG-…`), an issue (`<KEY>`), or "all fixed" is fixed: **don't ask again**. A BUG goes `Done` only after its cases pass again, so a fix that didn't work keeps the same bug (and its fix/reopen history) instead of a duplicate.
1. Find the bugs: by id; by key, every bug in `runs/<KEY>/bugs.json` not yet `Done` (no file → take `bugId` from the task's cases via `list_test_cases`). Can't tell which bug → ask exactly one question.
2. Mark them `devFixedAt` in `bugs.json` (Testlane status unchanged), and the flow re-runs each bug's cases with their original steps as a "re-run after Dev fix" (`qa-issue-run`).
3. After the re-run, per bug:
   - Every case of the bug `passed` → `update_bug` with `status: "Done"`, change no other field; `bugs.json` `status: "Done"`, `doneAt`. A bug that already has a Jira issue (created with `reportTo: jira`) has its status owned by Jira: still set it, but tell QA the Jira webhook may overwrite it.
   - Any case still `failed` → leave the BUG open (not Done), add `retestFailedAt` + the new actual to `bugs.json`, and show it to QA in chat as "BUG-… still fails after the fix: <actual>". Don't offer a new BUG for that case; QA decides whether to tell Dev (3B).
4. Reply in one line: which bugs are Done, which still fail.

## 4. Q&A comment for Dev (D)

Source: `runs/<KEY>/decisions.md`, `Q` and `A` rows with an empty answer column **whose code is not yet in `qaComments[].codes` of `runs/<KEY>/state.json`** (never resend a code). `qa-issue-run` shows the draft at Gate 1, or in a short `## Assumption — <KEY>` message when Gate 1 auto-passes but unsent `A` remain; called alone, show the draft the same way. **Always ask before posting**, including an assumptions-only comment. The comment holds **only** the Q and A report, in English: no greeting, no context, no case ids, no internal codes for sources (`AC2`, `kb_id`): write the source in plain words or leave it out.

```
@<Dev>

## QA questions — <KEY>

**Q1: <question answerable yes/no or by picking one option>**
- Proposed: <answer> (<plain source, e.g. "per Dev comment 2026-12-01">)

**Q2: …**

**Assumptions**
- A1: <assumption>
- A2: …
```
- Keep the `Q`/`A` codes from `decisions.md` so the Dev's answer maps back. No `Q` → only the Assumptions block (still asked first); no unsent row → nothing to send.
- Rendering and indentation as section 2. Dev to tag: as in section 2. Ask: `Post to <KEY>, tagging <Dev name>? (tell me what to change, or "post")`; never post a draft QA has not approved as shown.
- Posting: `addOrEditJiraIssueComment`, `contentFormat: "html"`, same mention/heading HTML as 3B, each question `<p><strong>Q1: …</strong></p><ul><li><p>Proposed: …</p></li></ul>`, assumptions one `<ul>`. Then append `{commentId, postedAt, dev, codes: [...]}` to `qaComments` in `runs/<KEY>/state.json`. QA says "không" / "no" → append `{declined: true, codes: [...]}` so the same codes are not offered again.
- **Answers:** when QA says the Dev replied (or pastes it), read the issue's newer comments with `getJiraIssue` (read only), write each answer into the `Trả lời` column of `decisions.md` (who, date, verbatim), then `qa-issue-run` continues as in "Khi người dùng trả lời".

## Boundaries

- Only **add** new comments. Don't change the issue's description, fields, status, labels or assignee; don't create new Jira bug issues; don't edit other people's comments. Edit your own comment only when QA asks, and show QA first.
- `report_bug` only after QA picks in 3A. `update_bug` only to set Done in 3C after the re-test passes (or edits QA asks for). Don't change case status by hand: `report_bug` marks the case failed itself.
- No credentials, tokens or real customer data in comments or images. An image with sensitive info → tell QA before uploading.
