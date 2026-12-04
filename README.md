# E-Learning Platform

**Live site:** https://e-learning--platform-dde92.web.app


Static web app (HTML/CSS/JS) on Firebase Hosting + Firestore + Auth, with Cloudinary for file uploads.
Roles: student, teacher, admin. Everything the browser needs lives in `public/`.

## What's included
- Student: tabbed dashboard, course enrollment, due-date status, submit/resubmit work, grades + feedback, one-attempt quizzes with answer review, YouTube lectures, resources, progress chart, per-course chat, AI study buddy
- Teacher: courses (with codes), assignments (due date, max marks), multi-question quizzes, lectures, resources, edit/delete, grading with feedback, results chart
- Admin: create users, disable/enable, send password-reset email, real per-course student counts, cascade course delete
- Login: role detected automatically, forgot password, show/hide password
- PWA: real offline shell, local icons. Themes: 7 incl. working Ocean Blue, follows OS dark mode on first visit

## Deploy
1. Put your own Firebase web config in `public/firebase-config.js`.
2. `firebase deploy --only firestore:rules,firestore:indexes,hosting`
   (rules file: `firestore-rules`, chat index: `firestore.indexes.json`)
3. Sign in as admin > Maintenance > **Run now** once, so older submissions are linked to their teacher.
4. In the Cloudinary dashboard, restrict the unsigned preset `elearning_uploads`:
   allowed formats (pdf, doc(x), ppt(x), xls(x), txt, zip, images), max file size 20 MB, fixed folder.
   Client checks can be bypassed; the preset is the real protection.

## Security notes
- Students can no longer set their own grade; teachers can change only `grade` and `feedback`.
- Chat sender name/role are checked against the real profile; messages can't be edited.
- Quizzes are graded in the browser, so answers are readable by students. Treat them as practice
  unless you add server-side grading (Cloud Functions, Blaze plan).
- `firebase.json` adds security headers and a **report-only** CSP. Watch the browser console, then
  rename it to `Content-Security-Policy` once nothing is reported.

## Data model changes
- `enrollments/{studentUid}_{courseId}`, `submissions/{assignmentId}_{studentUid}`, `quizResults/{quizId}_{studentUid}`
- `chats.courseId` is `general` or a course id. Old chat messages without `courseId` no longer show.
- Old quiz results (random ids) still display, but students can retake those quizzes once.

## New in v3
Announcements (admin and teacher), live-class schedule, attendance, lecture progress, certificates, badges, quiz timer/shuffle, rubrics, CSV export, admin analytics, mobile bottom navigation. See [SETUP_GUIDE.md](SETUP_GUIDE.md) for deployment steps.
