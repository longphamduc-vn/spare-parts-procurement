# Learning from each exchange

At the end of every exchange, before the final reply: did anything happen that the next session
should know? A lesson is a correction by the user, a mistake whose cause I found, a non-obvious fact
about the system that cost time, or an approach the user confirmed. Not a lesson: what code, git
or an existing rule already says; one-off details; anything personal or secret.

1. Put it in the topic file that fits (see the list in `lessons.md`), else `lessons.md`. A new topic
   file only for three or more lessons on one topic, with `paths:` when it is about certain files.
2. Read the file first: sharpen a line that covers it; a contradicting line is replaced.
3. One short imperative line in English, the reason after a colon. No dates, names or session details.
4. Commit only the rule files (`docs(rules): …`).
5. Tell the user in one line, in Vietnamese, what was learned and where.

Keep the always-loaded files (`lessons.md`, `parallel-sessions.md`, this one) short: merge or move
lines to a topic file with `paths:` when one passes ~40 lines.
