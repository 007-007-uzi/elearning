import { auth, db, uploadToCloudinary } from "./firebase-config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";
import {
    addDoc, collection, doc, getDoc, getDocs, limit, onSnapshot, orderBy, query,
    serverTimestamp, where
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";

const byId = (id) => document.getElementById(id);
const studentName = byId("studentName");
const welcomeText = byId("welcomeText");
const courseList = byId("courseList");
const assignmentList = byId("assignmentList");
const assignmentSelect = byId("assignmentSelect");
const submissionForm = byId("submissionForm");
const submitBtn = byId("submitBtn");
const resourceList = byId("resourceList");
const quizList = byId("quizList");
const resultsBody = byId("studentResultsBody");
const quizForm = byId("quizTakeForm");
const quizModal = new bootstrap.Modal(byId("quizModal"));

let currentUserData;
let activeQuiz;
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
        if (!userDoc.exists() || userDoc.data().role !== "student" || userDoc.data().disabled === true) {
            alert("Access denied.");
            await signOut(auth);
            window.location.href = "index.html";
            return;
        }

        currentUserData = userDoc.data();
        const name = currentUserData.displayName || "Student";
        studentName.textContent = name;
        welcomeText.textContent = `Welcome, ${name}!`;
        await Promise.all([loadCourses(), loadAssignments(), loadResources(), loadQuizzes(), loadResults()]);
        loadGlobalChat();
        updateAnalytics();
    } catch (error) {
        console.error("Could not load student dashboard:", error);
        alert(`Could not load your dashboard: ${error.message}`);
    }
});

byId("logoutBtn").addEventListener("click", async () => {
    await signOut(auth);
    window.location.href = "index.html";
});

async function loadCourses() {
    const snapshot = await getDocs(collection(db, "subjects"));
    byId("totalCoursesCount").textContent = snapshot.size;
    if (snapshot.empty) {
        courseList.innerHTML = '<p class="text-muted">No courses found.</p>';
        return;
    }

    courseList.innerHTML = snapshot.docs.map((courseDoc) => {
        const course = courseDoc.data();
        return `<div class="col-md-4 mb-3"><div class="card h-100"><div class="card-body">
          <h6 class="card-title">${escapeHtml(course.title || "Course")}</h6>
          <p class="card-text text-muted mb-1"><small>Code: ${escapeHtml(course.code || "N/A")}</small></p>
          <p class="card-text text-muted"><small>Teacher: ${escapeHtml(course.teacherName || "TBA")}</small></p>
          <p class="mb-0">${escapeHtml(course.description || "")}</p>
        </div></div></div>`;
    }).join("");
}

