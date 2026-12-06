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
| Admin | `pulse.coyot.ai/admin.html` | Coyot team (Google sign-in) |

**Stack:** plain HTML + JavaScript with no build step, hosted on **GitHub Pages**. **Firebase** (free Spark plan) handles the database, real-time updates and sign-in. Results can also be copied into a **Google Sheet**.

---

## Try it right now (demo mode)

Until `js/config.js` has your Firebase keys, the app runs in **demo mode**. Data stays in your browser, and tabs in the same browser stay in sync. To try it:

1. Open `admin.html`, create a quiz and click **Host live**.
2. In another tab, open `index.html`, enter the PIN and play.

To run it locally:

```bash
python3 -m http.server 5180
```

Then open http://localhost:5180/admin.html.

---

## Go-live setup (about 20 minutes, one time only)

### 1. Firebase (free)

1. Go to https://console.firebase.google.com → **Add project** → name it `coyot-pulse`. Google Analytics isn't needed.
2. **Build → Firestore Database → Create database.** Choose *production mode*. For the location, pick the region closest to your participants, e.g. `asia-south1` (Mumbai).
3. **Firestore → Rules:** paste the contents of [`firestore.rules`](firestore.rules) and click **Publish**.
4. **Build → Authentication → Get started → Sign-in method.** Enable **Google** and **Anonymous**.
5. **Authentication → Settings → Authorized domains.** Add `pulse.coyot.ai` and `hellocoyot.github.io`.
6. **Make yourself an admin.** Go to Firestore → *Start collection* and name it `admins`. Set the Document ID to your Google email in lower case, e.g. `you@coyot.ai`. Add any field, e.g. `role` = `owner`. Repeat for each teammate.
7. **Project settings (⚙) → Your apps → Web (`</>`)**. Register the app and copy the `firebaseConfig` values into [`js/config.js`](js/config.js). Commit and push.

> The Firebase web config isn't a secret: every Firebase website ships it to the browser. Security comes from `firestore.rules`. Only emails listed in `admins` can create quizzes, host games or read feedback.

### 2. Custom domain: pulse.coyot.ai

1. At your DNS provider for **coyot.ai**, add a record:
   - Type **CNAME** · Name **`pulse`** · Value **`hellocoyot.github.io`**
2. On GitHub, go to **repo → Settings → Pages → Custom domain**, enter `pulse.coyot.ai` and click **Save**. Once the certificate is issued, which usually takes a few minutes, tick **Enforce HTTPS**.

Until the DNS record is live, the site works at https://hellocoyot.github.io/coyot-pulse/.

### 3. Google Sheet sync (optional but recommended)

1. Create a Google Sheet, e.g. *"Coyot Pulse Results"*, and open **Extensions → Apps Script**.
2. Paste in [`sheet-sync/Code.gs`](sheet-sync/Code.gs) and save.
3. **Deploy → New deployment → Web app.** Set *Execute as:* **Me** and *Who has access:* **Anyone**, then click Deploy and copy the `/exec` URL.
4. In Pulse, go to **Admin → Settings → Google Sheet sync**. Paste the URL, click **Save**, then **Send test row**.

The Sheet then fills in automatically:

- **Feedback · <session>**: one row per participant.
- **All Feedback**: one row per answer across every session, ready for pivot tables.
- **Quiz Results**: rank, name, score and correct answers for every finished game.

Everything is also stored in Firebase. You can export it as CSV from the admin console (feedback **Responses → CSV**) or from the host screen when a game ends (**Results CSV**).

---

## Day-to-day use

**Running a quiz**
1. Go to Admin → ⚡ Live quizzes → **+ New quiz** (or **Duplicate** an old one).
2. Add questions. Each question has a type (multiple choice with 2–6 answers, true/false, or an *opinion poll* with no right answer), a time limit (5–120s), points (standard, double or none) and an optional image.
3. Click **▶ Host live** on the projector. Players scan the QR code or enter the PIN at pulse.coyot.ai.
4. Press **Space** or **→** to move forward: Start → question → reveal → leaderboard → next question → podium.

**Collecting feedback**
1. Before the session, go to Admin → 💬 Feedback → **+ New poll**. Leave *Make this the current poll* on.
2. Set this permanent link once in **Zoom → Settings → In Meeting (Advanced) → end-of-meeting survey (third-party)**: `https://pulse.coyot.ai/feedback.html`. Attendees then land on the poll automatically when the meeting ends.
3. Google Meet and Teams don't do this automatically. For those, put the link in the invite or chat, or add the QR code to your closing slide.
4. Click **📈 Responses** to see averages, NPS, charts, comments and a CSV export.

**Client sessions:** turn on *Hosted on behalf of a client* in a quiz or poll and upload their logo. Choose co-branded (client × Coyot) or white-label.

---

## Scoring

A correct answer earns `points × (1 − (seconds taken ÷ time limit) ÷ 2)`. An instant answer gets the full points, and one at the buzzer gets half. Wrong answers and no answer score 0. Opinion polls give no points. Scores are calculated on the host's screen from server timestamps. Players can't write their own score: the security rules block it.

## Files

```
index.html        player app: PIN → nickname → play
host.html         big-screen host view (admins only)
feedback.html     feedback poll
admin.html        admin console: quizzes, polls, responses, settings
js/config.js      ← your Firebase keys go here
js/db.js          data layer (Firebase or demo mode)
js/ui.js          shared helpers
css/stage.css     shared styles for audience pages
firestore.rules   database security rules
sheet-sync/       Google Apps Script for the Sheet copy
```

## Free-tier limits (Firebase Spark)

The free tier allows 50,000 reads and 20,000 writes per day. A 10-question quiz with 100 players uses roughly 1,500 writes and 25,000 reads, so expect a few large live games per day for free. For more than that, switch to the pay-as-you-go Blaze plan, which typically costs a few rupees per game.
