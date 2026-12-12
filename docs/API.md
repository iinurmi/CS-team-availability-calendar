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
      "answered": ["A", "B", "D"], "away": ["D"], "not_answered": ["C"]
    }
  ],
  "best_slots": [ { "date": "2026-08-09", "time": "20:00", "count": 6, "available": ["..."] } ],
  "discord_usernames": { "A": "_a_player" }
}
```

`away` lists members who marked the whole day as "can't play". They count as answered, so they are not in `not_answered` (or in `members_missing_days` of `/reminders`). Their private note is never included.

`discord_usernames` maps a member's name to their Discord username, only for members who have set one. To ping someone in Discord, write `@` + the username (e.g. `@_a_player`). Members missing from the map have no username: write their plain name.

## Public availability: `GET /api/public/<token>`

No API key needed: the token from the admin's **Public availability link** (`.../p/<token>`) is the access. It returns only the start times with enough players in the week shown (no names or counts). Days that have passed are included with `"past": true` and no times, so the week can be shown in full. Only game days of a season are listed. A wrong or turned-off token returns `404`.

Per day: `times` = start times that can still be requested, `requested` = times another team has asked for (waiting for an admin), `booked` = times an admin accepted. Who asked is never included.

```json
{
  "team": { "name": "Our team", "timezone": "Europe/Helsinki" },
  "today": "2026-12-03", "week_start": "2026-11-30", "week_end": "2026-12-06",
  "days": [
    { "date": "2026-12-02", "weekday": 3, "past": true, "times": [], "requested": [], "booked": [] },
    { "date": "2026-12-03", "weekday": 4, "past": false, "times": ["20:30"], "requested": ["20:00"], "booked": ["21:00"] },
    { "date": "2026-12-04", "weekday": 5, "past": false, "times": [], "requested": [], "booked": [] }
  ]
}
```

## Match requests: `POST /api/public/<token>/requests`

Another team asks for a start time (or suggests another one). No login: the public link token is the access. Send JSON:

- A start time: `{ "team_name": "Rivals", "date": "2026-12-03", "time": "20:30", "contact": "_rival", "note": "Could we start at 20:45?" }`. `contact` and `note` are optional. The time must be in `times` above (open, not past, not already requested or booked), otherwise `409`.
- Another time: `{ "team_name": "Rivals", "note": "Could you play Thursday?" }`. The note is required.

Limits: team name and contact at most 40 characters, note at most 300. A few requests per address per hour and a daily cap for the team (`429` when exceeded). Returns `{ "ok": true }`. An admin accepts or declines it in the app (see docs/decisions/0016-match-requests.md).

## Example AI prompt for a reminder

> Call `/api/v1/reminders?days=7`. Write a short, friendly message to the team chat that tags the players in `members_missing_days` (as `@username` from `discord_usernames` where available) and lists the top three `best_slots`.
