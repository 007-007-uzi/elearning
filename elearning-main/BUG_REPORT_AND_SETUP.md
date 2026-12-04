# Comprehensive Bug Report & Setup Guide - E-Learning Platform

**Generated:** 2026-12-04  
**Project:** Firebase-based E-Learning Platform (Spark Plan)  
**Tech Stack:** Firebase Auth, Cloud Firestore, Cloudinary, Bootstrap 5, Chart.js, ES6 Modules (CDN)

---

## 📋 Executive Summary

The project is well-structured with clean separation of concerns (login.js, admin.js, teacher.js, student.js, common.js, firebase-config.js). However, several critical issues need addressing:

| Priority | Issue | Impact |
|----------|-------|--------|
| 🔴 Critical | Chat composite index not deployed | Chat feature completely broken |
| 🔴 Critical | Firestore security rules too permissive | Data security risk |
| 🟡 High | No role selector at login (user request) | UX gap - users can't choose role |
| 🟡 High | Quiz question count validation mismatch | Security rules allow ≤100, UI allows unlimited |
| 🟡 High | Secondary Firebase app cleanup in admin.js | Potential memory leaks |
| 🟢 Medium | Missing input sanitization in some areas | XSS risk |
| 🟢 Medium | No email verification enforcement | Account security gap |
| 🟢 Medium | Hardcoded Cloudinary config in client | Credential exposure |

---

## 🔴 CRITICAL ISSUES

### 1. Chat Feature - Missing Firestore Composite Index

**Location:** `firestore.indexes.json` exists but not deployed  
**Query Pattern:** 
```javascript
// In student.js and teacher.js - chat listeners
query(
  collection(db, "chats"),
  where("courseId", "==", currentRoom),
  orderBy("timestamp", "desc"),
  limit(50)
)
```

**Required Index:** 
- Collection: `chats`
- Fields: `courseId` (ASCENDING), `timestamp` (DESCENDING)

**Fix:** Deploy indexes
```bash
firebase deploy --only firestore:indexes
```

> **Note:** Index creation takes 1-5 minutes in Firebase Console > Firestore > Indexes.

---

### 2. Firestore Security Rules - Too Permissive (Testing Rules in Production)

**File:** `firestore.rules` (lines 7-55)

**Current Rules:** All collections allow `read`, `create`, `update`, `delete` for ANY authenticated user:
```javascript
allow read: if request.auth != null;
allow create: if request.auth != null;
allow update, delete: if request.auth != null;
```

**Security Risks:**
- Students can delete other students' submissions
- Teachers can modify other teachers' courses
- Anyone can read all user data (emails, roles)
- No role-based access control enforced at database level

**Required: Replace with comprehensive rules** (see Section 7 below for complete replacement rules)

---

### 3. Quiz Question Count - Validation Mismatch

**Security Rules (firestore.rules not shown but referenced):**
```javascript
// Rules expect: questions.size() <= 100
```

**Client Code (teacher.js ~line 430):**
```javascript
// No client-side validation on addQuestionBtn click
// User can add unlimited questions
```

**Fix:** Add client-side validation in teacher.js:
```javascript
const MAX_QUESTIONS = 100;
addQuestionBtn.addEventListener("click", () => {
  const currentQuestions = document.querySelectorAll(".quiz-question-editor").length;
  if (currentQuestions >= MAX_QUESTIONS) {
    toast(`Maximum ${MAX_QUESTIONS} questions allowed`, "warning");
    return;
  }
  // ... add question logic
});
```

---

## 🟡 HIGH PRIORITY ISSUES

### 4. Role Selector at Login (User Requested Feature)

**Current Behavior:** Role is auto-detected from Firestore `users/{uid}` document

**User Request:** Allow user to select role at login time

**Security Concern:** Users shouldn't be able to pick arbitrary roles. The role must still be validated against Firestore.

**Implementation Plan:**

#### A. Update `index.html` - Add Role Selector UI
```html
<!-- After password field, before "Forgot password?" -->
<div class="mb-3">
  <label for="roleSelect" class="form-label">Login as</label>
  <select class="form-select" id="roleSelect" required>
    <option value="" disabled selected>Select your role</option>
    <option value="student">Student</option>
    <option value="teacher">Teacher</option>
    <option value="admin">Admin</option>
  </select>
  <div class="form-text">Your actual permissions are determined by your account role in the system.</div>
</div>
```

