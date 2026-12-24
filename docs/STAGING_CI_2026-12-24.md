# PR #155 — Staging CI correction, 24 December 2026

Run 51646430330 for remote head 9de74ea9dcacd2a879997d2cbcfb09e388d19095: 597 passed, 3 failed, 1 flaky. Build, Pages verification, focused units and React preview CI passed. No merge or production rollout.

- Explicit create: the old assertion checked the heading after the mock already finished. The UI intentionally focuses Share invite on successful creation. A held synthetic RPC now checks the heading while the request is pending, exactly one creation, then focus on Share invite when the status confirms success.
- Completion: a legacy `scale(.92)` on the actual 44px button shrank the click target. WebKit red test measured 40.47998px with the pointer held. Keep the button still and animate only its mark, respecting reduced motion. The regression checks the actual hit box during the press as well as after the acknowledgment, not a rounded or relaxed dimension.

Local verification of the follow-up: Pages build reproduced, smoke passed, 68/68 unit, 8/8 Chromium and 8/8 WebKit targeted cases at 390 and 1280px (including the explicit onboarding, focus restoration and reduced motion). Both confirmation measurements were 44×44 in both engines. Firefox is pending CI; Linux browsers use synthetic fixtures, not a physical phone or live Telegram. The previously deployed protected demo has not yet been replaced by this follow-up. Staging-only; no database, authorization or real messages changed.
