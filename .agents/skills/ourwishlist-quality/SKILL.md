---
name: ourwishlist-quality
description: Check OurWishlist changes and prepare an evidence-based handoff across assistants.
---
Read PROJECT_STATE.md and NEXT_TASKS.md, then docs/AI_WORKFLOW.md and only relevant source sections.
Preserve user edits. Work in a separate branch from current staging if present, otherwise current origin/main.
Use docs/TEST_COVERAGE.md to choose meaningful checks; npm test is required after changes.
Run React build and category fixture checks when affected. Distinguish mocked browser checks from real Supabase and physical Telegram devices.
Use cached text only while its hash remains current. Never reuse test results after relevant changes.
Do not publish secrets, mutate production, send bulk messages or merge main without explicit authorization.
Report changed files, commands and results, known failures, branch and unresolved handoff tasks.
This is original project instruction text; no third-party skill content is vendored.
