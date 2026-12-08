<p align="center">
  <img src="public/logo.svg" alt="RamConnect logo" width="88" />
</p>

<h1 align="center">RamConnect</h1>

<p align="center">
  <b>Farmingdale State College's club platform, rebuilt.</b><br />
  Find clubs, RSVP to events, chat with members, and run a club's money and paperwork, all in one place.
</p>

<p align="center">
  <a href="https://bcs430-senior-project.web.app"><b>Open the live app →</b></a>
  &nbsp;·&nbsp; <a href="USER_GUIDE.md">User guide</a>
  &nbsp;·&nbsp; <a href="CONTRIBUTING.md">Contributing</a>
</p>

<p align="center">
  <img src="docs/screenshots/clubs.png" alt="The Clubs page" width="900" />
</p>

---

## About

RamConnect (formerly *NewRamCentral*) replaces **RamCentral**, the outdated system Farmingdale students and
staff use to manage clubs. It was built by a team of five for **BCS 430, Senior Project** at Farmingdale
State College.

Students can find and join clubs that fit their major, RSVP to events and check in with a QR code, chat with
their clubs, and follow campus news. Club officers can run everything from one club page: announcements,
events, members and roles, budget requests and the required paperwork. Staff in the Office of Student
Activities get a Command Center to approve clubs, money, rooms and trips, moderate chat and review an audit
trail of every action.

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/login.png" alt="Login" /><br /><sub><b>Sign in</b> with your Farmingdale email</sub></td>
    <td width="50%"><img src="docs/screenshots/club-page.png" alt="Club page" /><br /><sub><b>Club page</b>: about, announcements and officer tools</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/events.png" alt="Events page" /><br /><sub><b>Events</b> across campus, with RSVP, spots left and members-only events</sub></td>
    <td><img src="docs/screenshots/club-events.png" alt="Club events with who's going" /><br /><sub><b>Club events</b>: search and date filters, who's going</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/checkin.png" alt="QR check-in" /><br /><sub><b>QR check-in</b> with live attendance and an attendance download</sub></td>
    <td><img src="docs/screenshots/chat.png" alt="Club chat" /><br /><sub><b>Club chat</b>: reactions, polls, announcement cards and Report</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/finances.png" alt="Club finances" /><br /><sub><b>Club finances</b>: yearly SGA budget and spending requests</sub></td>
    <td><img src="docs/screenshots/expense-history.png" alt="Expense history" /><br /><sub><b>Expense history</b> by school year, with filters and Excel export</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/news.png" alt="News and campus calendar" /><br /><sub><b>News & campus calendar</b>, updated daily from farmingdale.edu</sub></td>
    <td><img src="docs/screenshots/settings.png" alt="Settings" /><br /><sub><b>Settings</b>: light/dark, accent colors, text size and background photos</sub></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/command-center.png" alt="Command Center" /><br /><sub><b>Command Center</b> for Staff: stats, approvals and recent activity</sub></td>
    <td><img src="docs/screenshots/moderation.png" alt="Reported messages" /><br /><sub><b>Chat moderation</b>: the conversation, the sender's history and actions</sub></td>
  </tr>
</table>

<p align="center"><b>On phones</b></p>
<p align="center">
  <img src="docs/screenshots/phone-clubs.png" alt="Clubs on a phone" width="250" />
  &nbsp;
  <img src="docs/screenshots/phone-chat.png" alt="Club chat on a phone" width="250" />
  &nbsp;
  <img src="docs/screenshots/phone-events.png" alt="Events on a phone" width="250" />
</p>

## Features

### For students
- **Find clubs:** search and filter every active club, browse all 72 Farmingdale clubs, and get
  recommendations based on what students in your major join.
- **Join clubs:** join right away, or request to join clubs that need officer approval.
- **Your Clubs page:** your clubs, your RSVPs, pending requests, recommendations and a club calendar, in an
  order you can drag to rearrange.
- **Events:** RSVP (or join the waitlist when an event is full), see who's going, and check in by scanning
  the event's QR code. Past events stay on each club's page, labeled by semester.
- **Club chat:** messages, reactions (hover on a computer, double-tap on a phone), polls, and announcement
  cards. Report a message from the reaction bar.
- **News & campus calendar:** Farmingdale news and events in one place, with a short daily summary.
- **Make it yours:** light or dark mode, four accent colors, text size, and your own background photos. All
  saved to your account.

### For club officers
- **Run the club page:** edit club info, post announcements (also shared in the chat) and create events with
  a background, public or members-only visibility, and an optional spot limit.
- **Check-in & attendance:** open check-in at the door, watch who's arrived, and download attendance.
- **Members & roles:** approve members and assign President, Co-President, Vice President, Secretary,
  Treasurer and Officer roles, each with its own permissions. Presidency can be handed off safely.
- **Money:** see the club's yearly SGA budget (it resets every August), request spending, upload receipts,
  track extra funds, and review the full expense history by school year, then export it to Excel.
- **Paperwork:** new-club applications, constitution upload, re-registration, officer trainings, trip
  requests and room bookings.

