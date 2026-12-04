# E-Learning Platform

**Live Website:** [https://e-learning--platform-dde92.web.app](https://e-learning--platform-dde92.web.app)

Static web app (HTML/CSS/JS) hosted on Firebase Hosting with Cloud Firestore, Firebase Authentication, and Cloudinary for file uploads.

## Features
- **Student Dashboard:** Enroll in courses, track progress, submit/resubmit assignments, take timed quizzes with answer review, watch video lectures, access resources, view schedule & attendance, earn badges & certificates, and use Course Chat + AI Study Buddy.
- **Teacher Dashboard:** Create/manage courses, post assignments with rubrics & due dates, create quizzes, upload lectures & resources, schedule live classes, mark attendance, grade submissions with feedback, post announcements, export CSV reports, and chat with students.
- **Admin Dashboard:** Manage users (create, enable/disable, password reset), oversee courses, post platform-wide or course announcements, and view analytics charts.
- **PWA & Themes:** Installable offline-capable web app with 7 colour themes and text-size controls.

## Project Structure
- `elearning-main/public/` — Frontend web app (`index.html`, `student.html`, `teacher.html`, `admin.html`, JS, CSS, PWA assets)
- `firestore.rules` & `firestore.indexes.json` — Cloud Firestore security rules and composite indexes
- `firebase.json` — Firebase Hosting & Firestore configuration