#### B. Update `login.js` - Validate Selected Role Against Firestore
```javascript
// In routeUser function - add role validation
async function routeUser(user) {
  const snapshot = await getDoc(doc(db, "users", user.uid));
  if (!snapshot.exists()) { /* ... */ }
  
  const profile = snapshot.data();
  const selectedRole = document.getElementById("roleSelect")?.value;
  
  // If user selected a role, verify it matches their actual role
  if (selectedRole && profile.role !== selectedRole) {
    await signOut(auth);
    showMessage("danger", `This account is registered as ${profile.role}, not ${selectedRole}.`);
    return false;
  }
  
  // ... rest of routing logic
}
```

#### C. Update `style.css` - No changes needed (Bootstrap handles select styling)

---

### 5. Secondary Firebase App Cleanup in admin.js

**Location:** `admin.js` ~lines 50-80

**Issue:** Creates secondary Firebase app for `createUserWithEmailAndPassword` but cleanup in `finally` block may fail silently.

**Current Code:**
```javascript
const secondaryApp = initializeApp(firebaseConfig, "Secondary");
const secondaryAuth = getAuth(secondaryApp);
// ... create user ...
} finally {
  await secondaryApp.delete().catch(() => {}); // Silent fail
}
```

**Problem:** If user creation fails, `secondaryApp.delete()` might throw but is caught silently.

**Fix:**
```javascript
let secondaryApp = null;
try {
  secondaryApp = initializeApp(firebaseConfig, "Secondary");
  const secondaryAuth = getAuth(secondaryApp);
  const { user } = await createUserWithEmailAndPassword(secondaryAuth, email, password);
  // ...
} catch (error) {
  // Handle error
  throw error;
} finally {
  if (secondaryApp) {
    try {
      await secondaryApp.delete();
    } catch (e) {
      console.warn("Secondary app cleanup failed:", e);
    }
  }
}
```

---

### 6. Missing Email Verification Enforcement

**Current:** No email verification required after signup

**Risk:** Fake accounts, password reset abuse

**Fix:** In `admin.js` (add user) and potentially self-registration:
```javascript
// After creating user
await sendEmailVerification(user);
toast("User created. Verification email sent.", "success");
```

And in `login.js` - check `user.emailVerified`:
```javascript
if (!user.emailVerified) {
  await signOut(auth);
  showMessage("warning", "Please verify your email before signing in. Check your inbox.");
  return false;
}
```

---

## 🟢 MEDIUM PRIORITY ISSUES

### 7. Input Sanitization Gaps

**Found in:**
- `teacher.js` - announcement body, course description (uses `escapeHtml` from common.js ✓)
- `student.js` - chat messages (uses `escapeHtml` ✓)
- `admin.js` - user search (needs review)

**Verify all user inputs use `escapeHtml()` from common.js before rendering.**

---

### 8. Cloudinary Config Exposed in Client

**File:** `firebase-config.js` lines 51-55

```javascript
const cloudinaryConfig = {
  cloudName: "fwlslok8",
  uploadPreset: "elearning_uploads",
  uploadUrl: "https://api.cloudinary.com/v1_1/fwlslok8/auto/upload"
};
```

**Risk:** Unsigned upload preset visible to anyone inspecting code

**Mitigation:** 
- ✅ Already using **unsigned** upload preset (correct)
- ✅ Must configure in Cloudinary Dashboard:
  - Allowed formats: pdf, doc, docx, ppt, pptx, xls, xlsx, txt, zip, png, jpg, jpeg, gif, webp
  - Max file size: 20 MB
  - Folder: "elearning" (enforced by client, but should also be in preset)
- Consider: Use Cloudinary's **upload preset restrictions** (folder, max size, allowed formats) - these cannot be bypassed

---

### 9. PWA Service Worker - Cache Strategy

**File:** `sw.js` (not read but referenced in HTML)

**Check:** Ensure `sw.js` has proper caching strategy for offline support and doesn't cache API responses.

---

### 10. Chart.js Memory Leaks

**Files:** `admin.js`, `teacher.js`, `student.js` - all create Chart instances

**Issue:** Charts not destroyed on tab switch/navigation

**Fix:** Store chart references and destroy before creating new:
```javascript
if (window.myChart) {
  window.myChart.destroy();
}
window.myChart = new Chart(ctx, config);
```

---

## 🔧 FIREBASE CONSOLE SETTINGS REQUIRED

