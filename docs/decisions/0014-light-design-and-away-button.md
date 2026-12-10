# 0014. Light design, and Away replaces the "Can't play" button

Date: 2026-12-10 · Status: Accepted (amends 0013)

## Context
The maintainer wanted a cleaner look. Three directions were mocked up (sharper dark, a CS2-style HUD, light and calm). The light one was chosen.

While reviewing the mockups, the ✕ button on each day turned out to be confusing: it looked like "clear", but it meant "can't play this day" (all start times `no`). Since 0013, **Away** with an empty note says the same thing, so the day had two buttons for one idea and they no longer fit on one line on a phone.

## Decision
- **Look:** light background, white cards, blue for available times, orange-red for Away. All colours live as CSS variables at the top of `public/style.css`, and text colours keep at least 4.5:1 contrast. System fonts only (no web fonts: no extra requests, and the CSP stays strict).
- **Time buttons and the Team grid** use 5 per row on every screen size, instead of all times in one row.
- **Buttons per day:** From–to · Away · Clear. The ✕ ("Can't play") button is removed. "Can't play this day" is now Away, with an optional note. **Clear** (was ↺) only shows when the day has an answer.
- **"Rest of week: can't play"** becomes **"Rest of week: away"** and marks the unanswered days as away days.
- **No data change:** days saved earlier with ✕ (all times `no`) stay as they are and still show "Can't play". The API is unchanged: `available: []` still works for bots or scripts.

## Consequences
- Days a player can't play now show up in the Team view under **Away**, instead of silently counting as answered.
- The look is now in one place (the CSS variables), so a dark mode could be added later with a `prefers-color-scheme` block, without touching the screens.
- If players miss the one-tap "can't play", Away could save straight away and open the note box only when asked. That's a small UI change, not a data one.
