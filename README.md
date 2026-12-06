# Coyot Pulse · pulse.coyot.ai

Coyot Pulse is the live-session companion for **Coyot AI**. It does two things:

1. **⚡ Live quizzes.** The host projects a game PIN and QR code. Players join on their phones. Questions are timed, faster correct answers earn more points, and a live leaderboard leads to a podium at the end.
2. **💬 Session feedback.** A one-question-per-screen feedback poll to send after every session. One permanent link always opens the current poll.

Both support **client branding**: client logo, co-branded or white-label, and an accent colour picked from the logo automatically.

| Page | URL | Who uses it |
|---|---|---|
| Join a quiz | `pulse.coyot.ai` (or `?pin=123456` from the QR code) | Participants |
| Feedback | `pulse.coyot.ai/feedback.html` (or `?p=<poll id>`) | Participants |
| Big screen | `pulse.coyot.ai/host.html?pin=…` (opened from admin) | Trainer / projector |
| Admin | `pulse.coyot.ai/admin.html` | Coyot team (admin password) |

## How it's hosted

Everything runs on **your own server (AIC cloud)**:

- A small Node.js server ([server/server.mjs](server/server.mjs)) serves the website.
- It pushes live updates to phones over WebSockets.
- It stores data in a single SQLite file.

There are no third-party databases, usage limits or per-player costs.
**→ Deployment steps: [DEPLOY.md](DEPLOY.md)**

**Capacity:** tested with **300 and 1,000 simulated players** with zero errors. New questions reached every phone in under 25 ms, and answers were saved in about 2 ms.

Results can also be copied into a **Google Sheet** automatically. See [Google Sheet sync](#google-sheet-sync).

---

## Run it locally

```bash
npm install
```

```bash
ADMIN_PASSWORD=localtest123 npm start
```

Then open http://localhost:8080/admin.html.

**Demo mode:** opening the HTML files from a plain static server (or from GitHub Pages) runs the app in demo mode. Data stays in that browser only, which is handy for a quick look.

---

## Day-to-day use

**Running a quiz**
1. Go to Admin → ⚡ Live quizzes → **+ New quiz** (or **Duplicate** an old one).
2. Add questions. Each question has a type (multiple choice with 2–6 answers, true/false, or an *opinion poll* with no right answer), a time limit (5–120s), points (standard, double or none) and an optional image.
3. Click **▶ Host live** on the projector. Players scan the QR code or enter the PIN at pulse.coyot.ai.
4. Press **Space** or **→** to move forward: Start → question → reveal → leaderboard → next question → podium. Click a name in the lobby to remove that player.
5. At the end, click **Results CSV** to download the full leaderboard.

**Collecting feedback**
1. Before the session, go to Admin → 💬 Feedback → **+ New poll**. Leave *Make this the current poll* on.
2. Set this permanent link once in **Zoom → Settings → In Meeting (Advanced) → end-of-meeting survey (third-party)**: `https://pulse.coyot.ai/feedback.html`. Attendees then land on the poll automatically when the meeting ends.
3. Google Meet and Teams don't do this automatically. For those, put the link in the invite or chat, or add the QR code to your closing slide.
4. Click **📈 Responses** to see averages, NPS, charts, comments and a CSV export.

## Google Sheet sync

1. Create a Google Sheet and open **Extensions → Apps Script**.
2. Paste in [`sheet-sync/Code.gs`](sheet-sync/Code.gs).
3. **Deploy → New deployment → Web app.** Set *Execute as:* **Me** and *Who has access:* **Anyone**, then copy the `/exec` URL.
4. In Pulse, go to **Admin → Settings → Google Sheet sync**, paste the URL, then click **Save** and **Send test row**.

The Sheet then fills in these tabs: **Feedback · <session>** (one row per participant), **All Feedback** (one row per answer, ready for pivot tables) and **Quiz Results** (one row per player per finished game).

## Scoring

A correct answer earns `points × (1 − (seconds taken ÷ time limit) ÷ 2)`. An instant answer gets the full points, and one at the buzzer gets half. Answer times are stamped by the server, and only the host can change scores.

## Security

- The admin area is protected by `ADMIN_PASSWORD`. Sign-in lasts 30 days on that device, and repeated wrong guesses are rate-limited.
- Players get an anonymous ID automatically and can only join, answer once per question while it's open, and read their own game.
- Quiz answer keys and feedback responses are readable only by admins.
- Server code, data and config files are never served to the browser.

## Files

```
index.html  host.html  feedback.html  admin.html   the four pages
js/db.js            data layer (server · demo · optional Firebase)
js/ui.js            shared helpers          css/stage.css  audience styles
server/server.mjs   the self-hosted server  server/backup.mjs  daily backup
server/loadtest.mjs simulate N players      deploy/nginx-pulse.conf  HTTPS proxy
Dockerfile  docker-compose.yml  .env.example
sheet-sync/Code.gs  Google Sheet copy (Apps Script)
firestore.rules     only if you ever use the optional Firebase backend
```