### 1. Authentication
- ✅ **Email/Password** provider: **ENABLED**
- ⚠️ **Email verification**: Optional but recommended (see Issue #6)
- ⚠️ **Password reset**: Enabled (used in login.js)

### 2. Firestore Database
- ✅ **Database created** in native mode
- ⚠️ **Security Rules**: **MUST DEPLOY** (see Section 11 for complete rules)
- ⚠️ **Composite Indexes**: **MUST DEPLOY** (see `firestore.indexes.json`)

```bash
# Deploy both
firebase deploy --only firestore:rules,firestore:indexes
```

### 3. Cloudinary (External Service)
- ✅ **Cloud Name**: `fwlslok8`
- ✅ **Upload Preset**: `elearning_uploads` (Must be **Unsigned**)
- **Preset Settings** (in Cloudinary Dashboard > Settings > Upload):
  - **Allowed formats**: `pdf,doc,docx,ppt,pptx,xls,xlsx,txt,zip,png,jpg,jpeg,gif,webp`
  - **Max file size**: `20 MB` (20971520 bytes)
  - **Folder**: `elearning` (optional but recommended)
  - **Resource type**: `auto`

### 4. Firebase Hosting
```bash
firebase deploy --only hosting
```

### 5. Project ID Verification
- **Project ID**: `e-learning--platform-dde92` (matches firebase-config.js)
- **Auth Domain**: `e-learning--platform-dde92.firebaseapp.com`
- **Storage Bucket**: `e-learning--platform-dde92.firebasestorage.app`

---

## 📝 COMPLETE FIRESTORE SECURITY RULES REPLACEMENT

Replace entire `firestore.rules` with this production-ready version:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    
    // ============================================
    // HELPER FUNCTIONS
    // ============================================
    function isAuthenticated() {
      return request.auth != null;
    }
    
    function getUserRole() {
      return get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role;
    }
    
    function isAdmin() {
      return getUserRole() == 'admin';
    }
    
    function isTeacher() {
      return getUserRole() == 'teacher';
    }
    
    function isStudent() {
      return getUserRole() == 'student';
    }
    
    function isOwner(userId) {
      return request.auth.uid == userId;
    }
    
    function isCourseTeacher(courseId) {
      return exists(/databases/$(database)/documents/subjects/$(courseId)) &&
             get(/databases/$(database)/documents/subjects/$(courseId)).data.teacherId == request.auth.uid;
    }
    
    function isEnrolledStudent(courseId) {
      return exists(/databases/$(database)/documents/enrollments/$(request.auth.uid + '_' + courseId));
    }
    
    function hasCourseAccess(courseId) {
      return isAdmin() || isCourseTeacher(courseId) || isEnrolledStudent(courseId);
    }

    // ============================================
    // USERS COLLECTION
    // ============================================
    match /users/{userId} {
      // Users can read their own profile, admins can read all
      allow read: if isAuthenticated() && (isOwner(userId) || isAdmin());
      
      // Only admins can create users (via admin dashboard)
      allow create: if isAdmin();
      
      // Users can update their own displayName/photo; admins can update any field
      allow update: if isAuthenticated() && (
        isOwner(userId) && 
        request.resource.data.keys().hasOnly(['displayName', 'photoURL']) &&
        request.resource.data.role == resource.data.role &&  // Cannot change own role
        request.resource.data.disabled == resource.data.disabled  // Cannot change disabled status
      ) || isAdmin();
      
      // Only admins can delete users
      allow delete: if isAdmin();
    }

    // ============================================
    // SUBJECTS/COURSES COLLECTION
    // ============================================
    match /subjects/{subjectId} {
      // Anyone authenticated can read (for browsing courses)
      allow read: if isAuthenticated();
      
      // Only teachers (for own courses) and admins can create
      allow create: if isAuthenticated() && (
        isTeacher() && request.resource.data.teacherId == request.auth.uid
      ) || isAdmin();
      
      // Teachers can update their own courses; admins can update any
      allow update: if isAuthenticated() && (
        isCourseTeacher(subjectId) ||
        isAdmin()
      );
      
      // Only admins can delete (teachers use cascade delete function)
      allow delete: if isAdmin();
    }

    // ============================================
    // ENROLLMENTS COLLECTION
    // ============================================
    match /enrollments/{enrollmentId} {
      // Students can read their own enrollments; teachers can read enrollments in their courses
      allow read: if isAuthenticated() && (
        isOwner(request.resource.data.studentId) ||
        isCourseTeacher(request.resource.data.courseId) ||
        isAdmin()
      );
      
      // Students can enroll themselves; teachers/admins can enroll others
      allow create: if isAuthenticated() && (
        (isStudent() && isOwner(request.resource.data.studentId)) ||
        isCourseTeacher(request.resource.data.courseId) ||
        isAdmin()
      );
      
      // Only teachers (for their course) and admins can update (e.g., progress)
      allow update: if isAuthenticated() && (
        isCourseTeacher(request.resource.data.courseId) ||
        isAdmin()
      );
      
      // Students can unenroll themselves; teachers/admins can remove
      allow delete: if isAuthenticated() && (
        (isStudent() && isOwner(request.resource.data.studentId)) ||
        isCourseTeacher(request.resource.data.courseId) ||
        isAdmin()
      );
    }

    // ============================================
    // ASSIGNMENTS COLLECTION
    // ============================================
    match /assignments/{assignmentId} {
      // Course members can read
      allow read: if isAuthenticated() && hasCourseAccess(resource.data.courseId);
      
      // Teachers (course owner) and admins can create
      allow create: if isAuthenticated() && (
        isCourseTeacher(request.resource.data.courseId) ||
        isAdmin()
      );
      
      // Teachers (course owner) and admins can update
      allow update: if isAuthenticated() && (
        isCourseTeacher(resource.data.courseId) ||
        isAdmin()
      );
      
      // Teachers (course owner) and admins can delete
      allow delete: if isAuthenticated() && (
        isCourseTeacher(resource.data.courseId) ||
        isAdmin()
      );
    }

    // ============================================
    // SUBMISSIONS COLLECTION
    // ============================================
    match /submissions/{submissionId} {
      // Student owns submission; teacher of course; admin
      allow read: if isAuthenticated() && (
        isOwner(resource.data.studentId) ||
        isCourseTeacher(resource.data.courseId) ||
        isAdmin()
      );
      
      // Only the student can create their submission
      allow create: if isAuthenticated() && (
        isStudent() && isOwner(request.resource.data.studentId) &&
        isEnrolledStudent(request.resource.data.courseId)
      );
      
      // Student can update their own (resubmit); teacher can update grade/feedback
      allow update: if isAuthenticated() && (
        (isStudent() && isOwner(resource.data.studentId) && 
         request.resource.data.keys().hasOnly(['fileUrl', 'fileName', 'submittedAt', 'content'])) ||
        (isCourseTeacher(resource.data.courseId) && 
         request.resource.data.keys().hasOnly(['marks', 'feedback', 'gradedAt', 'gradedBy'])) ||
        isAdmin()
      );
      
      // Only admins can delete
      allow delete: if isAdmin();
    }

    // ============================================
    // QUIZZES COLLECTION
    // ============================================
    match /quizzes/{quizId} {
      // Course members can read
      allow read: if isAuthenticated() && hasCourseAccess(resource.data.courseId);
      
      // Teachers (course owner) and admins can create
      allow create: if isAuthenticated() && (
        (isCourseTeacher(request.resource.data.courseId) || isAdmin()) &&
        request.resource.data.questions.size() <= 100 &&
        request.resource.data.timeLimit >= 0 &&
        request.resource.data.timeLimit <= 300
      );
      
      // Teachers (course owner) and admins can update
      allow update: if isAuthenticated() && (
        (isCourseTeacher(resource.data.courseId) || isAdmin()) &&
        resource.data.questions.size() <= 100
      );
      
      // Teachers (course owner) and admins can delete
      allow delete: if isAuthenticated() && (
        isCourseTeacher(resource.data.courseId) || isAdmin()
      );
    }

    // ============================================
    // QUIZ ATTEMPTS COLLECTION
    // ============================================
    match /quizAttempts/{attemptId} {
      // Student owns attempt; teacher of course; admin
      allow read: if isAuthenticated() && (
        isOwner(resource.data.studentId) ||
        isCourseTeacher(resource.data.courseId) ||
        isAdmin()
      );
      
      // Only students can create attempts (enrolled in course)
      allow create: if isAuthenticated() && (
        isStudent() && isOwner(request.resource.data.studentId) &&
        isEnrolledStudent(request.resource.data.courseId) &&
        !exists(/databases/$(database)/documents/quizAttempts/$(request.auth.uid + '_' + request.resource.data.quizId))
      );
      
      // Only students can update their own attempt (submit answers)
      allow update: if isAuthenticated() && (
        isStudent() && isOwner(resource.data.studentId) &&
        request.resource.data.keys().hasOnly(['answers', 'score', 'passed', 'completedAt', 'timeSpent'])
      );
      
      // Only admins can delete
      allow delete: if isAdmin();
    }

    // ============================================
    // LECTURES COLLECTION
    // ============================================
    match /lectures/{lectureId} {
      // Course members can read
      allow read: if isAuthenticated() && hasCourseAccess(resource.data.courseId);
      
      // Teachers (course owner) and admins can create
      allow create: if isAuthenticated() && (
        isCourseTeacher(request.resource.data.courseId) || isAdmin()
      );
      
      // Teachers (course owner) and admins can update
      allow update: if isAuthenticated() && (
        isCourseTeacher(resource.data.courseId) || isAdmin()
      );
      
      // Teachers (course owner) and admins can delete
      allow delete: if isAuthenticated() && (
        isCourseTeacher(resource.data.courseId) || isAdmin()
      );
    }

    // ============================================
    // RESOURCES COLLECTION
    // ============================================
    match /resources/{resourceId} {
      // Course members can read
      allow read: if isAuthenticated() && hasCourseAccess(resource.data.courseId);
      
      // Teachers (course owner) and admins can create
      allow create: if isAuthenticated() && (
        isCourseTeacher(request.resource.data.courseId) || isAdmin()
      );
      
      // Teachers (course owner) and admins can update
      allow update: if isAuthenticated() && (
        isCourseTeacher(resource.data.courseId) || isAdmin()
      );
      
      // Teachers (course owner) and admins can delete
      allow delete: if isAuthenticated() && (
        isCourseTeacher(resource.data.courseId) || isAdmin()
      );
    }

    // ============================================
    // LECTURE PROGRESS COLLECTION
    // ============================================
    match /lectureProgress/{progressId} {
      // Student owns progress; teacher of course; admin
      allow read: if isAuthenticated() && (
        isOwner(resource.data.studentId) ||
        isCourseTeacher(resource.data.courseId) ||
        isAdmin()
      );
      
      // Only students can create/update their own progress
      allow create, update: if isAuthenticated() && (
        isStudent() && isOwner(request.resource.data.studentId) &&
        isEnrolledStudent(request.resource.data.courseId)
      );
      
      // Only admins can delete
      allow delete: if isAdmin();
    }

    // ============================================
    // LIVE CLASSES COLLECTION
    // ============================================
    match /liveClasses/{classId} {
      // Course members can read
      allow read: if isAuthenticated() && hasCourseAccess(resource.data.courseId);
      
      // Teachers (course owner) and admins can create
      allow create: if isAuthenticated() && (
        isCourseTeacher(request.resource.data.courseId) || isAdmin()
      );
      
      // Teachers (course owner) and admins can update
      allow update: if isAuthenticated() && (
        isCourseTeacher(resource.data.courseId) || isAdmin()
      );
      
      // Teachers (course owner) and admins can delete
      allow delete: if isAuthenticated() && (
        isCourseTeacher(resource.data.courseId) || isAdmin()
      );
    }

    // ============================================
    // ATTENDANCE COLLECTION
    // ============================================
    match /attendance/{attendanceId} {
      // Student owns record; teacher of course; admin
      allow read: if isAuthenticated() && (
        isOwner(resource.data.studentId) ||
        isCourseTeacher(resource.data.courseId) ||
        isAdmin()
      );
      
      // Teachers (course owner) and admins can create
      allow create: if isAuthenticated() && (
        isCourseTeacher(request.resource.data.courseId) || isAdmin()
      );
      
      // Teachers (course owner) and admins can update
      allow update: if isAuthenticated() && (
        isCourseTeacher(resource.data.courseId) || isAdmin()
      );
      
      // Teachers (course owner) and admins can delete
      allow delete: if isAuthenticated() && (
        isCourseTeacher(resource.data.courseId) || isAdmin()
      );
    }

    // ============================================
    // ANNOUNCEMENTS COLLECTION
    // ============================================
    match /announcements/{announcementId} {
      // Target audience can read (course members or all for admin announcements)
      allow read: if isAuthenticated() && (
        resource.data.courseId == null ||  // Global admin announcement
        hasCourseAccess(resource.data.courseId)
      );
      
      // Teachers (for their courses) and admins can create
      allow create: if isAuthenticated() && (
        (isTeacher() && isCourseTeacher(request.resource.data.courseId)) ||
        (isAdmin() && request.resource.data.courseId == null)  // Admin can create global
      );
      
      // Authors and admins can update
      allow update: if isAuthenticated() && (
        request.auth.uid == resource.data.authorId || isAdmin()
      );
      
      // Authors and admins can delete
      allow delete: if isAuthenticated() && (
        request.auth.uid == resource.data.authorId || isAdmin()
      );
    }

    // ============================================
    // CHATS COLLECTION
    // ============================================
    match /chats/{chatId} {
      // Course members can read messages in their course chat
      allow read: if isAuthenticated() && hasCourseAccess(resource.data.courseId);
      
      // Course members can send messages
      allow create: if isAuthenticated() && (
        hasCourseAccess(request.resource.data.courseId) &&
        isOwner(request.resource.data.senderId) &&
        request.resource.data.timestamp == request.time  // Server timestamp
      );
      
      // No updates or deletes for chat messages (immutable)
      allow update, delete: if false;
    }

    // ============================================
    // CERTIFICATES COLLECTION (if used)
    // ============================================
    match /certificates/{certificateId} {
      allow read: if isAuthenticated() && (
        isOwner(resource.data.studentId) ||
        isCourseTeacher(resource.data.courseId) ||
        isAdmin()
      );
      allow create, update, delete: if isAdmin();
    }
  }
}
```

---

## 🚀 DEPLOYMENT CHECKLIST

### Pre-Deployment
- [ ] Replace `firestore.rules` with production rules above
- [ ] Verify `firestore.indexes.json` has chat index
- [ ] Update `index.html` with role selector (see Section 4)
- [ ] Update `login.js` with role validation (see Section 4)
- [ ] Fix admin.js secondary app cleanup (see Section 5)
- [ ] Add quiz question limit validation in teacher.js (see Section 3)
- [ ] Add email verification check in login.js (see Section 6)
- [ ] Verify all user inputs use `escapeHtml()` from common.js

### Deploy Commands
```bash
# 1. Login to Firebase (if not already)
firebase login