async function loadAssignments() {
    const snapshot = await getDocs(collection(db, "assignments"));
    assignmentList.innerHTML = "";
    assignmentSelect.innerHTML = '<option value="">-- Select Assignment --</option>';
    byId("totalAssignmentsCount").textContent = snapshot.size;
    if (snapshot.empty) {
        assignmentList.innerHTML = '<li class="list-group-item text-muted">No assignments posted yet.</li>';
        return;
    }

    snapshot.forEach((assignmentDoc) => {
        const assignment = assignmentDoc.data();
        const link = safeUrl(assignment.fileUrl);
        const dueDate = assignment.dueDate ? ` · Due: ${escapeHtml(assignment.dueDate)}` : "";
        assignmentList.insertAdjacentHTML("beforeend", `
          <li class="list-group-item d-flex flex-wrap justify-content-between gap-2">
            <span><strong>${escapeHtml(assignment.title || "Assignment")}</strong>${dueDate}
              ${assignment.description ? `<br><span class="text-muted">${escapeHtml(assignment.description)}</span>` : ""}
            </span>
            ${link ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">View file</a>` : ""}
          </li>`);
        assignmentSelect.insertAdjacentHTML("beforeend",
            `<option value="${escapeHtml(assignmentDoc.id)}">${escapeHtml(assignment.title || "Assignment")}</option>`);
    });
}

async function loadResources() {
    const snapshot = await getDocs(collection(db, "resources"));
    if (snapshot.empty) {
        resourceList.innerHTML = '<p class="text-muted mb-0">No resources shared yet.</p>';
        return;
    }
    resourceList.innerHTML = snapshot.docs.map((resourceDoc) => {
        const resource = resourceDoc.data();
        const url = safeUrl(resource.url);
        return `<div class="col-md-6"><div class="resource-card h-100">
          <strong>${escapeHtml(resource.title || "Course resource")}</strong>
          <div class="small text-muted mb-2">${escapeHtml(resource.courseTitle || "Course")}</div>
          ${url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Open resource</a>` : ""}
        </div></div>`;
    }).join("");
}

async function loadQuizzes() {
    const snapshot = await getDocs(collection(db, "quizzes"));
    if (snapshot.empty) {
        quizList.innerHTML = '<div class="list-group-item text-muted">No quizzes posted yet.</div>';
        return;
    }

    quizList.innerHTML = snapshot.docs.map((quizDoc) => {
        const quiz = quizDoc.data();
        const questionCount = getQuestions(quiz).length;
        return `<div class="list-group-item d-flex flex-wrap justify-content-between align-items-center gap-2">
          <div><strong>${escapeHtml(quiz.title || "Quiz")}</strong>
            <div class="small text-muted">${questionCount} question${questionCount === 1 ? "" : "s"}</div></div>
          <button type="button" class="btn btn-sm btn-outline-primary" data-quiz-id="${escapeHtml(quizDoc.id)}">Start quiz</button>
        </div>`;
    }).join("");

    quizList.querySelectorAll("[data-quiz-id]").forEach((button) => {
        button.addEventListener("click", () => openQuiz(button.dataset.quizId, snapshot));
    });
}

function getQuestions(quiz) {
    if (Array.isArray(quiz.questions)) return quiz.questions;
    if (quiz.question && quiz.options) {
        return [{
            question: quiz.question,
            options: quiz.options,
            correctAnswer: quiz.correctAnswer
        }];
    }
    return [];
}

function openQuiz(quizId, snapshot) {
    const quizDoc = snapshot.docs.find((item) => item.id === quizId);
    if (!quizDoc) return;
    activeQuiz = { id: quizDoc.id, ...quizDoc.data() };
    const questions = getQuestions(activeQuiz);
    if (!questions.length) {
        alert("This quiz does not contain any questions.");
        return;
    }

    byId("quizModalTitle").textContent = activeQuiz.title || "Take quiz";
    byId("quizTakeQuestions").innerHTML = questions.map((question, index) => `
      <fieldset class="quiz-question-card">
        <legend>${index + 1}. ${escapeHtml(question.question || "Question")}</legend>
        ${["A", "B", "C", "D"].map((key) => `
          <label class="quiz-option">
            <input type="radio" name="question-${index}" value="${key}" required>
            <span>${escapeHtml(question.options?.[key] || "")}</span>
          </label>`).join("")}
      </fieldset>`).join("");
    quizForm.reset();
    quizModal.show();
}

quizForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!activeQuiz) return;

    const submitQuizBtn = byId("submitQuizBtn");
    const questions = getQuestions(activeQuiz);
    const correct = questions.reduce((score, question, index) => {
        return score + (new FormData(quizForm).get(`question-${index}`) === question.correctAnswer ? 1 : 0);
    }, 0);
    const percentage = Math.round((correct / questions.length) * 100);
    submitQuizBtn.disabled = true;
    submitQuizBtn.textContent = "Saving result...";

    try {
        await addDoc(collection(db, "quizResults"), {
            quizId: activeQuiz.id,
            quizTitle: activeQuiz.title || "Quiz",
            courseId: activeQuiz.courseId || "",
            teacherId: activeQuiz.teacherId || "",
            studentId: auth.currentUser.uid,
            studentName: currentUserData.displayName || "Student",
            score: correct,
            total: questions.length,
            percentage,
            completedAt: serverTimestamp()
        });
        quizModal.hide();
        alert(`Quiz submitted. Your score: ${correct}/${questions.length} (${percentage}%).`);
        await loadResults();
    } catch (error) {
        alert(`Could not save your quiz result: ${error.message}`);
    } finally {
        submitQuizBtn.disabled = false;
        submitQuizBtn.textContent = "Submit quiz";
    }
});

