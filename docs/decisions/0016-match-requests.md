# 0016. Opponents can request a match time from the public link

Date: 2026-12-12 · Status: Accepted

## Context
The public availability link (0011) shows when we have a full team, but booking a match still happens in a separate chat. Opponent teams want to pick a time right on that page and say something like "could we start at 20:15?" or "could you play Thursday instead?". This is the first time people **without a login** can save data in the app, so it needs clear limits.

## Decision
**A request, not a booking.**
- Tapping a green time on the public page opens a short form. Sending it creates a **request**. An admin accepts or declines it; nothing is booked automatically.
- A separate **"Suggest another time"** button sends a request that isn't tied to a slot (the note is required there).

**What the opponent fills in**
- **Team name**: required, up to 40 characters.
- **Contact** (e.g. a Discord username): **optional**, up to 40 characters. We usually already know who is asking.
- **Note**: optional for a time, required for "another time", up to 300 characters.
- Only times currently shown as available can be requested (not past days, not a time that's already booked).

**What everyone sees**
- **Public page:** a time with an open request shows **Requested**; an accepted one shows **Booked**. No team names, contacts or notes, so a visitor can't see who else is playing us.
- **Team view (players and admins):** requests and bookings show on their day with the team name and note, e.g. "Match vs Team X 20:00 (requested)". Players seeing these was the maintainer's choice.
- **Contact** is shown **only to admins**.
- **Admin:** a **Requests** section at the top of Admin, with a count on the Admin tab. Each request shows the time (or "another time"), team name, contact, note and when it was sent, with **Accept**, **Decline** and **Copy contact**. A booking can be **cancelled** later. Accepting one request for a time declines the other open requests for that same time.

**Storage and security**
- A new table `match_requests` in a new migration (v10): id, date, time (empty for "another time"), team name, contact, note, status (`open` / `accepted` / `declined` / `cancelled`), created and decided timestamps, and which admin decided. Kept separate from availability (as 0013 did for away days).
- Requests can only be sent with a valid public link token, through `POST /api/public/<token>/requests`. **New link** or **Turn off** stops new requests; existing ones stay.
- Rate limits: a few requests per address per hour, plus a daily total for the whole team. Text is length-limited and shown only via `textContent`.
- Declined, cancelled and past requests are deleted automatically after 60 days, so outsiders' text isn't kept forever.
- No notification in this first version: admins see the count in the app. A Discord message (webhook or the bot via `/api/v1`) can come later.

## Consequences
- Scheduling a match can happen without a chat: the opponent asks, an admin confirms in a few taps.
- Anyone with the link can send requests. If it spreads or gets spammed, **New link** stops it; rate limits keep the damage small.
- We store short free text from people outside the team. The limits above keep this small, and nothing needs to be personal (contact is optional).
- Needs: security tests for the new public and admin endpoints (anonymous, wrong token, player 403, admin), logic tests for the limits, an update to `docs/API.md`, and a CHANGELOG entry.
- **Later, not in this version:** Discord notifications, showing bookings in `/api/v1` for bots, and letting the opponent see or cancel their own request.

## Update (2026-12-12)
Admins can also add a booking by hand (`POST /api/admin/requests`), for matches agreed outside the app. It is stored as an accepted request, at any date and start time, and declines open requests for the same time.
