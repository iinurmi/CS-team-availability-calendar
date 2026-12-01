# 0007. Login links can be viewed again (stored encrypted)

Date: 2026-12-01 · Status: Accepted (changes the storage part of 0002)

## Context
Under 0002, only a hash of each login link was stored, so a link could be seen only once, when it was created. In practice admins and players lose links and want to look them up again, e.g. to log in on a new phone or resend a link. The maintainer chose "show the same link again" over "make a fresh link on every request".

## Decision
- Keep the SHA-256 hash for checking logins (unchanged).
- Also store the token **encrypted with AES-256-GCM** in `members.link_enc` (migration v3).
- The key is **never in the database**: it comes from `LINK_KEY` (env) or `DATA_DIR/link.key`. The key file is created automatically on first start, with mode 600.
- Members can view **only their own** link (`GET /api/me/link`). Admins can view any member's link (`GET /api/admin/members/:id/link`).
- Players can make a new link for themselves. The old link stops working, and their devices stay logged in.
- An admin's **New link** stays the emergency reset: new link, plus logged out everywhere.
- Links created before this change can't be decrypted. The app reports them as not viewable and offers a new link.
- Shown links are rebuilt from the current `BASE_URL`, so changing the address no longer requires new links.

## Consequences
- Much easier to manage: no more "I lost my link, please make me a new one".
- Weaker than hash-only. Someone with **both** the database and the key (i.e. full server access) can read every link. Database backups alone are safe, because they don't include the key.
- If the key is lost, logins keep working (hash), but links can't be shown until new ones are made.
- If this app ever stores more sensitive data, reconsider and go back to hash-only, with fresh links on request.
