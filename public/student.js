import { auth, db, uploadToCloudinary } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";
import { 
    doc, getDoc, collection, getDocs, addDoc, serverTimestamp, onSnapshot, orderBy 
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";

// DOM Elements
const studentName = document.getElementById("studentName");
const welcomeText = document.getElementById("welcomeText");
const logoutBtn = document.getElementById("logoutBtn");
const courseList = document.getElementById("courseList");
const assignmentList = document.getElementById("assignmentList");
const assignmentSelect = document.getElementById("assignmentSelect");
const submissionForm = document.getElementById("submissionForm");
const submitBtn = document.getElementById("submitBtn");

let currentUserData = null;

// 1. Check Auth & Load Data
onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.href = "index.html"; 
        return;
    }

    const userDoc = await getDoc(doc(db, "users", user.uid));
    
    if (userDoc.exists() && userDoc.data().role === "student") {
        currentUserData = userDoc.data();
        const name = currentUserData.displayName || "Student";
        
        studentName.textContent = name;
        welcomeText.textContent = `Welcome, ${name}!`;
        
        loadCourses();
        loadAssignments();
        loadGlobalChat(); 
        updateAnalytics();
    } else {
        alert("Access Denied.");
        window.location.href = "index.html";
    }
});

// Logout
logoutBtn.addEventListener("click", (e) => {
    e.preventDefault();
    signOut(auth).then(() => window.location.href = "index.html");
});

// 2. Load Courses
async function loadCourses() {
    try {
        const querySnapshot = await getDocs(collection(db, "subjects"));
        courseList.innerHTML = ""; 

        if (querySnapshot.empty) {
            courseList.innerHTML = "<p class='text-muted'>No courses found.</p>";
            return;
        }

        querySnapshot.forEach((docSnap) => {
            const s = docSnap.data();
            courseList.innerHTML += `
                <div class="col-md-4 mb-3">
                    <div class="card h-100 shadow-sm">
                        <div class="card-body">
                            <h6 class="card-title">${s.title}</h6>
                            <p class="card-text text-muted mb-1"><small>Code: ${s.code || 'N/A'}</small></p>
                            <p class="card-text text-muted"><small>Teacher: ${s.teacherName || "TBA"}</small></p>
                        </div>
                    </div>
                </div>
            `;
        });
    } catch (error) {
        courseList.innerHTML = "<p class='text-danger'>Error loading courses.</p>";
    }
}

// 3. Load Assignments
async function loadAssignments() {
    try {
        const querySnapshot = await getDocs(collection(db, "assignments"));
        assignmentList.innerHTML = ""; 
        assignmentSelect.innerHTML = '<option value="">-- Select Assignment --</option>';

        if (querySnapshot.empty) {
            assignmentList.innerHTML = "<li class='list-group-item text-muted'>No assignments posted yet.</li>";
            return;
        }

        querySnapshot.forEach((docSnap) => {
            const a = docSnap.data();
            assignmentList.innerHTML += `
                <li class="list-group-item d-flex justify-content-between align-items-center">
                    <div>
                        <strong>${a.title}</strong><br>
                        <a href="${a.fileUrl}" target="_blank" class="text-decoration-none">📎 View File</a>
                    </div>
                </li>
            `;
            assignmentSelect.innerHTML += `<option value="${docSnap.id}">${a.title}</option>`;
        });
    } catch (error) {
        assignmentList.innerHTML = "<li class='list-group-item text-danger'>Error loading assignments.</li>";
    }
}

// 4. Submit Assignment
submissionForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const assignmentId = assignmentSelect.value;
    const file = document.getElementById("submissionFile").files[0];

    if (!assignmentId || !file) {
        alert("Please select an assignment and upload a file.");
        return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Uploading...";

    try {
        const fileData = await uploadToCloudinary(file, "submissions");
        await addDoc(collection(db, "submissions"), {
            assignmentId: assignmentId,
            studentId: auth.currentUser.uid,
            studentName: currentUserData.displayName,
            fileUrl: fileData.url,
            submittedAt: serverTimestamp(),
            grade: "Pending"
        });

        alert("Assignment submitted successfully!");
        submissionForm.reset();
    } catch (error) {
        alert("Error submitting assignment: " + error.message);
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Submit";
    }
});

