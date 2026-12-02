# Read-only API (for bots and AI)

Authenticate with `Authorization: Bearer <api key>`. Create keys in Admin → API keys. Dates are `YYYY-MM-DD` in the team's time zone. Times are match **start** times (`HH:MM`).

## `GET /api/v1/reminders?days=7`

The ready-made input for reminder messages, covering today plus N days.

```json
{
  "team": { "name": "Our team", "min_players": 5, "timezone": "Europe/Helsinki" },
  "from": "2026-08-03", "to": "2026-08-09",
  "members_missing_days": { "Player3": ["2026-08-05", "2026-08-06"] },
  "discord_usernames": { "Player3": "_player3" },
  "best_slots": [ { "date": "2026-08-09", "time": "20:00", "count": 6, "available": ["..."] } ],
  "days_without_enough_players": ["2026-08-04"]
}
```

## `GET /api/v1/overview?from=&to=` or `?days=14`

The full grid for the active season: the one an admin made active, otherwise the season running today, or the next one.

```json
{
  "season": { "id": 1, "name": "Fall 2026", "start_date": "...", "end_date": "...", "slot_times": ["17:00", "..."], "weekdays": [1,2,3,4,5,6,7] },
  "min_players": 5,
  "days": [
    {
      "date": "2026-08-09", "weekday": 7,
      "slots": [ { "time": "20:00", "count": 6, "available": ["A", "B"], "enough": true } ],
      "answered": ["A", "B"], "not_answered": ["C"]
    }
  ],
  "best_slots": [ { "date": "2026-08-09", "time": "20:00", "count": 6, "available": ["..."] } ],
  "discord_usernames": { "A": "_a_player" }
}
```

`discord_usernames` maps a member's name to their Discord username, only for members who have set one. To ping someone in Discord, write `@` + the username (e.g. `@_a_player`). Members missing from the map have no username: write their plain name.

## Example AI prompt for a reminder

> Call `/api/v1/reminders?days=7`. Write a short, friendly message to the team chat that tags the players in `members_missing_days` (as `@username` from `discord_usernames` where available) and lists the top three `best_slots`.
