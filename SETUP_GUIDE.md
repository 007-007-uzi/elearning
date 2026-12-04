# Setup Guide (Roman Urdu)

Yeh project 100% aap ke maujooda free Firebase (Spark plan) + Cloudinary setup par chalta hai. Koi extra server ya paid cheez nahi chahiye.

## 1. Zaroori cheezein install karo (sirf aik baar)
1. Node.js (LTS) install karo: https://nodejs.org
2. Terminal/CMD kholo aur chalao:
   ```
   npm install -g firebase-tools
   firebase login
   ```

## 2. Project ko Firebase se jodo
Project folder ke andar:
```
firebase use e-learning--platform-dde92
```

## 3. Deploy karo (rules + indexes + website)
```
firebase deploy --only firestore:rules,firestore:indexes,hosting
```
Yeh naye features (announcements, live classes, attendance, lecture progress) ke rules bhi lagata hai. **Rules deploy kiye baghair naye features "permission denied" denge.**

Index banne mein 1-5 minute lagte hain (Firebase Console > Firestore > Indexes).

## 4. Pehla Admin banao (agar abhi nahi hai)
1. Firebase Console > Authentication > Users > Add user (email + password).
2. Uski UID copy karo.
3. Firestore Database > `users` collection > document ID = woh UID, fields:
   - `displayName` (string): aap ka naam
   - `email` (string)
   - `role` (string): `admin`
4. Website par login karo. Baqi users admin dashboard > Users se add karo.

## 5. Cloudinary (files upload)
- Settings > Upload > preset `elearning_uploads` (Unsigned) pe jao.
- Allowed formats (pdf, doc, ppt, jpg, png, zip) aur max file size set karo taake koi abuse na kare.

## 6. Maintenance (aik baar)
Admin dashboard > Maintenance > **Run now**. Purani submissions teacher se link ho jati hain.

## 7. Naye features ka test checklist
**Admin:** News tab se announcement (sab ko / kisi course ko) post karo; Analytics tab mein charts dekho.
**Teacher:** Classes tab: live class add karo (link ke saath), attendance mark karo; News tab: apne course ko announcement; quiz mein time limit/shuffle; assignment mein rubric; grades/quiz CSV export.
**Student:** News tab (unread badge), Schedule tab, lecture "Mark complete", course progress bar, certificate (100% par), attendance %, badges, quiz timer.
**Mobile:** Phone par kholo: neeche bottom navigation bar aur full-screen chat dikhna chahiye. "Add to Home Screen" se app ki tarah install ho jati hai.

## 8. Maujooda chat aur AI chatbot
Dono bilkul pehle jaise hain (basic course chat + Streamlit AI-buddy). Koi change nahi.

## 9. Maloom hadood (free plan ki wajah se)
- Push notifications nahi (server chahiye).
- Quiz grading browser mein hoti hai, is liye quizzes ko practice samjho.
- Secret-key wala in-app AI bot nahi (key leak ho jati).

## 10. GitHub par push
Claude GitHub App install karo: https://github.com/apps/claude/installations/select_target
ya zip extract karke khud:
```
git add . && git commit -m "Update" && git push
```

## 11. GitHub se automatic deploy (optional)
`.github/workflows/deploy.yml` har baar `main` par push/merge hone par rules, indexes aur hosting khud deploy kar deta hai.
Aik baar setup:
1. Google Cloud Console > IAM > Service Accounts > `firebase-adminsdk-...` account > Keys > Add key > JSON download karo.
2. GitHub repo > Settings > Secrets and variables > Actions > New repository secret:
   - Name: `FIREBASE_SERVICE_ACCOUNT`
   - Value: poori JSON file ka content.
3. Us account ko role dein: Firebase Admin (ya Firebase Rules Admin + Firebase Hosting Admin + Cloud Datastore Index Admin).
4. Actions tab mein "Deploy to Firebase" > Run workflow se test karo.
JSON key kisi ko mat dikhao aur repo mein commit mat karo.