// ═══════════════════════════════════════════════════════════
// 5. BUTTONS TOGGLE LOGIC (Global vs AI)
// ═══════════════════════════════════════════════════════════
const globalChatBtn = document.getElementById("globalChatBtn");
const globalChatPopup = document.getElementById("globalChatPopup");
const aiChatBtn = document.getElementById("aiChatBtn");
const aiChatPopup = document.getElementById("aiChatPopup");

globalChatBtn.addEventListener("click", () => {
    globalChatPopup.classList.toggle("show");
    aiChatPopup.classList.remove("show"); // Doosra band karo
});

aiChatBtn.addEventListener("click", () => {
    aiChatPopup.classList.toggle("show");
    globalChatPopup.classList.remove("show"); // Doosra band karo
});

// ═══════════════════════════════════════════════════════════
// 6. GLOBAL CHAT LOGIC (Firebase)
// ═══════════════════════════════════════════════════════════
const globalChatBox = document.getElementById("globalChatBox");
const globalChatInput = document.getElementById("globalChatInput");
const sendGlobalChatBtn = document.getElementById("sendGlobalChatBtn");

function loadGlobalChat() {
    const q = query(collection(db, "chats"), orderBy("timestamp", "asc"));
    
    onSnapshot(q, (snapshot) => {
        globalChatBox.innerHTML = ""; 
        
        if (snapshot.empty) {
            globalChatBox.innerHTML = '<div class="text-center text-muted mt-5 small">No messages yet. Say hello!</div>';
            return;
        }

        snapshot.forEach((doc) => {
            const msg = doc.data();
            const isMe = msg.senderId === auth.currentUser.uid;
            const msgClass = isMe ? "my-msg" : "other-msg";
            
            globalChatBox.innerHTML += `
                <div class="chat-message ${msgClass}" style="${isMe ? 'background: #0d6efd;' : ''}">
                    <span class="chat-sender"><strong>${msg.senderName}</strong> (${msg.senderRole})</span>
                    <div>${msg.message}</div>
                </div>
            `;
        });
        globalChatBox.scrollTop = globalChatBox.scrollHeight;
    });
}

sendGlobalChatBtn.addEventListener("click", async () => {
    const text = globalChatInput.value.trim();
    if (!text) return;
    
    globalChatInput.value = ""; 
    
    try {
        await addDoc(collection(db, "chats"), {
            senderId: auth.currentUser.uid,
            senderName: currentUserData.displayName, 
            senderRole: currentUserData.role,        
            message: text,
            timestamp: serverTimestamp()
        });
    } catch (error) {
        alert("Failed to send: " + error.message);
    }
});

globalChatInput.addEventListener("keypress", (e) => {
    if (e.key === "Enter") {
        e.preventDefault();
        sendGlobalChatBtn.click();
    }
});
// ═══════════════════════════════════════════════════════════
// UPDATE ANALYTICS CARDS
// ═══════════════════════════════════════════════════════════
async function updateAnalytics() {
    try {
        // Total Courses ka data laao
        const subjectsSnap = await getDocs(collection(db, "subjects"));
        const totalCoursesElement = document.getElementById("totalCoursesCount");
        if (totalCoursesElement) totalCoursesElement.textContent = subjectsSnap.size;

        // Total Assignments ka data laao
        const assignmentsSnap = await getDocs(collection(db, "assignments"));
        const totalAssignmentsElement = document.getElementById("totalAssignmentsCount");
        if (totalAssignmentsElement) totalAssignmentsElement.textContent = assignmentsSnap.size;
        
    } catch (error) {
        console.log("Analytics load error:", error);
    }
}