import { auth, db, uploadToCloudinary } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";
import {
    addDoc, collection, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query,
    serverTimestamp, updateDoc, where
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";

const byId = (id) => document.getElementById(id);
const courseForm = byId("courseForm");
const assignmentForm = byId("assignmentForm");
const quizForm = byId("quizForm");
const resourceForm = byId("resourceForm");
const courseTableBody = byId("courseTableBody");
const submissionTableBody = byId("submissionTableBody");
const assignmentCourseSelect = byId("assignmentCourse");
const quizCourseSelect = byId("quizCourse");
const resourceCourseSelect = byId("resourceCourse");

let currentUserData;
let myCourses = [];
let progressChart;

function escapeHtml(value = "") {
    return String(value).replace(/[&<>"']/g, (char) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
}

function safeUrl(value) {
    try {
        const url = new URL(value);
        return ["https:", "http:"].includes(url.protocol) ? url.href : "";
    } catch {
        return "";
    }
}

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.href = "index.html";
        return;
    }

    try {
        const userDoc = await getDoc(doc(db, "users", user.uid));
        if (!userDoc.exists() || userDoc.data().role !== "teacher" || userDoc.data().disabled === true) {
            alert("Access denied.");
            await signOut(auth);
            window.location.href = "index.html";
            return;
        }
        currentUserData = userDoc.data();
        const name = currentUserData.displayName || "Teacher";
        byId("teacherName").textContent = name;
        byId("welcomeText").textContent = `Welcome, ${name}!`;
        await loadCourses();
        await Promise.all([loadSubmissions(), loadQuizResults()]);
        loadChat();
    } catch (error) {
        console.error("Could not load teacher dashboard:", error);
        alert(`Could not load your dashboard: ${error.message}`);
    }
});

byId("logoutBtn").addEventListener("click", async () => {
    await signOut(auth);
    window.location.href = "index.html";
});

courseForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = byId("addCourseBtn");
    const title = byId("courseTitle").value.trim();
    const description = byId("courseDescription").value.trim();
    if (!title) return;

    button.disabled = true;
    button.textContent = "Adding...";
    try {
        await addDoc(collection(db, "subjects"), {
            title,
            description,
            teacherId: auth.currentUser.uid,
            teacherName: currentUserData.displayName || "Teacher",
            createdAt: serverTimestamp()
        });
        courseForm.reset();
        await loadCourses();
        alert("Course added successfully.");
    } catch (error) {
        alert(`Could not add course: ${error.message}`);
    } finally {
        button.disabled = false;
        button.textContent = "Add Course";
    }
});

async function loadCourses() {
    const coursesQuery = query(collection(db, "subjects"), where("teacherId", "==", auth.currentUser.uid));
    const snapshot = await getDocs(coursesQuery);
    myCourses = snapshot.docs.map((courseDoc) => ({ id: courseDoc.id, ...courseDoc.data() }));
    courseTableBody.innerHTML = "";
    [assignmentCourseSelect, quizCourseSelect, resourceCourseSelect].forEach((select) => {
        select.innerHTML = '<option value="">Select Course</option>';
        select.disabled = myCourses.length === 0;
    });

    if (!myCourses.length) {
        courseTableBody.innerHTML = '<tr><td colspan="3" class="text-muted">No courses created yet.</td></tr>';
        return;
    }
    myCourses.forEach((course) => {
        courseTableBody.insertAdjacentHTML("beforeend", `
          <tr><td>${escapeHtml(course.title)}</td><td>${escapeHtml(course.description || "-")}</td><td>—</td></tr>`);
        [assignmentCourseSelect, quizCourseSelect, resourceCourseSelect].forEach((select) => {
            select.insertAdjacentHTML("beforeend",
                `<option value="${escapeHtml(course.id)}">${escapeHtml(course.title)}</option>`);
        });
    });
}

assignmentForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = byId("addAssignmentBtn");
    const courseId = assignmentCourseSelect.value;
    const title = byId("assignmentTitle").value.trim();
    const file = byId("assignmentFile").files[0];
    if (!courseId || !title || !file) {
        alert("Select a course, enter an assignment title, and choose a file.");
        return;
    }

    button.disabled = true;
    button.textContent = "Uploading...";
    try {
        const fileData = await uploadToCloudinary(file, "assignments");
        await addDoc(collection(db, "assignments"), {
            courseId,
            teacherId: auth.currentUser.uid,
            title,
            description: byId("assignmentDescription").value.trim(),
            dueDate: byId("assignmentDueDate").value,
            fileUrl: fileData.url,
            createdAt: serverTimestamp()
        });
        assignmentForm.reset();
        alert("Assignment added.");
    } catch (error) {
        alert(`Could not add assignment: ${error.message}`);
    } finally {
        button.disabled = false;
        button.textContent = "Add Assignment";
    }
});

