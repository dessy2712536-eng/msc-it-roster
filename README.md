# GCTU · MPhil/MSc Information Technology · January 2026 Cohort — Class Portal

| Page | Who | What it does |
|---|---|---|
| `index.html` | Students | Enter index number + 6-digit PIN → thesis topic, next class, attendance ring, attendance per course, every class, timetable; confirm name & index, add emails, report an issue |
| `admin.html` | Class reps (2 admins) | Take the register (Present / Absent / Excused), edit or delete past classes, record class contributions, see students & emails, reset student PINs, thesis topics (PDF), textbook chapters (CSV), read feedback, download Excel |

Every issue a student reports is **emailed to both admins** and listed on the Feedback tab.

**Student PINs.** After entering their index number, each student creates a 6-digit PIN on their first visit and enters it every time after that. Their attendance, details and thesis topic are only shown, and can only be changed, with the PIN. PINs are stored as salted hashes on the `PINs` tab, so nobody can read them. Five wrong tries lock that index for 15 minutes. "Forgot PIN?" emails the admins, who reset it on **Students → Reset PIN**, and the student then creates a new one.

**Supervisors.** The `Supervisors` tab (Index No., Name, Supervisor, Co-Supervisor) is shown to each student on their portal and on the admin Thesis tab. Edit the tab to change an allocation; no redeploy needed.

**Textbook chapters (IT Project and Change Management).** The `Chapters` tab (Index No., Name, Course, Textbook, Chapter No., Topic) gives each student one chapter to present. Students see it on their portal; admins see everyone on the **Chapters** tab and can download a PDF or CSV for the Professor. Edit the tab to change an assignment; no redeploy needed.

**Thesis topics.** Students choose MPhil or MSc and enter their thesis topic, which is saved on the `Thesis` tab. Admins see all topics on the **Thesis** tab and can download a PDF (Date, Index No., Full Name, Programme, Thesis Topic) filtered by programme or submission status.

**Contributions (class levies).** Admins record payments on the **Contributions** tab, edit or delete them from a student's **View History**, and download a PDF or Excel statement to share with the class. **Print / Download** can also list only the students who have paid, or only those who have not, as a PDF or a JPG (part-paid students are on both: the paid list shows only the amount they sent, the other shows their balance). Students see the totals, everyone's payment status and the transactions on their portal, read-only and behind their PIN. **Settings** changes the levy's name, target and optional fixed amount per student (use it when not everyone will pay), the network, merchant name, ID and mobile number shown under **How to pay**, or starts a new levy for the next collection.
- `Levies` tab: one row per levy; the last row is the current one. The share is the target divided by the students on the Master List, rounded up to the next pesewa, unless a fixed amount is set in the `Rounded Share (GHS)` column.
- `Payments` tab: one row per payment. `Paid Via` says whether mobile money went to the merchant ID or the mobile number. Deleted payments stay there marked `Deleted` and stop counting. Every change is also written to the `Log` tab.
- `Expenses` tab: one row per thing the money was spent on. Admins type them under **Expenses** on the Contributions tab, which takes them off the money collected and makes a JPG or PDF breakdown for the class. Students don't see expenses on their portal.
- Classmates never see index numbers or payment notes, and the shared statements leave them out, because an index number without a PIN can be claimed by whoever enters it first.

No student data lives in this repository — it is all in a private Google Sheet reached through Apps Script.

```
Students  ─▶ index.html ─┐
                          ├─▶ Apps Script web app ─▶ Google Sheet (private) ─▶ email to class rep
Class reps ─▶ admin.html ─┘       (email + password per admin)
```

## Files
```
index.html            student portal
admin.html            class rep (register, students, feedback)
config.js             ← paste the Apps Script web app URL here
assets/app.css        design tokens + components
assets/common.js      shared helpers
assets/contributions.js  contribution totals, progress bar and Excel statement
assets/pdf.js         PDF downloads
assets/timetable.js   2nd-semester timetable (courses, lecturers, times, venues) — edit if it changes
assets/gctu-logo.png  ← add the GCTU logo (see assets/LOGO-README.txt)
backend/Code.gs       paste into the Google Sheet's Apps Script
```

## Setup (one time)
1. Google Sheet → **Extensions → Apps Script** → paste `backend/Code.gs` → Save.
2. **Project Settings → Script properties** — add one property per admin. Property = the admin's email, Value = their password. Feedback emails go to every admin listed (optional `NOTIFY_EMAIL` overrides). Admin emails and passwords live only here, never in the repo.
3. In the editor choose the **setup** function → **Run** → allow permissions (Sheets + send email). This creates the Sessions, Attendance, Register, Feedback, Levies, Payments and other tabs.
4. **Deploy → New deployment → Web app** · Execute as **Me** · Access **Anyone** → copy the URL.
5. Paste the URL into `config.js`. Add `assets/gctu-logo.png`.
6. Upload everything to the GitHub repo → **Settings → Pages → main / root**.

## Updating the back end later
Deploy → Manage deployments → ✏️ → Version: **New version** → Deploy (URL stays the same). Never upload over `config.js`.