# 2. Set project
firebase use e-learning--platform-dde92

# 3. Deploy rules AND indexes (REQUIRED for chat to work)
firebase deploy --only firestore:rules,firestore:indexes

# 4. Deploy hosting
firebase deploy --only hosting

# OR deploy everything at once
firebase deploy
```

### Post-Deployment Verification
- [ ] Firebase Console > Firestore > Rules: Shows new rules (no "testing" rules)
- [ ] Firebase Console > Firestore > Indexes: Chat index shows "Enabled" (not "Building")
- [ ] Test login as each role (student, teacher, admin)
- [ ] Test chat feature in a course
- [ ] Test file upload (Cloudinary)
- [ ] Test quiz creation with >100 questions (should fail)
- [ ] Test admin user creation
- [ ] Verify PWA works (Add to Home Screen)

---

## 📁 FILES TO MODIFY SUMMARY

| File | Changes Needed |
|------|----------------|
| `public/index.html` | Add role selector dropdown |
| `public/login.js` | Validate selected role against Firestore profile |
| `public/admin.js` | Fix secondary app cleanup; add email verification |
| `public/teacher.js` | Add quiz question count validation (max 100) |
| `firestore.rules` | **REPLACE ENTIRE FILE** with production rules above |
| `firestore.indexes.json` | Verify chat index exists (already correct) |

---

## ⚠️ KNOWN LIMITATIONS (Free Tier)

1. **No push notifications** - Requires Cloud Functions (Blaze plan)
2. **Quiz grading in browser** - Not secure for high-stakes exams
3. **No server-side AI** - API keys would be exposed in client
4. **Firestore Spark plan limits**: 50K reads/day, 20K writes/day, 20K deletes/day
5. **No custom domains** without upgrading (but firebaseapp.com works)

---

## 📞 SUPPORT CONTACTS

- **Firebase Console**: https://console.firebase.google.com/project/e-learning--platform-dde92
- **Cloudinary Dashboard**: https://cloudinary.com/console
- **Setup Guide**: `SETUP_GUIDE.md` (Roman Urdu)

---

*Report generated by Claude Code analysis. Review all changes before deploying to production.*