---
name: verify
description: Check SplitBooks before a commit - money tests, partner approval rules on a throwaway database, and the approval screen in a browser. Also covers the check after a deploy.
---

# Verify SplitBooks

Look at the diff first and run only the steps it calls for.

| The diff touches | Run |
|---|---|
| `calc.js`, `tests/` | 1 |
| `supabase/`, `*.sql`, files in this skill folder | 1, 2 |
| `app.html`: approval, transactions, solo mode | 1, 2, 3 |
| Other page changes | 1, then open the changed page and check it |

## Hard limits

- Never run a check against the live Supabase project. It is production and there is no staging copy.
- Never sign in, ask for a password, or send data from `localhost` to Supabase.
- Never edit a check or a migration to get a pass. Report the failure and stop.
- `demo.html` cannot prove the approval flow: it has no second partner and no Reject button. Use step 3.

## 1. Money logic

Run `bash scripts/check.sh` if it exists, otherwise `node --test`.

## 2. Approval rules in the database

```bash
bash .claude/skills/verify/db-check.sh
```

It needs Docker running, or `SB_TEST_DB_URL` pointing to a Postgres on `localhost`. It applies the real approval migrations to a temporary database and deletes it afterwards.

- Expected: the last line is `RESULT 33 passed, 0 failed` and the exit code is 0.
- `NOT RUN` means the rules were not checked. Say so; do not call it a pass.
- If the diff changes a rule on purpose, add or change its line in `approval.sql`, update the minimum count at the end of that file and the number above, and show the user the rule before and after.

The rules it covers:

1. A new entry waits for the other partner. In a solo workspace it is approved by itself.
2. Nobody can approve or reject their own entry, write the approval fields directly, or hand an entry to the partner.
3. Marking as paid keeps the approval. Editing the content clears it.
4. A rejected entry is final: not restored, approved or marked as paid.
5. Another organisation cannot see, add, approve or reject entries.

## 3. Approval screen

1. Serve the repo root: `python -m http.server 8080 --bind 127.0.0.1`. Note its process id.
2. Open `http://127.0.0.1:8080/app.html` in a browser tool and wait for the page to load.
3. Run the contents of `ui-fixture.js` in the page, then `await sbFixture.show()`. It replaces Supabase with test entries in memory.
4. Click the real buttons and read the result with `sbFixture.read()`:

| Action | Expected |
|---|---|
| Start | Card visible, count 2, "1 of your entries" waiting |
| | `mine-1`, `done-1` and `rejected-1` are not in the list |
| Approve on `partner-1` | It leaves the list, count 1 |
| Reject on `partner-2`, accept the dialog | It leaves the list, count 0 |
| `sbFixture.calls` | `approve_transaction` for `partner-1`, `reject_transaction` for `partner-2`, nothing else |
| `await sbFixture.solo()` | Card hidden |

5. Read the dialog and labels against the rules in step 2. A text that promises something the database refuses is a failure.
6. If the diff changed texts, repeat the start state in EN, PL and UK.
7. Check the console for errors. Stop the server by its process id.

This step proves the screen, not the rules. Both steps must pass.

## After a deploy (only when asked, not before a commit)

Wait about 60 seconds, then check that the served page has the new code:

```bash
curl -s "https://splitbooks.pl/app?v=$(date +%s)" | grep -c "<marker of the new code>"
```

The result must be 1 or more. Do not sign in and do not change production data.

## Report

One line per step: `PASS`, `FAIL` or `NOT RUN` with the reason. For a failure, add the expected result, the actual result and the file. Do not commit after a `FAIL`; ask the user after a `NOT RUN`.
