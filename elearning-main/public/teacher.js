import { auth, db, uploadToCloudinary } from "./firebase-config.js?v=8";
import {
    addDoc, collection, deleteDoc, doc, getDocs, limit, onSnapshot, orderBy, query,
    serverTimestamp, setDoc, updateDoc, where
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";
import {
    cascadeDeleteCourse, downloadCsv, emptyState, escapeHtml, formatDate, formatDateTime, formatDueDate,
    initTabs, requireRole, todayInputValue,
    safeUrl, setBusy, timestampMillis, toast, wireLogout
} from "./common.js?v=4";

const byId = (id) => document.getElementById(id);
const editCourseModal = new bootstrap.Modal(byId("editCourseModal"));
const editAssignmentModal = new bootstrap.Modal(byId("editAssignmentModal"));

const state = {
    uid: "",
    profile: null,
    courses: [],
    assignments: [],
    quizzes: [],
    resources: [],
    lectures: [],
    submissions: [],
    enrollments: [],
    results: [],
    liveClasses: [],
    attendance: [],
    announcements: []
};

let progressChart;
let editingCourseId = null;
let editingAssignmentId = null;

const courseSelects = ["assignmentCourse", "quizCourse", "resourceCourse", "lectureCourse", "classCourse", "attendanceCourse"].map(byId);
const courseTitle = (id) => state.courses.find((course) => course.id === id)?.title || "Course";
const isGraded = (submission) => submission.grade !== undefined && submission.grade !== "Pending";

requireRole(auth, db, "teacher", async ({ user, profile }) => {
    state.uid = user.uid;
    state.profile = profile;
    const name = profile.displayName || "Teacher";
    byId("teacherName").textContent = name;
    byId("welcomeText").textContent = `Welcome, ${name}!`;
    wireLogout(auth, byId("logoutBtn"));
    initTabs();
    addQuestionEditor();
    byId("attendanceDate").value = todayInputValue();
    await loadAll();
});

/* ------------------------------------------------------------------ */
/* Loading                                                            */
/* ------------------------------------------------------------------ */

// Everything is fetched with a single "teacherId == me" query per collection.
const mine = (name, field = "teacherId") => getDocs(query(collection(db, name), where(field, "==", state.uid)))
    .then((snap) => snap.docs.map((item) => ({ id: item.id, ...item.data() })));

async function loadAll() {
    try {
        const [courses, assignments, quizzes, resources, lectures, submissions, enrollments, results,
            liveClasses, attendance, announcements] = await Promise.all([
            mine("subjects"), mine("assignments"), mine("quizzes"), mine("resources"),
            mine("lectures"), mine("submissions"), mine("enrollments"), mine("quizResults"),
            mine("liveClasses"), mine("attendance"), mine("announcements", "authorId")
        ]);
        Object.assign(state, {
            courses, assignments, quizzes, resources, lectures, submissions, enrollments, results,
            liveClasses, attendance, announcements
        });
        state.submissions.sort((a, b) => timestampMillis(b.submittedAt) - timestampMillis(a.submittedAt));
        state.results.sort((a, b) => timestampMillis(b.completedAt) - timestampMillis(a.completedAt));
        renderAll();
    } catch (error) {
        console.error("Could not load teacher dashboard:", error);
        toast(`Could not load your dashboard: ${error.message}`, "danger");
    }
}

/* ------------------------------------------------------------------ */
/* Rendering                                                          */
/* ------------------------------------------------------------------ */

function renderAll() {
    renderCourseSelects();
    renderStats();
    renderNeedsGrading();
    renderCourses();
    renderAssignments();
    renderSubmissions();
    renderQuizzes();
    renderContent();
    renderResults();
    renderClasses();
    renderAttendanceEditor();
    renderAnnouncements();
}

// Submissions whose assignment still exists
function liveSubmissions() {
    const ids = new Set(state.assignments.map((assignment) => assignment.id));
    return state.submissions.filter((submission) => ids.has(submission.assignmentId));
}

function renderCourseSelects() {
    courseSelects.forEach((select) => {
        const previous = select.value;
        select.innerHTML = '<option value="">Select a course</option>' + state.courses.map((course) =>
            `<option value="${escapeHtml(course.id)}">${escapeHtml(course.title)}</option>`).join("");
        select.disabled = state.courses.length === 0;
        if (previous && state.courses.some((course) => course.id === previous)) select.value = previous;
    });

    const announceSelect = byId("announceCourse");
    const chosen = announceSelect.value;
    announceSelect.innerHTML = state.courses.length
        ? '<option value="__all__">All my courses</option>' + state.courses.map((course) =>
            `<option value="${escapeHtml(course.id)}">${escapeHtml(course.title)}</option>`).join("")
        : '<option value="">Create a course first</option>';
    announceSelect.disabled = state.courses.length === 0;
    if (chosen) announceSelect.value = chosen;
}

function renderStats() {
    const toGrade = liveSubmissions().filter((submission) => !isGraded(submission)).length;
    byId("statCourses").textContent = state.courses.length;
    byId("statStudents").textContent = new Set(state.enrollments.map((item) => item.studentId)).size;
    byId("statToGrade").textContent = toGrade;
    byId("statAverage").textContent = state.results.length
        ? `${Math.round(state.results.reduce((sum, result) => sum + (Number(result.percentage) || 0), 0) / state.results.length)}%`
        : "--";

    const badge = byId("gradingBadge");
    badge.textContent = toGrade;
    badge.classList.toggle("d-none", toGrade === 0);
}

function renderNeedsGrading() {
    const assignmentById = new Map(state.assignments.map((assignment) => [assignment.id, assignment]));
    const waiting = liveSubmissions().filter((submission) => !isGraded(submission)).slice(0, 5);
    byId("needsGradingList").innerHTML = waiting.length
        ? `<ul class="mini-list">${waiting.map((submission) => `
            <li><div><strong>${escapeHtml(submission.studentName || "Student")}</strong>
              <div class="small text-muted">${escapeHtml(assignmentById.get(submission.assignmentId)?.title || "Assignment")} &middot; ${escapeHtml(formatDate(submission.submittedAt))}</div></div>
              <button type="button" class="btn btn-outline-primary btn-sm" data-action="goto-grading">Grade</button></li>`).join("")}</ul>`
        : emptyState("bi-check2-all", "Nothing to grade", "New submissions will appear here.");
}

function renderCourses() {
    const body = byId("courseTableBody");
    if (!state.courses.length) {
        body.innerHTML = `<tr><td colspan="5">${emptyState("bi-journal-plus", "No courses yet", "Create your first course above.")}</td></tr>`;
        return;
    }
    body.innerHTML = state.courses.map((course) => {
        const students = state.enrollments.filter((item) => item.courseId === course.id).length;
        return `<tr>
          <td><span class="course-code">${escapeHtml(course.code || "—")}</span></td>
          <td>${escapeHtml(course.title)}</td>
          <td class="text-muted">${escapeHtml(course.description || "—")}</td>
          <td>${students}</td>
          <td class="text-end text-nowrap">
            <button type="button" class="btn btn-outline-primary btn-sm" data-action="edit-course" data-id="${escapeHtml(course.id)}" aria-label="Edit ${escapeHtml(course.title)}"><i class="bi bi-pencil" aria-hidden="true"></i></button>
            <button type="button" class="btn btn-outline-danger btn-sm" data-action="delete-course" data-id="${escapeHtml(course.id)}" aria-label="Delete ${escapeHtml(course.title)}"><i class="bi bi-trash" aria-hidden="true"></i></button>
          </td></tr>`;
    }).join("");
}

function renderAssignments() {
    const body = byId("assignmentTableBody");
    if (!state.assignments.length) {
        body.innerHTML = `<tr><td colspan="5">${emptyState("bi-clipboard", "No assignments yet")}</td></tr>`;
        return;
    }
    body.innerHTML = [...state.assignments]
        .sort((a, b) => timestampMillis(b.createdAt) - timestampMillis(a.createdAt))
        .map((assignment) => `<tr>
          <td>${escapeHtml(assignment.title)}</td>
          <td>${escapeHtml(courseTitle(assignment.courseId))}</td>
          <td>${escapeHtml(formatDueDate(assignment.dueDate) || "—")}</td>
          <td>${escapeHtml(assignment.maxMarks || "—")}</td>
          <td class="text-end text-nowrap">
            <button type="button" class="btn btn-outline-primary btn-sm" data-action="edit-assignment" data-id="${escapeHtml(assignment.id)}" aria-label="Edit ${escapeHtml(assignment.title)}"><i class="bi bi-pencil" aria-hidden="true"></i></button>
            <button type="button" class="btn btn-outline-danger btn-sm" data-action="delete-assignment" data-id="${escapeHtml(assignment.id)}" aria-label="Delete ${escapeHtml(assignment.title)}"><i class="bi bi-trash" aria-hidden="true"></i></button>
          </td></tr>`).join("");
}

function renderSubmissions() {
    const body = byId("submissionTableBody");
    const assignmentById = new Map(state.assignments.map((assignment) => [assignment.id, assignment]));
    const onlyUngraded = byId("onlyUngraded").checked;
    const rows = liveSubmissions().filter((submission) => !onlyUngraded || !isGraded(submission));

    if (!rows.length) {
        body.innerHTML = `<tr><td colspan="5">${emptyState("bi-inbox", onlyUngraded ? "Everything is graded" : "No submissions yet")}</td></tr>`;
        return;
    }

    body.innerHTML = rows.map((submission) => {
        const assignment = assignmentById.get(submission.assignmentId);
        const fileUrl = safeUrl(submission.fileUrl);
        const max = assignment?.maxMarks;
        const graded = isGraded(submission);
        const submittedAt = submission.submittedAt?.toDate?.();
        const dueEnd = assignment?.dueDate ? new Date(`${assignment.dueDate}T23:59:59`) : null;
        const late = submittedAt && dueEnd && submittedAt > dueEnd;
        const id = escapeHtml(submission.id);
        return `<tr>
          <td>${escapeHtml(submission.studentName || "Student")}</td>
          <td>${escapeHtml(assignment?.title || "Assignment")}</td>
          <td>${fileUrl ? `<a href="${escapeHtml(fileUrl)}" target="_blank" rel="noopener noreferrer">View file</a>` : "—"}</td>
          <td class="text-nowrap">${escapeHtml(formatDate(submission.submittedAt))}${late ? ' <span class="status-chip status-danger">Late</span>' : ""}</td>
          <td class="grade-cell">
            <div class="d-flex flex-wrap gap-2 align-items-start">
              <div class="input-group input-group-sm grade-input">
                <input type="number" min="0"${max ? ` max="${escapeHtml(max)}"` : ""} step="any" class="form-control" data-grade-for="${id}"
                  value="${graded ? escapeHtml(submission.grade) : ""}" placeholder="Marks" aria-label="Marks for ${escapeHtml(submission.studentName || "student")}">
                ${max ? `<span class="input-group-text">/ ${escapeHtml(max)}</span>` : ""}
              </div>
              <input type="text" class="form-control form-control-sm feedback-input" data-feedback-for="${id}" maxlength="1000"
                value="${escapeHtml(submission.feedback || "")}" placeholder="Feedback (optional)" aria-label="Feedback">
              <button type="button" class="btn btn-success btn-sm" data-action="save-grade" data-id="${id}">${graded ? "Update" : "Save"}</button>
            </div>
          </td></tr>`;
    }).join("");
}

function renderQuizzes() {
    const body = byId("quizTableBody");
    if (!state.quizzes.length) {
        body.innerHTML = `<tr><td colspan="5">${emptyState("bi-lightning", "No quizzes yet")}</td></tr>`;
        return;
    }
    body.innerHTML = state.quizzes.map((quiz) => {
        const count = Array.isArray(quiz.questions) ? quiz.questions.length : (quiz.question ? 1 : 0);
        const attempts = state.results.filter((result) => result.quizId === quiz.id).length;
        return `<tr>
          <td>${escapeHtml(quiz.title)}</td>
          <td>${escapeHtml(courseTitle(quiz.courseId))}</td>
          <td>${count}</td>
          <td>${attempts}</td>
          <td class="text-end"><button type="button" class="btn btn-outline-danger btn-sm" data-action="delete-quiz" data-id="${escapeHtml(quiz.id)}" aria-label="Delete ${escapeHtml(quiz.title)}"><i class="bi bi-trash" aria-hidden="true"></i></button></td>
        </tr>`;
    }).join("");
}

function renderContent() {
    const body = byId("contentTableBody");
    const rows = [
        ...state.lectures.map((item) => ({ ...item, kind: "lecture" })),
        ...state.resources.map((item) => ({ ...item, kind: "resource" }))
    ].sort((a, b) => timestampMillis(b.createdAt) - timestampMillis(a.createdAt));

    if (!rows.length) {
        body.innerHTML = `<tr><td colspan="4">${emptyState("bi-collection-play", "Nothing published yet")}</td></tr>`;
        return;
    }
    body.innerHTML = rows.map((item) => {
        const url = safeUrl(item.url);
        return `<tr>
          <td><span class="status-chip ${item.kind === "lecture" ? "status-info" : "status-neutral"}">${item.kind === "lecture" ? "Lecture" : "Resource"}</span></td>
          <td>${url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.title)}</a>` : escapeHtml(item.title)}</td>
          <td>${escapeHtml(courseTitle(item.courseId))}</td>
          <td class="text-end"><button type="button" class="btn btn-outline-danger btn-sm" data-action="delete-content" data-kind="${item.kind}" data-id="${escapeHtml(item.id)}" aria-label="Delete ${escapeHtml(item.title)}"><i class="bi bi-trash" aria-hidden="true"></i></button></td>
        </tr>`;
    }).join("");
}

function renderResults() {
    const body = byId("quizResultsBody");
    body.innerHTML = state.results.length
        ? state.results.map((result) => `
          <tr><td>${escapeHtml(result.studentName || "Student")}</td>
          <td>${escapeHtml(result.quizTitle || "Quiz")}</td>
          <td>${Number(result.score) || 0}/${Number(result.total) || 0}</td>
          <td>${Number(result.percentage) || 0}%</td>
          <td>${escapeHtml(formatDate(result.completedAt))}</td></tr>`).join("")
        : '<tr><td colspan="5" class="text-muted">No quiz results yet.</td></tr>';

    const byQuiz = new Map();
    state.results.forEach((result) => {
        const title = result.quizTitle || "Quiz";
        const entry = byQuiz.get(title) || { total: 0, count: 0 };
        entry.total += Number(result.percentage) || 0;
        entry.count += 1;
        byQuiz.set(title, entry);
    });

    if (progressChart) progressChart.destroy();
    const canvas = byId("teacherProgressChart");
    if (canvas && window.Chart) {
        const rgb = getComputedStyle(document.body).getPropertyValue("--main-rgb").trim() || "15, 118, 110";
        progressChart = new Chart(canvas, {
            type: "bar",
            data: {
                labels: [...byQuiz.keys()],
                datasets: [{
                    label: "Average score (%)",
                    data: [...byQuiz.values()].map((item) => Math.round(item.total / item.count)),
                    backgroundColor: `rgba(${rgb}, 0.75)`,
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

byId("onlyUngraded").addEventListener("change", renderSubmissions);

/* ------------------------------------------------------------------ */
/* Click actions                                                      */
/* ------------------------------------------------------------------ */

function showTab(target) {
    const trigger = document.querySelector(`[data-bs-target="${target}"]`);
    if (trigger) bootstrap.Tab.getOrCreateInstance(trigger).show();
}

document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const { action, id } = button.dataset;

    if (action === "goto-grading") showTab("#tab-assignments");
    else if (action === "edit-course") openEditCourse(id);
    else if (action === "delete-course") await deleteCourse(id, button);
    else if (action === "edit-assignment") openEditAssignment(id);
    else if (action === "delete-assignment") await removeDoc("assignments", id, "assignment", button);
    else if (action === "delete-quiz") await removeDoc("quizzes", id, "quiz", button);
    else if (action === "delete-content") await removeDoc(button.dataset.kind === "lecture" ? "lectures" : "resources", id, button.dataset.kind, button);
    else if (action === "save-grade") await saveGrade(id, button);
    else if (action === "delete-class") await removeDoc("liveClasses", id, "live class", button);
    else if (action === "delete-announcement") await removeDoc("announcements", id, "announcement", button);
});

async function removeDoc(collectionName, id, label, button) {
    if (!confirm(`Delete this ${label}? This cannot be undone.`)) return;
    button.disabled = true;
    try {
        await deleteDoc(doc(db, collectionName, id));
        toast(`The ${label} was deleted.`, "success");
        await loadAll();
    } catch (error) {
        button.disabled = false;
        toast(`Could not delete the ${label}: ${error.message}`, "danger");
    }
}

/* ---- courses ---- */

byId("courseForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = byId("addCourseBtn");
    const title = byId("courseTitle").value.trim();
    if (!title) return;

    setBusy(button, true, "Adding...");
    try {
        await addDoc(collection(db, "subjects"), {
            title,
            code: byId("courseCode").value.trim().toUpperCase(),
            description: byId("courseDescription").value.trim(),
            teacherId: state.uid,
            teacherName: state.profile.displayName || "Teacher",
            createdAt: serverTimestamp()
        });
        byId("courseForm").reset();
        toast("Course added.", "success");
        await loadAll();
    } catch (error) {
        toast(`Could not add course: ${error.message}`, "danger");
    } finally {
        setBusy(button, false);
    }
});

function openEditCourse(id) {
    const course = state.courses.find((item) => item.id === id);
    if (!course) return;
    editingCourseId = id;
    byId("editCourseName").value = course.title || "";
    byId("editCourseCode").value = course.code || "";
    byId("editCourseDesc").value = course.description || "";
    editCourseModal.show();
}

byId("editCourseForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!editingCourseId) return;
    const button = byId("saveCourseBtn");
    setBusy(button, true, "Saving...");
    try {
        await updateDoc(doc(db, "subjects", editingCourseId), {
            title: byId("editCourseName").value.trim(),
            code: byId("editCourseCode").value.trim().toUpperCase(),
            description: byId("editCourseDesc").value.trim()
        });
        editCourseModal.hide();
        toast("Course updated.", "success");
        await loadAll();
    } catch (error) {
        toast(`Could not update course: ${error.message}`, "danger");
    } finally {
        setBusy(button, false);
    }
});

async function deleteCourse(id, button) {
    const course = state.courses.find((item) => item.id === id);
    if (!confirm(`Delete "${course?.title || "this course"}" together with its assignments, quizzes, lectures, resources and enrollments? This cannot be undone.`)) return;
    button.disabled = true;
    try {
        await cascadeDeleteCourse(db, id, state.uid);
        toast("Course and its content deleted.", "success");
        await loadAll();
    } catch (error) {
        button.disabled = false;
        toast(`Could not delete the course: ${error.message}`, "danger");
    }
}

/* ---- assignments ---- */

byId("assignmentForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = byId("addAssignmentBtn");
    const courseId = byId("assignmentCourse").value;
    const title = byId("assignmentTitle").value.trim();
    const file = byId("assignmentFile").files[0];
    if (!courseId || !title) {
        toast("Select a course and enter an assignment title.", "warning");
        return;
    }

    setBusy(button, true, file ? "Uploading..." : "Adding...");
    try {
        const fileData = file ? await uploadToCloudinary(file, "assignments") : null;
        await addDoc(collection(db, "assignments"), {
            courseId,
            teacherId: state.uid,
            title,
            description: byId("assignmentDescription").value.trim(),
            dueDate: byId("assignmentDueDate").value,
            maxMarks: Number(byId("assignmentMaxMarks").value) || 100,
            rubric: byId("assignmentRubric").value.trim(),
            fileUrl: fileData?.url || "",
            createdAt: serverTimestamp()
        });
        byId("assignmentForm").reset();
        byId("assignmentMaxMarks").value = 100;
        toast("Assignment added.", "success");
        await loadAll();
    } catch (error) {
        toast(`Could not add assignment: ${error.message}`, "danger");
    } finally {
        setBusy(button, false);
    }
});

function openEditAssignment(id) {
    const assignment = state.assignments.find((item) => item.id === id);
    if (!assignment) return;
    editingAssignmentId = id;
    byId("editAssignmentName").value = assignment.title || "";
    byId("editAssignmentDesc").value = assignment.description || "";
    byId("editAssignmentDue").value = assignment.dueDate || "";
    byId("editAssignmentMax").value = assignment.maxMarks || 100;
    byId("editAssignmentRubric").value = assignment.rubric || "";
    editAssignmentModal.show();
}

byId("editAssignmentForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!editingAssignmentId) return;
    const button = byId("saveAssignmentBtn");
    setBusy(button, true, "Saving...");
    try {
        await updateDoc(doc(db, "assignments", editingAssignmentId), {
            title: byId("editAssignmentName").value.trim(),
            description: byId("editAssignmentDesc").value.trim(),
            dueDate: byId("editAssignmentDue").value,
            maxMarks: Number(byId("editAssignmentMax").value) || 100,
            rubric: byId("editAssignmentRubric").value.trim()
        });
        editAssignmentModal.hide();
        toast("Assignment updated.", "success");
        await loadAll();
    } catch (error) {
        toast(`Could not update assignment: ${error.message}`, "danger");
    } finally {
        setBusy(button, false);
    }
});

/* ---- grading ---- */

async function saveGrade(submissionId, button) {
    const gradeInput = document.querySelector(`[data-grade-for="${CSS.escape(submissionId)}"]`);
    const feedbackInput = document.querySelector(`[data-feedback-for="${CSS.escape(submissionId)}"]`);
    const submission = state.submissions.find((item) => item.id === submissionId);
    const assignment = state.assignments.find((item) => item.id === submission?.assignmentId);
    const marks = Number(gradeInput.value);
    const max = assignment?.maxMarks;

    if (gradeInput.value === "" || Number.isNaN(marks) || marks < 0) {
        toast("Enter a valid, non-negative mark.", "warning");
        return;
    }
    if (max && marks > max) {
        toast(`Marks cannot be higher than the maximum (${max}).`, "warning");
        return;
    }

    button.disabled = true;
    try {
        await updateDoc(doc(db, "submissions", submissionId), {
            grade: marks,
            feedback: feedbackInput.value.trim()
        });
        toast("Grade saved.", "success");
        await loadAll();
    } catch (error) {
        button.disabled = false;
        toast(`Could not save the grade: ${error.message}`, "danger");
    }
}

/* ---- quizzes ---- */

function questionEditorHtml(number) {
    return `
      <fieldset class="quiz-question-editor">
        <legend>Question ${number}</legend>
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
        </select>
      </fieldset>`;
}

function addQuestionEditor() {
    const container = byId("quizQuestions");
    const number = container.querySelectorAll(".quiz-question-editor").length + 1;
    container.insertAdjacentHTML("beforeend", questionEditorHtml(number));
}

const MAX_QUESTIONS = 100;

byId("addQuestionBtn").addEventListener("click", () => {
    const currentQuestions = document.querySelectorAll(".quiz-question-editor").length;
    if (currentQuestions >= MAX_QUESTIONS) {
        toast(`Maximum ${MAX_QUESTIONS} questions allowed per quiz (Firestore security rule limit).`, "warning");
        return;
    }
    addQuestionEditor();
});

byId("quizQuestions").addEventListener("click", (event) => {
    if (!event.target.classList.contains("remove-question-btn")) return;
    event.target.closest(".quiz-question-editor").remove();
    byId("quizQuestions").querySelectorAll(".quiz-question-editor legend").forEach((legend, index) => {
        legend.textContent = `Question ${index + 1}`;
    });
});

byId("quizForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = byId("addQuizBtn");
    const courseId = byId("quizCourse").value;
    const title = byId("quizTitle").value.trim();
    const editors = [...byId("quizQuestions").querySelectorAll(".quiz-question-editor")];
    if (!courseId || !title || !editors.length) {
        toast("Select a course, enter a quiz title and add at least one question.", "warning");
        return;
    }
    if (editors.length > MAX_QUESTIONS) {
        toast(`Maximum ${MAX_QUESTIONS} questions allowed per quiz (Firestore security rule limit).`, "warning");
        return;
    }

    const questions = editors.map((editor) => ({
        question: editor.querySelector('[data-field="question"]').value.trim(),
        options: Object.fromEntries(["A", "B", "C", "D"].map((key) => [
            key, editor.querySelector(`[data-option="${key}"]`).value.trim()
        ])),
        correctAnswer: editor.querySelector('[data-field="correctAnswer"]').value
    }));
    if (questions.some((item) => !item.question || Object.values(item.options).some((option) => !option))) {
        toast("Complete every question and answer option.", "warning");
        return;
    }

    setBusy(button, true, "Saving...");
    try {
        await addDoc(collection(db, "quizzes"), {
            courseId,
            courseTitle: courseTitle(courseId),
            teacherId: state.uid,
            title,
            questions,
            timeLimit: Math.max(0, Math.min(300, Number(byId("quizTimeLimit").value) || 0)),
            shuffle: byId("quizShuffle").checked,
            createdAt: serverTimestamp()
        });
        byId("quizForm").reset();
        byId("quizQuestions").innerHTML = "";
        addQuestionEditor();
        toast("Quiz added.", "success");
        await loadAll();
    } catch (error) {
        toast(`Could not save quiz: ${error.message}`, "danger");
    } finally {
        setBusy(button, false);
    }
});

/* ---- live classes ---- */

function renderClasses() {
    const body = byId("classTableBody");
    if (!state.liveClasses.length) {
        body.innerHTML = `<tr><td colspan="5">${emptyState("bi-camera-video", "No live classes scheduled")}</td></tr>`;
        return;
    }
    body.innerHTML = [...state.liveClasses]
        .sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt))
        .map((item) => {
            const url = safeUrl(item.url);
            return `<tr>
              <td>${escapeHtml(item.title)}</td>
              <td>${escapeHtml(courseTitle(item.courseId))}</td>
              <td class="text-nowrap">${escapeHtml(formatDateTime(item.startsAt))}</td>
              <td>${url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">Open</a>` : "—"}</td>
              <td class="text-end"><button type="button" class="btn btn-outline-danger btn-sm" data-action="delete-class" data-id="${escapeHtml(item.id)}" aria-label="Delete ${escapeHtml(item.title)}"><i class="bi bi-trash" aria-hidden="true"></i></button></td>
            </tr>`;
        }).join("");
}

byId("classForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = byId("addClassBtn");
    const courseId = byId("classCourse").value;
    const title = byId("classTitle").value.trim();
    const start = new Date(byId("classStart").value);
    const url = safeUrl(byId("classUrl").value.trim());
    if (!courseId || !title || Number.isNaN(start.getTime())) {
        toast("Select a course and enter a title, date and time.", "warning");
        return;
    }
    if (!url) {
        toast("Enter a valid HTTP or HTTPS meeting link.", "warning");
        return;
    }
    setBusy(button, true, "Scheduling...");
    try {
        await addDoc(collection(db, "liveClasses"), {
            courseId, courseTitle: courseTitle(courseId), teacherId: state.uid,
            title, url, startsAt: start.toISOString(), createdAt: serverTimestamp()
        });
        byId("classForm").reset();
        toast("Live class scheduled.", "success");
        await loadAll();
    } catch (error) {
        toast(`Could not schedule the class: ${error.message}`, "danger");
    } finally {
        setBusy(button, false);
    }
});

/* ---- attendance ---- */

function enrolledStudents(courseId) {
    const students = new Map();
    state.enrollments.filter((item) => item.courseId === courseId)
        .forEach((item) => students.set(item.studentId, item.studentName || "Student"));
    return [...students].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
}

function renderAttendanceEditor() {
    const courseId = byId("attendanceCourse").value;
    const date = byId("attendanceDate").value;
    const list = byId("attendanceList");
    const save = byId("saveAttendanceBtn");

    renderAttendanceSummary(courseId);

    if (!courseId || !date) {
        list.innerHTML = emptyState("bi-person-check", "Choose a course and a date");
        save.disabled = true;
        return;
    }
    const students = enrolledStudents(courseId);
    if (!students.length) {
        list.innerHTML = emptyState("bi-people", "No students enrolled yet");
        save.disabled = true;
        return;
    }
    const existing = state.attendance.find((item) => item.id === `${courseId}_${date}`);
    list.innerHTML = students.map((student) => {
        const present = existing?.records && student.id in existing.records ? existing.records[student.id] === true : true;
        return `<label class="attendance-row"><span>${escapeHtml(student.name)}</span>
          <span class="form-check form-switch m-0"><input class="form-check-input" type="checkbox" role="switch"
            data-student="${escapeHtml(student.id)}" ${present ? "checked" : ""} aria-label="Present: ${escapeHtml(student.name)}"></span></label>`;
    }).join("");
    save.disabled = false;
}

function renderAttendanceSummary(courseId) {
    const body = byId("attendanceSummaryBody");
    const sessions = state.attendance.filter((item) => item.courseId === courseId);
    if (!courseId || !sessions.length) {
        body.innerHTML = '<tr><td colspan="4" class="text-muted">No attendance recorded for this course yet.</td></tr>';
        return;
    }
    body.innerHTML = enrolledStudents(courseId).map((student) => {
        const counted = sessions.filter((item) => item.records && student.id in item.records);
        const present = counted.filter((item) => item.records[student.id] === true).length;
        const percent = counted.length ? Math.round((present * 100) / counted.length) : 0;
        const tone = percent >= 75 ? "status-success" : percent >= 50 ? "status-warning" : "status-danger";
        return `<tr><td>${escapeHtml(student.name)}</td><td>${present}</td><td>${counted.length}</td>
          <td><span class="status-chip ${tone}">${percent}%</span></td></tr>`;
    }).join("");
}

byId("attendanceCourse").addEventListener("change", renderAttendanceEditor);
byId("attendanceDate").addEventListener("change", renderAttendanceEditor);

byId("saveAttendanceBtn").addEventListener("click", async () => {
    const button = byId("saveAttendanceBtn");
    const courseId = byId("attendanceCourse").value;
    const date = byId("attendanceDate").value;
    if (!courseId || !date) return;
    const records = {};
    byId("attendanceList").querySelectorAll("[data-student]").forEach((input) => {
        records[input.dataset.student] = input.checked;
    });
    setBusy(button, true, "Saving...");
    try {
        await setDoc(doc(db, "attendance", `${courseId}_${date}`), {
            courseId, teacherId: state.uid, date, records, updatedAt: serverTimestamp()
        });
        toast("Attendance saved.", "success");
        await loadAll();
    } catch (error) {
        toast(`Could not save attendance: ${error.message}`, "danger");
    } finally {
        setBusy(button, false);
    }
});

/* ---- announcements ---- */

function renderAnnouncements() {
    const box = byId("announceList");
    if (!state.announcements.length) {
        box.innerHTML = emptyState("bi-megaphone", "No announcements yet", "Post one above and your students will see it.");
        return;
    }
    box.innerHTML = [...state.announcements]
        .sort((a, b) => timestampMillis(b.createdAt) - timestampMillis(a.createdAt))
        .map((item) => `<article class="announce-card">
          <div class="announce-meta"><span class="status-chip status-info">${escapeHtml(courseTitle(item.courseId))}</span>
            <span>${escapeHtml(formatDate(item.createdAt))}</span></div>
          <div class="d-flex justify-content-between align-items-start gap-2">
            <h6>${escapeHtml(item.title)}</h6>
            <button type="button" class="btn btn-outline-danger btn-sm" data-action="delete-announcement" data-id="${escapeHtml(item.id)}" aria-label="Delete announcement"><i class="bi bi-trash" aria-hidden="true"></i></button>
          </div>
          <p class="announce-body">${escapeHtml(item.body)}</p>
        </article>`).join("");
}

byId("announceForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = byId("addAnnounceBtn");
    const target = byId("announceCourse").value;
    const title = byId("announceTitle").value.trim();
    const body = byId("announceBody").value.trim();
    if (!target || !title || !body) {
        toast("Choose who to send it to, then enter a title and message.", "warning");
        return;
    }
    const courseIds = target === "__all__" ? state.courses.map((course) => course.id) : [target];
    setBusy(button, true, "Posting...");
    try {
        await Promise.all(courseIds.map((courseId) => addDoc(collection(db, "announcements"), {
            title, body, scope: "course", courseId,
            authorId: state.uid,
            authorName: state.profile.displayName || "User",
            authorRole: "teacher",
            createdAt: serverTimestamp()
        })));
        byId("announceForm").reset();
        toast(`Announcement posted to ${courseIds.length} course${courseIds.length === 1 ? "" : "s"}.`, "success");
        await loadAll();
    } catch (error) {
        toast(`Could not post the announcement: ${error.message}`, "danger");
    } finally {
        setBusy(button, false);
    }
});

/* ---- CSV export ---- */

byId("exportGradesBtn").addEventListener("click", () => {
    const rows = liveSubmissions();
    if (!rows.length) {
        toast("There are no submissions to export yet.", "info");
        return;
    }
    const assignmentById = new Map(state.assignments.map((assignment) => [assignment.id, assignment]));
    downloadCsv(`assignment-grades-${todayInputValue()}.csv`, [
        ["Student", "Course", "Assignment", "Marks", "Max marks", "Feedback", "Submitted", "Status"],
        ...rows.map((submission) => {
            const assignment = assignmentById.get(submission.assignmentId);
            const submitted = submission.submittedAt?.toDate?.();
            return [
                submission.studentName || "", courseTitle(assignment?.courseId), assignment?.title || "",
                isGraded(submission) ? submission.grade : "", assignment?.maxMarks || "",
                submission.feedback || "", submitted ? submitted.toISOString() : "",
                isGraded(submission) ? "Graded" : "Pending"
            ];
        })
    ]);
});

byId("exportQuizBtn").addEventListener("click", () => {
    if (!state.results.length) {
        toast("There are no quiz results to export yet.", "info");
        return;
    }
    downloadCsv(`quiz-results-${todayInputValue()}.csv`, [
        ["Student", "Quiz", "Score", "Total", "Percentage", "Date"],
        ...state.results.map((result) => [
            result.studentName || "", result.quizTitle || "", result.score ?? "", result.total ?? "",
            result.percentage ?? "", result.completedAt?.toDate?.().toISOString() || ""
        ])
    ]);
});

/* ---- resources and lectures ---- */

byId("resourceForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = byId("addResourceBtn");
    const courseId = byId("resourceCourse").value;
    const title = byId("resourceTitle").value.trim();
    const externalUrl = byId("resourceUrl").value.trim();
    const file = byId("resourceFile").files[0];
    if (!courseId || !title || (!externalUrl && !file)) {
        toast("Select a course and provide either an external URL or a file.", "warning");
        return;
    }
    const url = externalUrl ? safeUrl(externalUrl) : "";
    if (externalUrl && !url) {
        toast("Enter a valid HTTP or HTTPS resource URL.", "warning");
        return;
    }

    setBusy(button, true, file ? "Uploading..." : "Adding...");
    try {
        const fileData = file ? await uploadToCloudinary(file, "course-resources") : null;
        await addDoc(collection(db, "resources"), {
            courseId,
            courseTitle: courseTitle(courseId),
            teacherId: state.uid,
            title,
            url: fileData?.url || url,
            source: fileData ? "upload" : "external",
            createdAt: serverTimestamp()
        });
        byId("resourceForm").reset();
        toast("Course resource added.", "success");
        await loadAll();
    } catch (error) {
        toast(`Could not add resource: ${error.message}`, "danger");
    } finally {
        setBusy(button, false);
    }
});

byId("lectureForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = byId("addLectureBtn");
    const courseId = byId("lectureCourse").value;
    const title = byId("lectureTitle").value.trim();
    const url = safeUrl(byId("lectureUrl").value.trim());
    if (!courseId || !title) {
        toast("Select a course and enter a lecture title.", "warning");
        return;
    }
    if (!url) {
        toast("Enter a valid HTTP or HTTPS video link.", "warning");
        return;
    }

    setBusy(button, true, "Adding...");
    try {
        await addDoc(collection(db, "lectures"), {
            courseId,
            courseTitle: courseTitle(courseId),
            teacherId: state.uid,
            title,
            url,
            createdAt: serverTimestamp()
        });
        byId("lectureForm").reset();
        toast("Lecture added.", "success");
        await loadAll();
    } catch (error) {
        toast(`Could not add lecture: ${error.message}`, "danger");
    } finally {
        setBusy(button, false);
    }
});

/* ------------------------------------------------------------------ */
/* Chat (one room per course, plus a General room)                    */
/* ------------------------------------------------------------------ */

const chatWindow = byId("chatPopup");
const chatBox = byId("chatBox");
const chatInput = byId("chatInput");
const roomSelect = byId("chatRoomSelect");
let unsubscribeChat = null;
let currentRoom = "general";
let aiLoaded = false;

function setChatTab(panel) {
    const isAi = panel === "ai";
    byId("teacherGlobalChatPanel").classList.toggle("d-none", isAi);
    byId("teacherAiChatPanel").classList.toggle("d-none", !isAi);
    byId("teacherGlobalChatTab").classList.toggle("active", !isAi);
    byId("teacherAiChatTab").classList.toggle("active", isAi);
    byId("teacherGlobalChatTab").setAttribute("aria-selected", String(!isAi));
    byId("teacherAiChatTab").setAttribute("aria-selected", String(isAi));

    if (isAi && !aiLoaded) {
        aiLoaded = true;
        const frame = byId("teacherAiChatPanel").querySelector("iframe");
        frame.addEventListener("load", () => byId("aiLoading").classList.add("d-none"), { once: true });
        frame.src = frame.dataset.src;
    }
}

function fillRoomSelect() {
    const options = [{ id: "general", title: "General (everyone)" }]
        .concat(state.courses.map((course) => ({ id: course.id, title: course.title })));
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
            ? '<div class="text-danger small p-2">Chat needs a database index. Deploy firestore.indexes.json (see README).</div>'
            : `<div class="text-danger small p-2">Chat could not be loaded: ${escapeHtml(error.message || "Unknown error")}</div>`;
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

byId("chatToggleBtn").addEventListener("click", () => openChat("global"));
byId("aiChatToggleBtn").addEventListener("click", () => openChat("ai"));
byId("teacherGlobalChatTab").addEventListener("click", () => {
    setChatTab("global");
    if (!unsubscribeChat) {
        fillRoomSelect();
        subscribeChat();
    }
});
byId("teacherAiChatTab").addEventListener("click", () => setChatTab("ai"));
byId("closeChatBtn").addEventListener("click", closeChat);
byId("backChatBtn")?.addEventListener("click", closeChat);

async function sendChat() {
    const text = chatInput.value.trim();
    if (!text) return;
    const sendBtn = byId("sendChatBtn");
    chatInput.disabled = true;
    sendBtn.disabled = true;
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
        sendBtn.disabled = false;
        chatInput.focus();
    }
}

byId("sendChatBtn").addEventListener("click", sendChat);
chatInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
        event.preventDefault();
        sendChat();
    }
});
