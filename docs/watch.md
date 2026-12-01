# Smartwatch sync (Galaxy Watch → KaiseHo)

Amma's watch data flows in automatically, with no app of our own to build:

```
Galaxy Watch → Samsung Health → Android Health Connect → Life Dashboard Companion (F-Droid, MIT) → POST /webhooks/health → KaiseHo
```

What arrives, and where it goes:

| From the watch | Stored as |
|---|---|
| Heart rate | One value per minute of her day (re-sends overwrite, never double count); daily average, low, high and 24 hourly averages |
| Resting heart rate | One per day |
| Steps | Health Connect's daily total (phone and watch counted once) |
| Sleep (with stages) | Per session, filed under the day she woke up: total, light/deep/REM/awake, bedtime and wake time |
| SpO2, blood pressure, weight | Normal KaiseHo readings marked `source: "watch"`, checked against her doctor's ranges |

KaiseHo never diagnoses from watch data. It's charted, and mentioned gently in her call ("you slept only 5 hours, did the knee bother you?").

## Server setup

1. In `apps/server/.env`, set `HEALTH_SYNC_TOKEN=<a long random string>`. Optionally set `HEALTH_SYNC_ELDER` (default `eld_lakshmi`).
2. Restart the server.
3. Give the server a public HTTPS address (the phone must reach it), for example with `pnpm tunnel`.

## Phone setup (Life Dashboard Companion)

1. **Health Connect permissions:** allow it to read Steps, Heart rate, Resting heart rate, Sleep, Oxygen saturation, Blood pressure and Weight.
2. **Webhook URL:** `https://<your server address>/webhooks/health`.
3. **Headers for that address:** name `Authorization`, value `Bearer <HEALTH_SYNC_TOKEN>`.
4. Send a **test**. The server log prints `[watch] test ping from the phone ✓`.
5. **Sync now.** The first sync sends the last 7 days. "Send history" can backfill more.

Without HTTPS (same Wi-Fi only): use `http://<laptop IP>:8787/webhooks/health` and turn on **More → Advanced → Allow plain HTTP webhooks** in the app.

## Endpoints

- `POST /webhooks/health`: the app's payloads. Bearer token; optional HMAC `X-Signature` if `HEALTH_SYNC_SECRET` is set. A test ping returns `{ "test": true }`.
- `GET /api/elders/:id/watch?days=14`: daily summaries for the dashboard, plus the one-line call context.

The latest raw payload is kept at `apps/server/.data/health-sync/last.json` (git-ignored) to check the mapping against real data.