byId("addQuestionBtn").addEventListener("click", () => {
    const questionNumber = byId("quizQuestions").querySelectorAll(".quiz-question-editor").length + 1;
    const question = document.createElement("fieldset");
    question.className = "quiz-question-editor";
    question.innerHTML = `
      <legend>Question ${questionNumber}</legend>
      <button type="button" class="btn btn-sm btn-outline-danger remove-question-btn">Remove question</button>
      <label class="form-label">Question</label>
      <input type="text" class="form-control mb-3" data-field="question" required>
      <div class="row">
        <div class="col-md-6 mb-3"><label class="form-label">Option A</label><input type="text" class="form-control" data-option="A" required></div>
        <div class="col-md-6 mb-3"><label class="form-label">Option B</label><input type="text" class="form-control" data-option="B" required></div>
        <div class="col-md-6 mb-3"><label class="form-label">Option C</label><input type="text" class="form-control" data-option="C" required></div>
        <div class="col-md-6 mb-3"><label class="form-label">Option D</label><input type="text" class="form-control" data-option="D" required></div>
      </div>
      <label class="form-label">Correct answer</label>
      <select class="form-select" data-field="correctAnswer" required>
        <option value="A">Option A</option><option value="B">Option B</option>
        <option value="C">Option C</option><option value="D">Option D</option>
      </select>`;
    byId("quizQuestions").append(question);
});

byId("quizQuestions").addEventListener("click", (event) => {
    if (!event.target.classList.contains("remove-question-btn")) return;
    event.target.closest(".quiz-question-editor").remove();
    byId("quizQuestions").querySelectorAll(".quiz-question-editor legend").forEach((legend, index) => {
        legend.textContent = `Question ${index + 1}`;
    });
});

quizForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = byId("addQuizBtn");
    const courseId = quizCourseSelect.value;
    const title = byId("quizTitle").value.trim();
    const questionEditors = [...byId("quizQuestions").querySelectorAll(".quiz-question-editor")];
    if (!courseId || !title || !questionEditors.length) {
        alert("Select a course, enter a quiz title, and add at least one question.");
        return;
    }

    const questions = questionEditors.map((editor) => ({
        question: editor.querySelector('[data-field="question"]').value.trim(),
        options: Object.fromEntries(["A", "B", "C", "D"].map((key) => [
            key, editor.querySelector(`[data-option="${key}"]`).value.trim()
        ])),
        correctAnswer: editor.querySelector('[data-field="correctAnswer"]').value
    }));
    const emptyQuestion = questions.some((question) =>
        !question.question || Object.values(question.options).some((option) => !option));
    if (emptyQuestion) {
        alert("Complete every question and answer option.");
        return;
    }

    button.disabled = true;
    button.textContent = "Saving...";
    try {
        const course = myCourses.find((item) => item.id === courseId);
        await addDoc(collection(db, "quizzes"), {
            courseId,
            courseTitle: course?.title || "",
            teacherId: auth.currentUser.uid,
            title,
            questions,
            createdAt: serverTimestamp()
        });
        quizForm.reset();
        byId("quizQuestions").innerHTML = `
          <fieldset class="quiz-question-editor">
            <legend>Question 1</legend>
            <label class="form-label">Question</label>
            <input type="text" class="form-control mb-3" data-field="question" required>
            <div class="row">
              <div class="col-md-6 mb-3"><label class="form-label">Option A</label><input type="text" class="form-control" data-option="A" required></div>
              <div class="col-md-6 mb-3"><label class="form-label">Option B</label><input type="text" class="form-control" data-option="B" required></div>
              <div class="col-md-6 mb-3"><label class="form-label">Option C</label><input type="text" class="form-control" data-option="C" required></div>
              <div class="col-md-6 mb-3"><label class="form-label">Option D</label><input type="text" class="form-control" data-option="D" required></div>
            </div>
            <label class="form-label">Correct answer</label>
            <select class="form-select" data-field="correctAnswer" required>
              <option value="A">Option A</option><option value="B">Option B</option>
              <option value="C">Option C</option><option value="D">Option D</option>
            </select>
          </fieldset>`;
        alert("Quiz added.");
    } catch (error) {
        alert(`Could not save quiz: ${error.message}`);
    } finally {
        button.disabled = false;
        button.textContent = "Add Quiz";
    }
});

resourceForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = byId("addResourceBtn");
    const courseId = resourceCourseSelect.value;
    const title = byId("resourceTitle").value.trim();
    const externalUrl = byId("resourceUrl").value.trim();
    const file = byId("resourceFile").files[0];
    if (!courseId || !title || (!externalUrl && !file)) {
        alert("Select a course and provide either an external URL or a file.");
        return;
    }
    const url = externalUrl ? safeUrl(externalUrl) : "";
    if (externalUrl && !url) {
        alert("Enter a valid HTTP or HTTPS resource URL.");
        return;
    }

    button.disabled = true;
    button.textContent = file ? "Uploading..." : "Adding...";
    try {
        const course = myCourses.find((item) => item.id === courseId);
        const fileData = file ? await uploadToCloudinary(file, "course-resources") : null;
        await addDoc(collection(db, "resources"), {
            courseId,
            courseTitle: course?.title || "",
            teacherId: auth.currentUser.uid,
            title,
            url: fileData?.url || url,
            source: fileData ? "upload" : "external",
            createdAt: serverTimestamp()
        });
        resourceForm.reset();
        alert("Course resource added.");
    } catch (error) {
        alert(`Could not add resource: ${error.message}`);
    } finally {
        button.disabled = false;
        button.textContent = "Add resource";
    }
});

async function loadSubmissions() {
    const assignmentsSnapshot = await getDocs(query(collection(db, "assignments"),
        where("teacherId", "==", auth.currentUser.uid)));
    const assignmentById = new Map(assignmentsSnapshot.docs.map((item) => [item.id, item.data()]));
    if (!assignmentById.size) {
        submissionTableBody.innerHTML = '<tr><td colspan="4" class="text-muted">No submissions yet.</td></tr>';
        return;
    }
    const submissionSnapshots = await Promise.all([...assignmentById.keys()].map((assignmentId) =>
        getDocs(query(collection(db, "submissions"), where("assignmentId", "==", assignmentId)))));
    const submissions = submissionSnapshots.flatMap((snapshot) => snapshot.docs);
    if (!submissions.length) {
        submissionTableBody.innerHTML = '<tr><td colspan="4" class="text-muted">No submissions yet.</td></tr>';
        return;
    }

    submissionTableBody.innerHTML = submissions.map((submissionDoc) => {
        const submission = submissionDoc.data();
        const assignment = assignmentById.get(submission.assignmentId);
        const fileUrl = safeUrl(submission.fileUrl);
        return `<tr>
          <td>${escapeHtml(submission.studentName || "Student")}</td>
          <td>${escapeHtml(assignment.title || "Assignment")}</td>
          <td>${fileUrl ? `<a href="${escapeHtml(fileUrl)}" target="_blank" rel="noopener noreferrer">View file</a>` : "—"}</td>
          <td><div class="input-group input-group-sm">
            <input type="number" min="0" class="form-control" id="grade_${escapeHtml(submissionDoc.id)}"
              value="${escapeHtml(submission.grade === "Pending" ? "" : submission.grade || "")}" placeholder="Marks">
            <button type="button" class="btn btn-success" data-save-grade="${escapeHtml(submissionDoc.id)}">Save</button>
          </div></td>
        </tr>`;
    }).join("");
}

submissionTableBody.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-save-grade]");
    if (!button) return;
    const submissionId = button.dataset.saveGrade;
    const marks = byId(`grade_${submissionId}`).value;
    if (marks === "" || Number(marks) < 0) {
        alert("Enter a valid non-negative mark.");
        return;
    }
    button.disabled = true;
    try {
        await updateDoc(doc(db, "submissions", submissionId), { grade: marks });
        alert("Marks saved.");
    } catch (error) {
        alert(`Could not save marks: ${error.message}`);
    } finally {
        button.disabled = false;
    }
});

