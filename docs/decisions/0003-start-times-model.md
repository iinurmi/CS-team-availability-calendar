# 0003. Availability = match start times, stored per slot

Date: 2026-12-01 · Status: Accepted

## Context
In the old spreadsheet, columns 17:00–21:00 were possible **start times** of a match, and players usually marked "from X onwards". Sometimes it's "18–19 works, 20 doesn't".

## Decision
- A season defines its own list of start times and game days.
- Each answer is stored per member, date and start time as `yes` or `no`. A missing row means "not answered", which reminders need.
- The UI's default tap means "this time and all later ones". "Pick one" toggles single times.
- Saving a day replaces all of that day's slots in one go.

## Consequences
- The team view and the reminders API are simple counts per slot.
- If a season's start times are edited, answers for removed times stay in the database but are hidden.
- Match bookings (a chosen slot vs. an opponent) are not modelled yet. Add them as a separate table, not by changing availability.