async function loadResults() {
    const snapshot = await getDocs(query(collection(db, "quizResults"),
        where("studentId", "==", auth.currentUser.uid)));
    const results = snapshot.docs.map((resultDoc) => ({ id: resultDoc.id, ...resultDoc.data() }))
        .sort((a, b) => timestampMillis(a.completedAt) - timestampMillis(b.completedAt));

    if (!results.length) {
        resultsBody.innerHTML = '<tr><td colspan="4" class="text-muted">No quiz results yet.</td></tr>';
        byId("quizAverage").textContent = "--";
    } else {
        resultsBody.innerHTML = results.slice().reverse().map((result) => `
          <tr><td>${escapeHtml(result.quizTitle || "Quiz")}</td>
          <td>${Number(result.score) || 0}/${Number(result.total) || 0}</td>
          <td>${Number(result.percentage) || 0}%</td>
          <td>${formatDate(result.completedAt)}</td></tr>`).join("");
        const average = Math.round(results.reduce((sum, result) => sum + (Number(result.percentage) || 0), 0) / results.length);
        byId("quizAverage").textContent = `${average}%`;
    }

    if (progressChart) progressChart.destroy();
    const canvas = byId("studentProgressChart");
    if (canvas && window.Chart) {
        progressChart = new Chart(canvas, {
            type: "line",
            data: {
                labels: results.map((result) => result.quizTitle || "Quiz"),
                datasets: [{
                    label: "Score (%)",
                    data: results.map((result) => Number(result.percentage) || 0),
                    borderColor: "#0f766e",
                    backgroundColor: "rgba(15, 118, 110, 0.14)",
                    fill: true,
                    tension: 0.3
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

function timestampMillis(timestamp) {
    return timestamp?.toMillis?.() || 0;
}

function formatDate(timestamp) {
    return timestamp?.toDate ? timestamp.toDate().toLocaleDateString() : "Just now";
}

submissionForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const assignmentId = assignmentSelect.value;
    const file = byId("submissionFile").files[0];
    if (!assignmentId || !file) {
        alert("Please select an assignment and upload a file.");
        return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Uploading...";
    try {
        const fileData = await uploadToCloudinary(file, "submissions");
        await addDoc(collection(db, "submissions"), {
            assignmentId,
            studentId: auth.currentUser.uid,
            studentName: currentUserData.displayName || "Student",
            fileUrl: fileData.url,
            submittedAt: serverTimestamp(),
            grade: "Pending"
        });
        alert("Assignment submitted successfully!");
        submissionForm.reset();
    } catch (error) {
        alert(`Error submitting assignment: ${error.message}`);
    } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = "Submit";
    }
});

const chatWindow = byId("globalChatPopup");
const globalChatBox = byId("globalChatBox");
const globalChatInput = byId("globalChatInput");

function toggleChat() {
    const isOpen = chatWindow.classList.toggle("show");
    byId("globalChatBtn").setAttribute("aria-expanded", String(isOpen));
    chatWindow.setAttribute("aria-hidden", String(!isOpen));
    if (isOpen) setChatTab("global");
}

function setChatTab(panel) {
    const isAi = panel === "ai";
    byId("globalChatPanel").classList.toggle("d-none", isAi);
    byId("aiChatPanel").classList.toggle("d-none", !isAi);
    byId("globalChatTab").classList.toggle("active", !isAi);
    byId("aiChatTab").classList.toggle("active", isAi);
    byId("globalChatTab").setAttribute("aria-selected", String(!isAi));
    byId("aiChatTab").setAttribute("aria-selected", String(isAi));
}

byId("globalChatBtn").addEventListener("click", toggleChat);
byId("globalChatTab").addEventListener("click", () => setChatTab("global"));
byId("aiChatTab").addEventListener("click", () => setChatTab("ai"));
byId("closeGlobalChat").addEventListener("click", toggleChat);

function loadGlobalChat() {
    const chatQuery = query(collection(db, "chats"), orderBy("timestamp", "desc"), limit(100));
    onSnapshot(chatQuery, (snapshot) => {
        if (snapshot.empty) {
            globalChatBox.innerHTML = '<div class="text-center text-muted mt-5 small">No messages yet. Say hello!</div>';
            return;
        }
        globalChatBox.innerHTML = snapshot.docs.slice().reverse().map((messageDoc) => {
            const message = messageDoc.data();
            const ownMessage = message.senderId === auth.currentUser.uid;
            return `<div class="chat-message ${ownMessage ? "my-msg" : "other-msg"}">
              <span class="chat-sender"><strong>${escapeHtml(message.senderName || "User")}</strong>
                <span class="chat-role">${escapeHtml(message.senderRole || "member")}</span></span>
              <div>${escapeHtml(message.message || "")}</div>
              <time class="chat-time">${formatChatTime(message.timestamp)}</time>
            </div>`;
        }).join("");
        globalChatBox.scrollTop = globalChatBox.scrollHeight;
    }, (error) => {
        console.error("Could not load class chat:", error);
        globalChatBox.innerHTML = '<div class="text-danger small">Chat could not be loaded.</div>';
    });
}

function formatChatTime(timestamp) {
    return timestamp?.toDate ? timestamp.toDate().toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit"
    }) : "Sending...";
}

async function sendGlobalChat() {
    const text = globalChatInput.value.trim();
    if (!text) return;
    try {
        await addDoc(collection(db, "chats"), {
            senderId: auth.currentUser.uid,
            senderName: currentUserData.displayName || "Student",
            senderRole: currentUserData.role,
            message: text,
            timestamp: serverTimestamp()
        });
        globalChatInput.value = "";
    } catch (error) {
        alert(`Failed to send message: ${error.message}`);
    }
}

byId("sendGlobalChatBtn").addEventListener("click", sendGlobalChat);
globalChatInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
        event.preventDefault();
        sendGlobalChat();
    }
});

async function updateAnalytics() {
    try {
        const assignmentsSnap = await getDocs(collection(db, "assignments"));
        byId("totalAssignmentsCount").textContent = assignmentsSnap.size;
    } catch (error) {
        console.error("Could not update dashboard analytics:", error);
    }
}