async function loadQuizResults() {
    const snapshot = await getDocs(query(collection(db, "quizResults"),
        where("teacherId", "==", auth.currentUser.uid)));
    const results = snapshot.docs.map((resultDoc) => resultDoc.data());
    results.sort((a, b) => (b.completedAt?.toMillis?.() || 0) - (a.completedAt?.toMillis?.() || 0));
    const resultsBody = byId("quizResultsBody");
    if (!results.length) {
        resultsBody.innerHTML = '<tr><td colspan="5" class="text-muted">No quiz results yet.</td></tr>';
    } else {
        resultsBody.innerHTML = results.map((result) => `
          <tr><td>${escapeHtml(result.studentName || "Student")}</td>
          <td>${escapeHtml(result.quizTitle || "Quiz")}</td>
          <td>${Number(result.score) || 0}/${Number(result.total) || 0}</td>
          <td>${Number(result.percentage) || 0}%</td>
          <td>${result.completedAt?.toDate ? result.completedAt.toDate().toLocaleDateString() : "Just now"}</td></tr>`
        ).join("");
    }

    const byQuiz = new Map();
    results.forEach((result) => {
        const title = result.quizTitle || "Quiz";
        const entry = byQuiz.get(title) || { total: 0, count: 0 };
        entry.total += Number(result.percentage) || 0;
        entry.count += 1;
        byQuiz.set(title, entry);
    });
    if (progressChart) progressChart.destroy();
    const canvas = byId("teacherProgressChart");
    if (canvas && window.Chart) {
        progressChart = new Chart(canvas, {
            type: "bar",
            data: {
                labels: [...byQuiz.keys()],
                datasets: [{
                    label: "Average score (%)",
                    data: [...byQuiz.values()].map((item) => Math.round(item.total / item.count)),
                    backgroundColor: "rgba(15, 118, 110, 0.75)",
                    borderRadius: 8
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: { y: { min: 0, max: 100, ticks: { callback: (value) => `${value}%` } } }
            }
        });
    }
}

const chatWindow = byId("chatPopup");
const chatBox = byId("chatBox");
const chatInput = byId("chatInput");

function setChatTab(panel) {
    const isAi = panel === "ai";
    byId("teacherGlobalChatPanel").classList.toggle("d-none", isAi);
    byId("teacherAiChatPanel").classList.toggle("d-none", !isAi);
    byId("teacherGlobalChatTab").classList.toggle("active", !isAi);
    byId("teacherAiChatTab").classList.toggle("active", isAi);
    byId("teacherGlobalChatTab").setAttribute("aria-selected", String(!isAi));
    byId("teacherAiChatTab").setAttribute("aria-selected", String(isAi));
}

function toggleChat() {
    const isOpen = chatWindow.classList.toggle("show");
    byId("chatToggleBtn").setAttribute("aria-expanded", String(isOpen));
    chatWindow.setAttribute("aria-hidden", String(!isOpen));
    if (isOpen) setChatTab("global");
}

byId("chatToggleBtn").addEventListener("click", toggleChat);
byId("teacherGlobalChatTab").addEventListener("click", () => setChatTab("global"));
byId("teacherAiChatTab").addEventListener("click", () => setChatTab("ai"));
byId("closeChatBtn").addEventListener("click", toggleChat);

function loadChat() {
    const chatQuery = query(collection(db, "chats"), orderBy("timestamp", "desc"), limit(100));
    onSnapshot(chatQuery, (snapshot) => {
        if (snapshot.empty) {
            chatBox.innerHTML = '<div class="text-center text-muted mt-5 small">No messages yet. Say hello!</div>';
            return;
        }
        chatBox.innerHTML = snapshot.docs.slice().reverse().map((messageDoc) => {
            const message = messageDoc.data();
            const ownMessage = message.senderId === auth.currentUser.uid;
            return `<div class="chat-message ${ownMessage ? "my-msg" : "other-msg"}">
              <span class="chat-sender"><strong>${escapeHtml(message.senderName || "User")}</strong>
                <span class="chat-role">${escapeHtml(message.senderRole || "member")}</span></span>
              <div>${escapeHtml(message.message || "")}</div>
              <time class="chat-time">${formatChatTime(message.timestamp)}</time>
            </div>`;
        }).join("");
        chatBox.scrollTop = chatBox.scrollHeight;
    }, (error) => {
        console.error("Could not load class chat:", error);
        chatBox.innerHTML = '<div class="text-danger small">Chat could not be loaded.</div>';
    });
}

function formatChatTime(timestamp) {
    return timestamp?.toDate ? timestamp.toDate().toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit"
    }) : "Sending...";
}

async function sendChat() {
    const text = chatInput.value.trim();
    if (!text) return;
    try {
        await addDoc(collection(db, "chats"), {
            senderId: auth.currentUser.uid,
            senderName: currentUserData.displayName || "Teacher",
            senderRole: currentUserData.role,
            message: text,
            timestamp: serverTimestamp()
        });
        chatInput.value = "";
    } catch (error) {
        alert(`Failed to send message: ${error.message}`);
    }
}

byId("sendChatBtn").addEventListener("click", sendChat);
chatInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
        event.preventDefault();
        sendChat();
    }
});
