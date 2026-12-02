import { auth, db, uploadToCloudinary } from "./firebase-config.js";
import {
    addDoc, collection, deleteDoc, doc, getDocs, limit, onSnapshot, orderBy, query,
    serverTimestamp, setDoc, updateDoc, where
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";
import {
    dueDateToDate, daysUntil, emptyState, escapeHtml, formatDate, formatDueDate, initTabs,
    parseYouTubeId, requireRole, safeUrl, setBusy, timestampMillis, toast, wireLogout
} from "./common.js";

const byId = (id) => document.getElementById(id);
const submitModal = new bootstrap.Modal(byId("submitModal"));
const quizModal = new bootstrap.Modal(byId("quizModal"));
const lectureModal = new bootstrap.Modal(byId("lectureModal"));

const state = {
    uid: "",
    profile: null,
    subjects: [],            // every course
    enrolledIds: new Set(),  // course ids this student joined
    assignments: [],
    quizzes: [],
    resources: [],
    lectures: [],
    submissions: new Map(),  // assignmentId -> { id, ...data }
    results: []              // quiz results, oldest first
};

let progressChart;
let activeQuiz = null;
let submissionTarget = null;

const subjectById = (id) => state.subjects.find((subject) => subject.id === id);
const courseTitle = (id) => subjectById(id)?.title || "Course";
const isGraded = (submission) => submission && submission.grade !== undefined && submission.grade !== "Pending";

requireRole(auth, db, "student", async ({ user, profile }) => {
    state.uid = user.uid;
    state.profile = profile;
    const name = profile.displayName || "Student";
    byId("studentName").textContent = name;
    byId("welcomeText").textContent = `Welcome, ${name}!`;
    wireLogout(auth, byId("logoutBtn"));
    initTabs();
    await loadAll();
});

/* ------------------------------------------------------------------ */
/* Loading                                                            */
/* ------------------------------------------------------------------ */

async function loadAll() {
    try {
        const [subjectsSnap, enrollSnap] = await Promise.all([
            getDocs(collection(db, "subjects")),
            getDocs(query(collection(db, "enrollments"), where("studentId", "==", state.uid)))
        ]);
        state.subjects = subjectsSnap.docs.map((item) => ({ id: item.id, ...item.data() }));
        const existing = new Set(state.subjects.map((subject) => subject.id));
        state.enrolledIds = new Set(enrollSnap.docs.map((item) => item.data().courseId).filter((id) => existing.has(id)));

        await Promise.all([loadCourseContent(), loadSubmissions(), loadResults()]);
        renderAll();
    } catch (error) {
        console.error("Could not load student dashboard:", error);
        toast(`Could not load your dashboard: ${error.message}`, "danger");
    }
}

// One equality query per enrolled course and collection (cheap, and no index needed).
async function loadCourseContent() {
    const ids = [...state.enrolledIds];
    const fetchAll = (name) => Promise.all(ids.map((courseId) =>
        getDocs(query(collection(db, name), where("courseId", "==", courseId)))
    )).then((snaps) => snaps.flatMap((snap) => snap.docs.map((item) => ({ id: item.id, ...item.data() }))));

    const [assignments, quizzes, resources, lectures] = await Promise.all([
        fetchAll("assignments"), fetchAll("quizzes"), fetchAll("resources"), fetchAll("lectures")
    ]);
    Object.assign(state, { assignments, quizzes, resources, lectures });
}

async function loadSubmissions() {
    const snap = await getDocs(query(collection(db, "submissions"), where("studentId", "==", state.uid)));
    state.submissions = new Map();
    snap.docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .sort((a, b) => timestampMillis(a.submittedAt) - timestampMillis(b.submittedAt))
        .forEach((submission) => state.submissions.set(submission.assignmentId, submission)); // newest wins
}

async function loadResults() {
    const snap = await getDocs(query(collection(db, "quizResults"), where("studentId", "==", state.uid)));
    state.results = snap.docs
        .map((item) => ({ id: item.id, ...item.data() }))
        .sort((a, b) => timestampMillis(a.completedAt) - timestampMillis(b.completedAt));
}

/* ------------------------------------------------------------------ */
/* Rendering                                                          */
/* ------------------------------------------------------------------ */

function renderAll() {
    renderStats();
    renderOverview();
    renderCourses();
    renderAssignments();
    renderQuizzes();
    renderLearn();
    renderProgress();
}

function pendingAssignments() {
    return state.assignments.filter((assignment) => !state.submissions.has(assignment.id));
}

function formatGrade(submission, assignment) {
    if (!isGraded(submission)) return "";
    const max = assignment?.maxMarks;
    return max ? `${submission.grade}/${max}` : String(submission.grade);
}

function dueBadge(assignment) {
    const days = daysUntil(assignment.dueDate);
    if (days === null) return '<span class="status-chip status-neutral">No due date</span>';
    if (days < 0) return '<span class="status-chip status-danger">Overdue</span>';
    if (days === 0) return '<span class="status-chip status-warning">Due today</span>';
    if (days <= 3) return `<span class="status-chip status-warning">Due in ${days} day${days === 1 ? "" : "s"}</span>`;
    return `<span class="status-chip status-info">Due in ${days} days</span>`;
}

function renderStats() {
    const pending = pendingAssignments().length;
    byId("statCourses").textContent = state.enrolledIds.size;
    byId("statPending").textContent = pending;
    byId("statQuizzes").textContent = state.results.length;

    const badge = byId("assignmentsBadge");
    badge.textContent = pending;
    badge.classList.toggle("d-none", pending === 0);

    if (state.results.length) {
        const average = Math.round(state.results.reduce((sum, result) => sum + (Number(result.percentage) || 0), 0) / state.results.length);
        byId("quizAverage").textContent = `${average}%`;
    } else {
        byId("quizAverage").textContent = "--";
    }
}

function renderOverview() {
    const dueSoon = pendingAssignments()
        .sort((a, b) => {
            const left = dueDateToDate(a.dueDate)?.getTime() ?? Infinity;
            const right = dueDateToDate(b.dueDate)?.getTime() ?? Infinity;
            return left - right;
        })
        .slice(0, 5);

    byId("dueSoonList").innerHTML = dueSoon.length
        ? `<ul class="mini-list">${dueSoon.map((assignment) => `
            <li><div><strong>${escapeHtml(assignment.title || "Assignment")}</strong>
              <div class="small text-muted">${escapeHtml(courseTitle(assignment.courseId))}${assignment.dueDate ? ` &middot; ${escapeHtml(formatDueDate(assignment.dueDate))}` : ""}</div></div>
              ${dueBadge(assignment)}</li>`).join("")}</ul>`
        : emptyState("bi-emoji-smile", "You're all caught up", state.enrolledIds.size ? "No assignments waiting for you." : "Enroll in a course to see its assignments.");

    const graded = [...state.submissions.values()]
        .filter(isGraded)
        .sort((a, b) => timestampMillis(b.submittedAt) - timestampMillis(a.submittedAt))
        .slice(0, 5);
    const assignmentById = new Map(state.assignments.map((assignment) => [assignment.id, assignment]));

    byId("recentGradesList").innerHTML = graded.length
        ? `<ul class="mini-list">${graded.map((submission) => {
            const assignment = assignmentById.get(submission.assignmentId);
            return `<li><div><strong>${escapeHtml(assignment?.title || "Assignment")}</strong>
              ${submission.feedback ? `<div class="small text-muted">${escapeHtml(submission.feedback)}</div>` : ""}</div>
              <span class="status-chip status-success">${escapeHtml(formatGrade(submission, assignment))}</span></li>`;
        }).join("")}</ul>`
        : emptyState("bi-patch-question", "No grades yet", "Graded work will show up here.");
}

function courseCard(subject, enrolled) {
    return `<div class="col-md-6 col-lg-4"><div class="course-card h-100">
      <div class="course-card-top">
        <span class="course-code">${escapeHtml(subject.code || "COURSE")}</span>
        ${enrolled ? '<span class="status-chip status-success">Enrolled</span>' : ""}
      </div>
      <h6 class="course-title">${escapeHtml(subject.title || "Course")}</h6>
      <div class="small text-muted mb-2"><i class="bi bi-person-fill" aria-hidden="true"></i> ${escapeHtml(subject.teacherName || "TBA")}</div>
      <p class="course-desc">${escapeHtml(subject.description || "No description yet.")}</p>
      ${enrolled
        ? `<button type="button" class="btn btn-outline-danger btn-sm" data-action="leave" data-id="${escapeHtml(subject.id)}">Leave course</button>`
        : `<button type="button" class="btn btn-primary btn-sm" data-action="enroll" data-id="${escapeHtml(subject.id)}">Enroll</button>`}
    </div></div>`;
}

function renderCourses() {
    const mine = state.subjects.filter((subject) => state.enrolledIds.has(subject.id));
    byId("myCourseList").innerHTML = mine.length
        ? mine.map((subject) => courseCard(subject, true)).join("")
        : `<div class="col-12">${emptyState("bi-journal-plus", "You haven't joined any course yet", "Pick one from the list below to see its assignments, quizzes and lectures.")}</div>`;
    renderBrowse();
}

function renderBrowse() {
    const term = byId("courseSearch").value.trim().toLowerCase();
    const matches = state.subjects.filter((subject) => {
        if (!term) return true;
        return [subject.title, subject.code, subject.teacherName, subject.description]
            .some((field) => String(field || "").toLowerCase().includes(term));
    });
    byId("browseCourseList").innerHTML = matches.length
        ? matches.map((subject) => courseCard(subject, state.enrolledIds.has(subject.id))).join("")
        : `<div class="col-12">${emptyState("bi-search", "No courses found", term ? "Try a different search." : "No courses have been created yet.")}</div>`;
}

function renderAssignments() {
    if (!state.enrolledIds.size) {
        byId("assignmentList").innerHTML = emptyState("bi-journal-plus", "Join a course first", "Assignments appear here once you are enrolled.");
        return;
    }
    if (!state.assignments.length) {
        byId("assignmentList").innerHTML = emptyState("bi-clipboard", "No assignments posted yet");
        return;
    }

    const sorted = [...state.assignments].sort((a, b) => {
        const aDone = state.submissions.has(a.id);
        const bDone = state.submissions.has(b.id);
        if (aDone !== bDone) return aDone ? 1 : -1;
        const left = dueDateToDate(a.dueDate)?.getTime() ?? Infinity;
        const right = dueDateToDate(b.dueDate)?.getTime() ?? Infinity;
        return left - right;
    });

    byId("assignmentList").innerHTML = sorted.map((assignment) => {
        const submission = state.submissions.get(assignment.id);
        const graded = isGraded(submission);
        const link = safeUrl(assignment.fileUrl);
        const submittedAt = submission?.submittedAt?.toDate?.();
        const due = dueDateToDate(assignment.dueDate);
        const late = submittedAt && due && submittedAt > due;

        let statusHtml;
        if (graded) statusHtml = `<span class="status-chip status-success"><i class="bi bi-check2-circle" aria-hidden="true"></i> Graded: ${escapeHtml(formatGrade(submission, assignment))}</span>`;
        else if (submission) statusHtml = '<span class="status-chip status-info"><i class="bi bi-hourglass-split" aria-hidden="true"></i> Submitted, awaiting grade</span>';
        else statusHtml = dueBadge(assignment);

        const action = graded
            ? ""
            : `<button type="button" class="btn ${submission ? "btn-outline-primary" : "btn-primary"} btn-sm" data-action="submit" data-id="${escapeHtml(assignment.id)}">
                 <i class="bi bi-upload" aria-hidden="true"></i> ${submission ? "Resubmit" : "Submit"}</button>`;

        return `<article class="item-card">
          <div class="item-card-main">
            <div class="d-flex flex-wrap align-items-center gap-2 mb-1">
              <strong>${escapeHtml(assignment.title || "Assignment")}</strong>${statusHtml}
              ${late ? '<span class="status-chip status-danger">Late</span>' : ""}
            </div>
            <div class="small text-muted">${escapeHtml(courseTitle(assignment.courseId))}${assignment.dueDate ? ` &middot; Due ${escapeHtml(formatDueDate(assignment.dueDate))}` : ""}${assignment.maxMarks ? ` &middot; ${escapeHtml(assignment.maxMarks)} marks` : ""}</div>
            ${assignment.description ? `<p class="mb-1 mt-2">${escapeHtml(assignment.description)}</p>` : ""}
            ${submittedAt ? `<div class="small text-muted mt-1">Submitted ${escapeHtml(formatDate(submission.submittedAt))}</div>` : ""}
            ${graded && submission.feedback ? `<div class="feedback-box"><strong>Teacher feedback</strong><br>${escapeHtml(submission.feedback)}</div>` : ""}
          </div>
          <div class="item-card-actions">
            ${link ? `<a class="btn btn-outline-secondary btn-sm" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer"><i class="bi bi-file-earmark-arrow-down" aria-hidden="true"></i> Brief</a>` : ""}
            ${action}
          </div>
        </article>`;
    }).join("");
}

function getQuestions(quiz) {
    if (Array.isArray(quiz.questions)) return quiz.questions;
    if (quiz.question && quiz.options) {
        return [{ question: quiz.question, options: quiz.options, correctAnswer: quiz.correctAnswer }];
    }
    return [];
}

function renderQuizzes() {
    if (!state.enrolledIds.size) {
        byId("quizList").innerHTML = emptyState("bi-journal-plus", "Join a course first", "Quizzes appear here once you are enrolled.");
        return;
    }
    if (!state.quizzes.length) {
        byId("quizList").innerHTML = emptyState("bi-lightning", "No quizzes posted yet");
        return;
    }

    const resultByQuiz = new Map(state.results.map((result) => [result.quizId, result]));
    byId("quizList").innerHTML = state.quizzes.map((quiz) => {
        const count = getQuestions(quiz).length;
        const result = resultByQuiz.get(quiz.id);
        return `<article class="item-card">
          <div class="item-card-main">
            <strong>${escapeHtml(quiz.title || "Quiz")}</strong>
            <div class="small text-muted">${escapeHtml(courseTitle(quiz.courseId))} &middot; ${count} question${count === 1 ? "" : "s"}</div>
          </div>
          <div class="item-card-actions">
            ${result
              ? `<span class="status-chip status-success">Completed: ${Number(result.score) || 0}/${Number(result.total) || 0} (${Number(result.percentage) || 0}%)</span>`
              : `<button type="button" class="btn btn-primary btn-sm" data-action="start-quiz" data-id="${escapeHtml(quiz.id)}"><i class="bi bi-play-fill" aria-hidden="true"></i> Start quiz</button>`}
          </div>
        </article>`;
    }).join("");
}

function renderLearn() {
    if (!state.enrolledIds.size) {
        const empty = `<div class="col-12">${emptyState("bi-journal-plus", "Join a course first", "Lectures and resources appear here once you are enrolled.")}</div>`;
        byId("lectureList").innerHTML = empty;
        byId("resourceList").innerHTML = empty;
        return;
    }

    byId("lectureList").innerHTML = state.lectures.length
        ? state.lectures.map((lecture) => `<div class="col-md-6"><div class="resource-card h-100">
            <div class="d-flex align-items-start gap-3">
              <i class="bi bi-play-circle-fill lecture-icon" aria-hidden="true"></i>
              <div class="flex-grow-1">
                <strong>${escapeHtml(lecture.title || "Lecture")}</strong>
                <div class="small text-muted mb-2">${escapeHtml(courseTitle(lecture.courseId))}</div>
                <button type="button" class="btn btn-primary btn-sm" data-action="watch" data-id="${escapeHtml(lecture.id)}">Watch</button>
              </div>
            </div>
          </div></div>`).join("")
        : `<div class="col-12">${emptyState("bi-camera-video", "No lectures yet")}</div>`;

    byId("resourceList").innerHTML = state.resources.length
        ? state.resources.map((resource) => {
            const url = safeUrl(resource.url);
            return `<div class="col-md-6"><div class="resource-card h-100">
              <div class="d-flex align-items-start gap-3">
                <i class="bi ${resource.source === "upload" ? "bi-file-earmark-text-fill" : "bi-link-45deg"} lecture-icon" aria-hidden="true"></i>
                <div class="flex-grow-1">
                  <strong>${escapeHtml(resource.title || "Course resource")}</strong>
                  <div class="small text-muted mb-2">${escapeHtml(courseTitle(resource.courseId))}</div>
                  ${url ? `<a class="btn btn-outline-primary btn-sm" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Open</a>` : ""}
                </div>
              </div>
            </div></div>`;
        }).join("")
        : `<div class="col-12">${emptyState("bi-folder2-open", "No resources shared yet")}</div>`;
}

function renderProgress() {
    const body = byId("studentResultsBody");
    if (!state.results.length) {
        body.innerHTML = '<tr><td colspan="4" class="text-muted">No quiz results yet.</td></tr>';
    } else {
        body.innerHTML = [...state.results].reverse().map((result) => `
          <tr><td>${escapeHtml(result.quizTitle || "Quiz")}</td>
          <td>${Number(result.score) || 0}/${Number(result.total) || 0}</td>
          <td>${Number(result.percentage) || 0}%</td>
          <td>${escapeHtml(formatDate(result.completedAt))}</td></tr>`).join("");
    }

    const assignmentById = new Map(state.assignments.map((assignment) => [assignment.id, assignment]));
    const graded = [...state.submissions.values()].filter(isGraded);
    byId("gradesBody").innerHTML = graded.length
        ? graded.map((submission) => {
            const assignment = assignmentById.get(submission.assignmentId);
            return `<tr><td>${escapeHtml(assignment?.title || "Assignment")}</td>
              <td><strong>${escapeHtml(formatGrade(submission, assignment))}</strong></td>
              <td>${escapeHtml(submission.feedback || "—")}</td></tr>`;
        }).join("")
        : '<tr><td colspan="3" class="text-muted">Nothing graded yet.</td></tr>';

    if (progressChart) progressChart.destroy();
    const canvas = byId("studentProgressChart");
    if (canvas && window.Chart) {
        const main = getComputedStyle(document.body).getPropertyValue("--main").trim() || "#0f766e";
        const rgb = getComputedStyle(document.body).getPropertyValue("--main-rgb").trim() || "15, 118, 110";
        progressChart = new Chart(canvas, {
            type: "line",
            data: {
                labels: state.results.map((result) => result.quizTitle || "Quiz"),
                datasets: [{
                    label: "Score (%)",
                    data: state.results.map((result) => Number(result.percentage) || 0),
                    borderColor: main,
                    backgroundColor: `rgba(${rgb}, 0.14)`,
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

/* ------------------------------------------------------------------ */
/* Actions (buttons use data-action)                                  */
/* ------------------------------------------------------------------ */

document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const { action, id } = button.dataset;

    if (action === "enroll") await enroll(id, button);
    else if (action === "leave") await leave(id, button);
    else if (action === "submit") openSubmit(id);
    else if (action === "start-quiz") openQuiz(id);
    else if (action === "watch") watchLecture(id);
});

byId("courseSearch").addEventListener("input", renderBrowse);

async function enroll(courseId, button) {
    const subject = subjectById(courseId);
    if (!subject) return;
    button.disabled = true;
    try {
        await setDoc(doc(db, "enrollments", `${state.uid}_${courseId}`), {
            studentId: state.uid,
            studentName: state.profile.displayName || "Student",
            courseId,
            teacherId: subject.teacherId,
            enrolledAt: serverTimestamp()
        });
        state.enrolledIds.add(courseId);
        await loadCourseContent();
        renderAll();
        toast(`You joined ${subject.title}.`, "success");
    } catch (error) {
        button.disabled = false;
        toast(`Could not enroll: ${error.message}`, "danger");
    }
}

async function leave(courseId, button) {
    const subject = subjectById(courseId);
    if (!confirm(`Leave "${subject?.title || "this course"}"? You can join again later.`)) return;
    button.disabled = true;
    try {
        await deleteDoc(doc(db, "enrollments", `${state.uid}_${courseId}`));
        state.enrolledIds.delete(courseId);
        await loadCourseContent();
        renderAll();
        toast("You left the course.", "info");
    } catch (error) {
        button.disabled = false;
        toast(`Could not leave the course: ${error.message}`, "danger");
    }
}

/* ---- assignment submission ---- */

function openSubmit(assignmentId) {
    const assignment = state.assignments.find((item) => item.id === assignmentId);
    if (!assignment) return;
    submissionTarget = assignment;
    const existing = state.submissions.has(assignmentId);
    byId("submitModalTitle").textContent = existing ? "Resubmit assignment" : "Submit assignment";
    byId("submitModalHint").textContent = existing
        ? `"${assignment.title}": your new file replaces the previous one until it is graded.`
        : `"${assignment.title}" for ${courseTitle(assignment.courseId)}.`;
    byId("submissionForm").reset();
    submitModal.show();
}

byId("submissionForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const file = byId("submissionFile").files[0];
    if (!submissionTarget || !file) return;

    const button = byId("submitBtn");
    setBusy(button, true, "Uploading...");
    try {
        const fileData = await uploadToCloudinary(file, "submissions");
        const existing = state.submissions.get(submissionTarget.id);
        if (existing) {
            await updateDoc(doc(db, "submissions", existing.id), {
                fileUrl: fileData.url,
                submittedAt: serverTimestamp()
            });
        } else {
            await setDoc(doc(db, "submissions", `${submissionTarget.id}_${state.uid}`), {
                assignmentId: submissionTarget.id,
                studentId: state.uid,
                studentName: state.profile.displayName || "Student",
                teacherId: submissionTarget.teacherId,
                fileUrl: fileData.url,
                submittedAt: serverTimestamp(),
                grade: "Pending"
            });
        }
        submitModal.hide();
        toast("Assignment submitted.", "success");
        await loadSubmissions();
        renderAll();
    } catch (error) {
        toast(`Could not submit: ${error.message}`, "danger");
    } finally {
        setBusy(button, false);
    }
});

/* ---- quizzes ---- */

function updateQuizProgress() {
    const questions = getQuestions(activeQuiz);
    const form = byId("quizTakeForm");
    const data = new FormData(form);
    const answered = questions.filter((_, index) => data.get(`question-${index}`)).length;
    const percent = questions.length ? Math.round((answered / questions.length) * 100) : 0;
    byId("quizProgressText").textContent = `${answered} of ${questions.length} answered`;
    byId("quizProgressFill").style.width = `${percent}%`;
    byId("quizProgressBar").setAttribute("aria-valuenow", String(percent));
}

function openQuiz(quizId) {
    const quiz = state.quizzes.find((item) => item.id === quizId);
    if (!quiz) return;
    if (state.results.some((result) => result.quizId === quizId)) {
        toast("You have already completed this quiz.", "info");
        return;
    }
    const questions = getQuestions(quiz);
    if (!questions.length) {
        toast("This quiz does not contain any questions.", "warning");
        return;
    }

    activeQuiz = quiz;
    byId("quizModalTitle").textContent = quiz.title || "Take quiz";
    byId("quizProgressWrap").classList.remove("d-none");
    byId("quizFooter").classList.remove("d-none");
    byId("quizTakeQuestions").innerHTML = questions.map((question, index) => `
      <fieldset class="quiz-question-card">
        <legend>${index + 1}. ${escapeHtml(question.question || "Question")}</legend>
        ${["A", "B", "C", "D"].map((key) => `
          <label class="quiz-option">
            <input type="radio" name="question-${index}" value="${key}" required>
            <span>${escapeHtml(question.options?.[key] || "")}</span>
          </label>`).join("")}
      </fieldset>`).join("");
    byId("quizTakeForm").reset();
    updateQuizProgress();
    quizModal.show();
}

byId("quizTakeForm").addEventListener("change", () => {
    if (activeQuiz) updateQuizProgress();
});

function renderQuizReview(quiz, answers, correct, total, percentage) {
    const questions = getQuestions(quiz);
    byId("quizProgressWrap").classList.add("d-none");
    byId("quizFooter").classList.add("d-none");
    byId("quizTakeQuestions").innerHTML = `
      <div class="quiz-summary ${percentage >= 50 ? "quiz-summary-pass" : "quiz-summary-fail"}">
        <div class="quiz-summary-score">${percentage}%</div>
        <div>You got <strong>${correct} of ${total}</strong> correct.</div>
      </div>
      ${questions.map((question, index) => {
          const picked = answers[index];
          const right = picked === question.correctAnswer;
          const option = (key) => escapeHtml(question.options?.[key] || "");
          return `<div class="quiz-question-card review ${right ? "review-right" : "review-wrong"}">
            <div class="fw-bold mb-2">${index + 1}. ${escapeHtml(question.question || "Question")}</div>
            <div class="small"><i class="bi ${right ? "bi-check-circle-fill text-success" : "bi-x-circle-fill text-danger"}" aria-hidden="true"></i>
              Your answer: ${picked ? `${escapeHtml(picked)}. ${option(picked)}` : "—"}</div>
            ${right ? "" : `<div class="small mt-1"><i class="bi bi-lightbulb-fill text-warning" aria-hidden="true"></i>
              Correct answer: ${escapeHtml(question.correctAnswer)}. ${option(question.correctAnswer)}</div>`}
          </div>`;
      }).join("")}
      <div class="text-end"><button type="button" class="btn btn-primary" data-bs-dismiss="modal">Close</button></div>`;
}

byId("quizTakeForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!activeQuiz) return;

    const quiz = activeQuiz;
    const questions = getQuestions(quiz);
    const data = new FormData(byId("quizTakeForm"));
    const answers = questions.map((_, index) => data.get(`question-${index}`));
    const correct = questions.reduce((score, question, index) => score + (answers[index] === question.correctAnswer ? 1 : 0), 0);
    const total = questions.length;
    const percentage = Math.round((correct * 100) / total);

    const button = byId("submitQuizBtn");
    setBusy(button, true, "Saving result...");
    try {
        await setDoc(doc(db, "quizResults", `${quiz.id}_${state.uid}`), {
            quizId: quiz.id,
            quizTitle: quiz.title || "Quiz",
            courseId: quiz.courseId || "",
            teacherId: quiz.teacherId || "",
            studentId: state.uid,
            studentName: state.profile.displayName || "Student",
            score: correct,
            total,
            percentage,
            completedAt: serverTimestamp()
        });
        renderQuizReview(quiz, answers, correct, total, percentage);
        activeQuiz = null;
        await loadResults();
        renderAll();
    } catch (error) {
        if (error.code === "permission-denied") toast("This quiz was already submitted, or you are not allowed to save the result.", "danger");
        else toast(`Could not save your quiz result: ${error.message}`, "danger");
    } finally {
        setBusy(button, false);
    }
});

/* ---- lectures ---- */

function watchLecture(lectureId) {
    const lecture = state.lectures.find((item) => item.id === lectureId);
    if (!lecture) return;
    const youTubeId = parseYouTubeId(lecture.url);
    if (!youTubeId) {
        const url = safeUrl(lecture.url);
        if (url) window.open(url, "_blank", "noopener,noreferrer");
        else toast("This lecture has no valid link.", "warning");
        return;
    }
    byId("lectureModalTitle").textContent = lecture.title || "Lecture";
    byId("lectureFrameWrap").innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${youTubeId}"
      title="${escapeHtml(lecture.title || "Lecture")}" allow="accelerometer; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
    lectureModal.show();
}

byId("lectureModal").addEventListener("hidden.bs.modal", () => {
    byId("lectureFrameWrap").innerHTML = "";
});

/* ------------------------------------------------------------------ */
/* Chat (one room per course, plus a General room)                    */
/* ------------------------------------------------------------------ */

const chatWindow = byId("globalChatPopup");
const chatBox = byId("globalChatBox");
const chatInput = byId("globalChatInput");
const roomSelect = byId("chatRoomSelect");
let unsubscribeChat = null;
let currentRoom = "general";
let aiLoaded = false;

function setChatTab(panel) {
    const isAi = panel === "ai";
    byId("globalChatPanel").classList.toggle("d-none", isAi);
    byId("aiChatPanel").classList.toggle("d-none", !isAi);
    byId("globalChatTab").classList.toggle("active", !isAi);
    byId("aiChatTab").classList.toggle("active", isAi);
    byId("globalChatTab").setAttribute("aria-selected", String(!isAi));
    byId("aiChatTab").setAttribute("aria-selected", String(isAi));

    if (isAi && !aiLoaded) {
        aiLoaded = true;
        const frame = byId("aiChatPanel").querySelector("iframe");
        frame.addEventListener("load", () => byId("aiLoading").classList.add("d-none"), { once: true });
        frame.src = frame.dataset.src;
    }
}

function fillRoomSelect() {
    const options = [{ id: "general", title: "General (everyone)" }]
        .concat(state.subjects.filter((subject) => state.enrolledIds.has(subject.id)).map((subject) => ({ id: subject.id, title: subject.title })));
    if (!options.some((option) => option.id === currentRoom)) currentRoom = "general";
    roomSelect.innerHTML = options.map((option) =>
        `<option value="${escapeHtml(option.id)}"${option.id === currentRoom ? " selected" : ""}>${escapeHtml(option.title)}</option>`).join("");
}

function subscribeChat() {
    if (unsubscribeChat) unsubscribeChat();
    chatBox.innerHTML = '<div class="text-center text-muted mt-5 small">Loading messages...</div>';
    const chatQuery = query(collection(db, "chats"),
        where("courseId", "==", currentRoom), orderBy("timestamp", "desc"), limit(50));

    unsubscribeChat = onSnapshot(chatQuery, (snapshot) => {
        if (snapshot.empty) {
            chatBox.innerHTML = '<div class="text-center text-muted mt-5 small">No messages yet. Say hello!</div>';
            return;
        }
        chatBox.innerHTML = snapshot.docs.slice().reverse().map((messageDoc) => {
            const message = messageDoc.data();
            const own = message.senderId === state.uid;
            return `<div class="chat-message ${own ? "my-msg" : "other-msg"}">
              <span class="chat-sender"><strong>${escapeHtml(message.senderName || "User")}</strong>
                (${escapeHtml(message.senderRole || "member")})</span>
              <div>${escapeHtml(message.message || "")}</div>
            </div>`;
        }).join("");
        chatBox.scrollTop = chatBox.scrollHeight;
    }, (error) => {
        console.error("Could not load chat:", error);
        chatBox.innerHTML = error.code === "failed-precondition"
            ? '<div class="text-danger small p-2">Chat needs a database index. Ask your administrator to deploy firestore.indexes.json.</div>'
            : '<div class="text-danger small p-2">Chat could not be loaded.</div>';
    });
}

function openChat(panel) {
    chatWindow.classList.add("show");
    if (panel === "global") {
        fillRoomSelect();
        subscribeChat();
    }
    setChatTab(panel);
}

function closeChat() {
    chatWindow.classList.remove("show");
    if (unsubscribeChat) {
        unsubscribeChat();
        unsubscribeChat = null;
    }
}

roomSelect.addEventListener("change", () => {
    currentRoom = roomSelect.value;
    subscribeChat();
});

byId("globalChatBtn").addEventListener("click", () => openChat("global"));
byId("aiChatBtn").addEventListener("click", () => openChat("ai"));
byId("globalChatTab").addEventListener("click", () => {
    setChatTab("global");
    if (!unsubscribeChat) {
        fillRoomSelect();
        subscribeChat();
    }
});
byId("aiChatTab").addEventListener("click", () => setChatTab("ai"));
byId("closeGlobalChat").addEventListener("click", closeChat);

async function sendChat() {
    const text = chatInput.value.trim();
    if (!text) return;
    chatInput.disabled = true;
    try {
        await addDoc(collection(db, "chats"), {
            senderId: state.uid,
            senderName: state.profile.displayName || "User",
            senderRole: state.profile.role,
            message: text,
            timestamp: serverTimestamp(),
            courseId: currentRoom
        });
        chatInput.value = "";
    } catch (error) {
        toast(`Failed to send message: ${error.message}`, "danger");
    } finally {
        chatInput.disabled = false;
        chatInput.focus();
    }
}

byId("sendGlobalChatBtn").addEventListener("click", sendChat);
chatInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
        event.preventDefault();
        sendChat();
    }
});
