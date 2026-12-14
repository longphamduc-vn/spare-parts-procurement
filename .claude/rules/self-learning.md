# Learning from each exchange

The rules grow from the work. At the end of every exchange, before the final reply, ask:
did anything happen that the next session should know?

## What counts as a lesson
- The user corrected me (wording, scope, a wrong assumption, a decision I should have asked about).
- Something I did was wrong or wasted effort, and I found out why (a check that would have caught it).
- A non-obvious fact about the system that cost time to discover (how a service really behaves,
  where data really comes from, a trap in the data).
- The user confirmed an approach that was not obvious ("yes, do it this way").

Not a lesson: what the code, git history or an existing rule already says; a one-off detail of
this task; anything personal, secret or machine-specific (those go to private memory, if anywhere).

## How to record it
1. Pick the rule file whose topic fits (`frontend-ui.md`, `i18n.md`, `config-and-hardcode.md`,
   `sample-data.md`, ...). If none fits, use `lessons.md`. A new topic file only when three or
   more lessons share a topic; give it `paths:` when it is about certain files.
2. Read the file first. If a line already covers it, sharpen that line instead of adding one.
   If the lesson contradicts a line, replace the line (the newer decision wins).
3. Write one short, imperative line in English, with the reason after a colon or dash, e.g.
   `- Ask before removing an API nobody calls: "not used yet" is not "unused".`
   No dates, names of people or session details.
4. Commit only the rule files: `docs(rules): <the lesson in a few words>`, then push like any change.
5. Tell the user in one line, in Vietnamese, what was learned and where it was written.

Keep each file short: when one passes ~60 lines, merge or drop lines that no longer earn their place.
