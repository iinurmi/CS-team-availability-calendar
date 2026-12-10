# 0013. "Away" days, stored separately from availability

Date: 2026-12-10 · Status: Accepted

## Context
A few times a season, a player knows well in advance that they can't play on a day (a wedding, a trip). They want to mark it as a reminder for themselves, and the team should see it. The existing ✕ ("Can't play") doesn't do this: it stores every start time as `no`, which looks the same as "didn't pick these times" (0003), so the team view can't tell them apart.

## Decision
- A member can mark a **whole day** as **away**, with an **optional** short note (max 80 characters, e.g. "wedding"). Leaving the note empty is fine.
- Stored in a **new table** `away_days (member_id, date, note)` (migration v9), not as a third value in `availability.status`. Changing that column's allowed values would mean rebuilding the main table in SQLite, and 0003 already says new concepts go into their own tables.
- A day is **either** away **or** has start-time answers. Saving one clears the other (`PUT /api/my`, in the same transaction).
- Same permissions as availability: players only their own days, from today onwards. Admins can mark anyone, any day.
- **Who sees what:** the note is private and only returned by `GET /api/my` (the member and admins). Teammates and the `/api/v1` API only see the member's name in the day's `away` list. The public link shows nothing new.
- Away members count as **answered**, so reminder bots don't ping them for that day.
- "Copy last week" and "Rest of week: can't play" leave away days alone.

## Consequences
- The quick ✕ ("Can't play") still exists for everyday "not this day". Away is for the deliberate, announced cases.
- Whole days only. If players later want "away 17:00–19:00", that needs its own change.
- Easy to undo: hide the button and the table can stay.