### For Staff (Office of Student Activities)
- **Command Center:** quick stats and one approval queue for new clubs, spending, budgets, rooms, trips and
  Staff accounts.
- **Clubs & money:** a master club directory, campus budget, per-club allocations and average attendance.
- **Chat moderation:** each report shows the conversation around the message and the sender's history.
  Staff can remove the message, warn the person, or mute them in one club or all clubs for 24 hours, 7 days
  or 30 days. The person sees what happened and why.
- **Audit trail:** every Staff action, with who did it and when.

## Tech stack

| Part | What we use |
|---|---|
| Front end | React 18, Vite, React Router, Lucide icons |
| Back end | Firebase Authentication and Cloud Firestore, protected by role-based security rules |
| Hosting | Firebase Hosting |
| Campus news | A GitHub Actions job that runs daily, reads farmingdale.edu (Node.js + Cheerio) and writes a summary with the Claude API |
| Extras | `qrcode` for check-in codes, `write-excel-file` for Excel exports |

There's no separate server. The app talks to Firestore directly, and `firestore.rules` decides who can read
and change what, so every permission (like "only the Treasurer can log an expense") is enforced by the
database, not just hidden in the app.

## Getting started

### 1. Set up Firebase
1. Create a project at [console.firebase.google.com](https://console.firebase.google.com).
2. Turn on **Authentication → Email/Password**.
3. Create a **Firestore database** in production mode.
4. In **Project settings → Your apps**, add a web app and copy its config values.

### 2. Configure and run
```bash
git clone https://github.com/UiDonz/ramcentral-web.git
cd ramcentral-web
npm install             # then create a .env file (below)
npm run dev             # opens on http://localhost:5173
```

Create a file named `.env` in the project folder with these values from your Firebase web app. It's
ignored by git, so your keys never get committed:
```
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
```

### 3. Deploy
```bash
npm install -g firebase-tools
firebase login
firebase use --add                              # pick your project
firebase deploy --only firestore                # security rules + indexes
npm run build && firebase deploy --only hosting # the web app
```

### 4. Campus news (optional)
`.github/workflows/scrape-news.yml` runs `scripts/scrape-news.js` every day and can also be started by hand
from the **Actions** tab. Add two repository secrets for it:
- `FIREBASE_SERVICE_ACCOUNT_JSON`: a Firebase service account key (as JSON)
- `ANTHROPIC_API_KEY`: used to write the daily summary

### Staff accounts
Everyone signs up as a student. Someone who signs up as Staff is held as a request until an existing Staff
member approves it in the Command Center. For the very first Staff account, set `role: "faculty"` on that
user's document in Firestore.

## Project structure

```
ramcentral-web/
├── src/
│   ├── pages/          one file per page (Home, ClubDetail, Events, News, AdminDashboard, Settings…)
│   ├── components/     shared pieces (ClubChat, EventRsvp, CheckInPanel, ReportsPanel, money/, paperwork/…)
│   ├── services/       all Firestore reads and writes (clubs, events, messaging, moderation, clubMoney…)
│   ├── data/           fixed rules and lists (money rules, school year, card themes, Farmingdale clubs…)
│   ├── context/        signed-in user and settings
│   └── styles/app.css  the whole design system, light and dark
├── scripts/            the campus news scraper
├── firestore.rules     who can read and write what
├── firestore.indexes.json
└── docs/screenshots/   the images in this README
```

## Data model

| Collection | What it holds |
|---|---|
| `users/{uid}` | Profile, role (student or faculty) and settings |
| `clubs/{clubId}` | Club info, status, budget and member counts |
| `clubs/{clubId}/members/{uid}` | Membership and the person's role in that club |
| `clubs/{clubId}/messages` | Chat messages, reactions, polls and announcement cards |
| `clubs/{clubId}/announcements`, `expenses`, `paperwork`, `trainings` | Club content and records |
| `events/{eventId}` and `attendees/{uid}` | Events, RSVPs, waitlist and check-ins |
| `spendRequests`, `budgetRequests` | Club money requests and their approval steps |
| `tripRequests`, `roomBookings`, `reregistrations` | Club paperwork for Staff to approve |
| `messageReports`, `moderation`, `chatMutes` | Chat reports and Staff actions |
| `schoolNews`, `academicCalendar`, `campusDigest` | Campus news from the daily scraper |
| `auditLog` | Every Staff action |

## What's next

- Farmingdale (MyFSC) single sign-on
- Email and push notifications
- Direct messages and public member profiles
- Tiered Staff/Admin permissions and graduate eligibility tracking
- Automated tests for the app and the security rules
- A dedicated mobile app

## Team

| Name | Role |
|---|---|
| Donovin Bermudez | Back end · Scrum lead |
| Farzaan Patwary | UX/UI design · Front-end development |
| Faisal Aman | Front-end & back-end design · Testing |
| Joel Saravia | Documentation & UX · Back-end development |
| Christopher Romero | Back-end development · Security rules |

<sub>BCS 430 Senior Project · Farmingdale State College · Fall 2026. Screenshots use sample data.</sub>
