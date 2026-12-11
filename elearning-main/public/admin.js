import { auth, db, firebaseConfig } from "./firebase-config.js?v=8";
import {
    createUserWithEmailAndPassword, deleteUser, getAuth, sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-app.js";
import {
    addDoc, collection, deleteDoc, doc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, updateDoc, where
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";
import {
    cascadeDeleteCourse, emptyState, escapeHtml, formatDate, initTabs, requireRole, setBusy,
    toast, wireLogout
} from "./common.js?v=4";

const byId = (id) => document.getElementById(id);
const editUserModal = new bootstrap.Modal(byId("editUserModal"));

const state = { uid: "", profile: null, users: [], courses: [], enrollments: [], announcements: [] };
let rolesChart;
let courseChart;
let editingUserId = null;

requireRole(auth, db, "admin", async ({ user, profile }) => {
    state.uid = user.uid;
    state.profile = profile;
    const name = profile.displayName || "Admin";
    byId("adminName").textContent = name;
    byId("welcomeText").textContent = `Welcome, ${name}!`;
    wireLogout(auth, byId("logoutBtn"));
    initTabs();
    await loadAll();
});

async function loadAll() {
    try {
        const [users, courses, enrollments, announcements] = await Promise.all([
            getDocs(collection(db, "users")),
            getDocs(collection(db, "subjects")),
            getDocs(collection(db, "enrollments")),
            getDocs(query(collection(db, "announcements"), orderBy("createdAt", "desc"), limit(100)))
        ]);
        state.announcements = announcements.docs.map((item) => ({ id: item.id, ...item.data() }));
        state.users = users.docs.map((item) => ({ id: item.id, ...item.data() }));
        state.courses = courses.docs.map((item) => ({ id: item.id, ...item.data() }));
        state.enrollments = enrollments.docs.map((item) => item.data());
        renderAll();
    } catch (error) {
        console.error("Could not load admin dashboard:", error);
        toast(`Could not load admin dashboard: ${error.message}`, "danger");
    }
}

function renderAll() {
    renderStats();
    renderUsers();
    renderCourses();
    renderAudience();
    renderAnnouncements();
    renderCharts();
}

function renderStats() {
    byId("statUsers").textContent = state.users.length;
    byId("statStudents").textContent = state.users.filter((user) => user.role === "student").length;
    byId("statTeachers").textContent = state.users.filter((user) => user.role === "teacher").length;
    byId("statCourses").textContent = state.courses.length;
}

function renderUsers() {
    const body = byId("userTableBody");
    const term = byId("userSearch").value.trim().toLowerCase();
    const users = state.users.filter((user) => !term
        || [user.displayName, user.email, user.role].some((field) => String(field || "").toLowerCase().includes(term)));

    if (!users.length) {
        body.innerHTML = `<tr><td colspan="4">${emptyState("bi-people", term ? "No users match your search" : "No users found")}</td></tr>`;
        return;
    }

    body.innerHTML = users.map((user) => {
        const isSelf = user.id === state.uid;
        const canManage = user.role !== "admin" && !isSelf;
        const editBtn = `<button type="button" class="btn btn-sm btn-outline-primary" data-action="edit-user" data-id="${escapeHtml(user.id)}"
                 title="Edit user"><i class="bi bi-pencil" aria-hidden="true"></i> Edit</button>`;
        const toggle = canManage
            ? `<button type="button" class="btn btn-sm ${user.disabled ? "btn-outline-success" : "btn-outline-warning"}"
                 data-action="toggle-user" data-id="${escapeHtml(user.id)}" data-disabled="${user.disabled === true}">
                 ${user.disabled === true ? "Enable" : "Disable"}</button>`
            : "";
        const delBtn = canManage
            ? `<button type="button" class="btn btn-sm btn-outline-danger" data-action="delete-user" data-id="${escapeHtml(user.id)}"
                 title="Delete user"><i class="bi bi-trash" aria-hidden="true"></i> Delete</button>`
            : "";
        const reset = user.email
            ? `<button type="button" class="btn btn-sm btn-outline-secondary" data-action="reset-password" data-email="${escapeHtml(user.email)}"
                 title="Send a password reset email"><i class="bi bi-envelope-at" aria-hidden="true"></i> Reset password</button>`
            : "";
        return `<tr>
          <td>${escapeHtml(user.displayName || "N/A")}${isSelf ? ' <span class="status-chip status-neutral">You</span>' : ""}</td>
          <td>${escapeHtml(user.email || "N/A")}</td>
          <td><span class="badge bg-secondary text-capitalize">${escapeHtml(user.role || "N/A")}</span>
            ${user.disabled === true ? '<span class="badge bg-danger ms-1">Disabled</span>' : ""}</td>
          <td class="text-end text-nowrap">${editBtn} ${reset} ${toggle} ${delBtn}</td>
        </tr>`;
    }).join("");
}

function renderCourses() {
    const body = byId("allCoursesTableBody");
    if (!state.courses.length) {
        body.innerHTML = `<tr><td colspan="5">${emptyState("bi-journal", "No courses yet")}</td></tr>`;
        return;
    }
    body.innerHTML = state.courses.map((course) => {
        const students = state.enrollments.filter((item) => item.courseId === course.id).length;
        return `<tr>
          <td><span class="course-code">${escapeHtml(course.code || "—")}</span></td>
          <td>${escapeHtml(course.title || "N/A")}</td>
          <td>${escapeHtml(course.teacherName || "Unassigned")}</td>
          <td>${students}</td>
          <td class="text-end"><button type="button" class="btn btn-sm btn-outline-danger" data-action="delete-course" data-id="${escapeHtml(course.id)}">Delete</button></td>
        </tr>`;
    }).join("");
}

byId("userSearch").addEventListener("input", renderUsers);

/* ---- actions ---- */

document.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const { action, id } = button.dataset;

    if (action === "edit-user") openEditUser(id);
    else if (action === "toggle-user") await toggleUser(id, button);
    else if (action === "delete-user") await removeUser(id, button);
    else if (action === "reset-password") await resetPassword(button.dataset.email, button);
    else if (action === "delete-course") await deleteCourse(id, button);
    else if (action === "delete-announcement") await deleteAnnouncement(id, button);
});

async function toggleUser(userId, button) {
    const disabled = button.dataset.disabled === "true";
    if (!confirm(`${disabled ? "Enable" : "Disable"} this user?`)) return;
    button.disabled = true;
    try {
        await updateDoc(doc(db, "users", userId), { disabled: !disabled });
        toast(`User ${disabled ? "enabled" : "disabled"}.`, "success");
        await loadAll();
    } catch (error) {
        button.disabled = false;
        toast(`Could not update user status: ${error.message}`, "danger");
    }
}

function openEditUser(userId) {
    const user = state.users.find((item) => item.id === userId);
    if (!user) return;
    editingUserId = userId;
    const isSelf = userId === state.uid;
    byId("editUserName").value = user.displayName || "";
    byId("editUserEmail").value = user.email || "";
    byId("editUserRole").value = user.role || "student";
    byId("editUserDisabled").checked = user.disabled === true;
    byId("editUserRole").disabled = isSelf;
    byId("editUserDisabled").disabled = isSelf;
    editUserModal.show();
}

byId("editUserForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!editingUserId) return;
    const user = state.users.find((item) => item.id === editingUserId);
    const displayName = byId("editUserName").value.trim();
    if (!displayName) {
        toast("Enter a name.", "warning");
        return;
    }

    const button = byId("saveUserBtn");
    setBusy(button, true, "Saving...");
    try {
        const isSelf = editingUserId === state.uid;
        const updates = isSelf
            ? { displayName }
            : {
                displayName,
                role: byId("editUserRole").value,
                disabled: byId("editUserDisabled").checked
            };
        await updateDoc(doc(db, "users", editingUserId), updates);

        // Keep cached display names in sync on courses, enrollments, submissions, quiz results and announcements
        if (user && displayName !== user.displayName) {
            const [coursesSnap, enrollSnap, subSnap, quizResSnap, annSnap] = await Promise.all([
                getDocs(query(collection(db, "subjects"), where("teacherId", "==", editingUserId))),
                getDocs(query(collection(db, "enrollments"), where("studentId", "==", editingUserId))),
                getDocs(query(collection(db, "submissions"), where("studentId", "==", editingUserId))),
                getDocs(query(collection(db, "quizResults"), where("studentId", "==", editingUserId))),
                getDocs(query(collection(db, "announcements"), where("authorId", "==", editingUserId)))
            ]);
            await Promise.all([
                ...coursesSnap.docs.map((item) => updateDoc(item.ref, { teacherName: displayName })),
                ...enrollSnap.docs.map((item) => updateDoc(item.ref, { studentName: displayName })),
                ...subSnap.docs.map((item) => updateDoc(item.ref, { studentName: displayName })),
                ...quizResSnap.docs.map((item) => updateDoc(item.ref, { studentName: displayName })),
                ...annSnap.docs.map((item) => updateDoc(item.ref, { authorName: displayName }))
            ]);
        }

        editUserModal.hide();
        toast("User updated.", "success");
        await loadAll();
    } catch (error) {
        toast(`Could not update user: ${error.message}`, "danger");
    } finally {
        setBusy(button, false);
    }
});

async function removeUser(userId, button) {
    const user = state.users.find((item) => item.id === userId);
    if (!user || userId === state.uid || user.role === "admin") return;

    const label = user.displayName || user.email || "this user";
    const extra = user.role === "teacher"
        ? "This will also delete all courses, assignments, quizzes, lectures and resources created by this teacher."
        : "This will also delete their enrollments, submissions, quiz results and lecture progress.";
    if (!confirm(`Delete ${user.role || "user"} "${label}"? ${extra} This cannot be undone.`)) return;

    button.disabled = true;
    try {
        // Delete any courses owned by this user (and all nested course data)
        const teacherCourses = state.courses.filter((course) => course.teacherId === userId);
        for (const course of teacherCourses) {
            await cascadeDeleteCourse(db, course.id);
        }

        // Delete remaining user-authored announcements, teacher submissions/quizResults, and student records
        const [annSnap, teacherSubSnap, teacherQuizSnap, enrollSnap, progressSnap, subSnap, quizResSnap] = await Promise.all([
            getDocs(query(collection(db, "announcements"), where("authorId", "==", userId))),
            getDocs(query(collection(db, "submissions"), where("teacherId", "==", userId))),
            getDocs(query(collection(db, "quizResults"), where("teacherId", "==", userId))),
            getDocs(query(collection(db, "enrollments"), where("studentId", "==", userId))),
            getDocs(query(collection(db, "lectureProgress"), where("studentId", "==", userId))),
            getDocs(query(collection(db, "submissions"), where("studentId", "==", userId))),
            getDocs(query(collection(db, "quizResults"), where("studentId", "==", userId)))
        ]);
        await Promise.all([
            ...annSnap.docs.map((item) => deleteDoc(item.ref)),
            ...teacherSubSnap.docs.map((item) => deleteDoc(item.ref)),
            ...teacherQuizSnap.docs.map((item) => deleteDoc(item.ref)),
            ...enrollSnap.docs.map((item) => deleteDoc(item.ref)),
            ...progressSnap.docs.map((item) => deleteDoc(item.ref)),
            ...subSnap.docs.map((item) => deleteDoc(item.ref)),
            ...quizResSnap.docs.map((item) => deleteDoc(item.ref))
        ]);

        await deleteDoc(doc(db, "users", userId));
        toast(`${label} deleted and access revoked.`, "success");
        await loadAll();
    } catch (error) {
        button.disabled = false;
        toast(`Could not delete user: ${error.message}`, "danger");
    }
}

async function resetPassword(email, button) {
    if (!confirm(`Send a password reset email to ${email}?`)) return;
    button.disabled = true;
    try {
        await sendPasswordResetEmail(auth, email);
        toast(`Reset email sent to ${email}.`, "success");
    } catch (error) {
        toast(`Could not send the reset email: ${error.message}`, "danger");
    } finally {
        button.disabled = false;
    }
}

async function deleteCourse(courseId, button) {
    const course = state.courses.find((item) => item.id === courseId);
    if (!confirm(`Delete "${course?.title || "this course"}" together with its assignments, quizzes, lectures, resources and enrollments? This cannot be undone.`)) return;
    button.disabled = true;
    try {
        await cascadeDeleteCourse(db, courseId);
        toast("Course and its content deleted.", "success");
        await loadAll();
    } catch (error) {
        button.disabled = false;
        toast(`Could not delete course: ${error.message}`, "danger");
    }
}

/* ---- announcements ---- */

const courseName = (id) => state.courses.find((course) => course.id === id)?.title || "Deleted course";

function renderAudience() {
    const select = byId("announceAudience");
    const chosen = select.value;
    select.innerHTML = '<option value="__all__">Everyone (all users)</option>' + state.courses.map((course) =>
        `<option value="${escapeHtml(course.id)}">Course: ${escapeHtml(course.title || "Untitled")}</option>`).join("");
    if (chosen) select.value = chosen;
}

function renderAnnouncements() {
    const box = byId("announceList");
    if (!state.announcements.length) {
        box.innerHTML = emptyState("bi-megaphone", "No announcements yet");
        return;
    }
    box.innerHTML = state.announcements.map((item) => {
        const admin = item.authorRole === "admin";
        return `<article class="announce-card ${admin ? "announce-admin" : ""}">
          <div class="announce-meta">
            <span class="status-chip ${admin ? "status-warning" : "status-info"}">${admin ? "Admin" : "Teacher"}</span>
            <span>${escapeHtml(item.authorName || "")}</span>
            <span>&middot; ${escapeHtml(item.scope === "all" ? "Everyone" : courseName(item.courseId))}</span>
            <span>&middot; ${escapeHtml(formatDate(item.createdAt))}</span>
          </div>
          <div class="d-flex justify-content-between align-items-start gap-2">
            <h6>${escapeHtml(item.title || "")}</h6>
            <button type="button" class="btn btn-outline-danger btn-sm" data-action="delete-announcement" data-id="${escapeHtml(item.id)}" aria-label="Delete announcement"><i class="bi bi-trash" aria-hidden="true"></i></button>
          </div>
          <p class="announce-body">${escapeHtml(item.body || "")}</p>
        </article>`;
    }).join("");
}

byId("announceForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = byId("addAnnounceBtn");
    const audience = byId("announceAudience").value;
    const title = byId("announceTitle").value.trim();
    const body = byId("announceBody").value.trim();
    if (!title || !body) return;

    setBusy(button, true, "Posting...");
    try {
        await addDoc(collection(db, "announcements"), {
            title, body,
            scope: audience === "__all__" ? "all" : "course",
            courseId: audience === "__all__" ? "" : audience,
            authorId: state.uid,
            authorName: state.profile?.displayName || "User",
            authorRole: "admin",
            createdAt: serverTimestamp()
        });
        byId("announceForm").reset();
        toast("Announcement posted.", "success");
        await loadAll();
    } catch (error) {
        toast(`Could not post the announcement: ${error.message}`, "danger");
    } finally {
        setBusy(button, false);
    }
});

async function deleteAnnouncement(id, button) {
    if (!confirm("Delete this announcement?")) return;
    button.disabled = true;
    try {
        await deleteDoc(doc(db, "announcements", id));
        toast("Announcement deleted.", "success");
        await loadAll();
    } catch (error) {
        button.disabled = false;
        toast(`Could not delete the announcement: ${error.message}`, "danger");
    }
}

/* ---- analytics ---- */

function renderCharts() {
    byId("statEnrollments").textContent = state.enrollments.length;
    if (!window.Chart) return;
    const rgb = getComputedStyle(document.body).getPropertyValue("--main-rgb").trim() || "15, 118, 110";

    const roleCount = (role) => state.users.filter((user) => user.role === role).length;
    if (rolesChart) rolesChart.destroy();
    rolesChart = new Chart(byId("rolesChart"), {
        type: "doughnut",
        data: {
            labels: ["Students", "Teachers", "Admins"],
            datasets: [{ data: [roleCount("student"), roleCount("teacher"), roleCount("admin")], backgroundColor: [`rgb(${rgb})`, "#d97706", "#2f7fb0"] }]
        },
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: "bottom" } } }
    });

    if (courseChart) courseChart.destroy();
    courseChart = new Chart(byId("courseChart"), {
        type: "bar",
        data: {
            labels: state.courses.map((course) => course.code || course.title || "Course"),
            datasets: [{
                label: "Students",
                data: state.courses.map((course) => state.enrollments.filter((item) => item.courseId === course.id).length),
                backgroundColor: `rgba(${rgb}, 0.75)`,
                borderRadius: 8
            }]
        },
        options: { responsive: true, maintainAspectRatio: false, scales: { y: { beginAtZero: true, ticks: { precision: 0 } } } }
    });
}

// Submissions and quiz results are only counted when the Analytics tab is opened.
document.querySelector('[data-bs-target="#tab-analytics"]').addEventListener("shown.bs.tab", async () => {
    try {
        const [submissions, results] = await Promise.all([
            getDocs(collection(db, "submissions")),
            getDocs(collection(db, "quizResults"))
        ]);
        byId("statSubmissions").textContent = submissions.size;
        byId("statAttempts").textContent = results.size;
        byId("statAvgScore").textContent = results.size
            ? `${Math.round(results.docs.reduce((sum, item) => sum + (Number(item.data().percentage) || 0), 0) / results.size)}%`
            : "--";
    } catch (error) {
        toast(`Could not load analytics: ${error.message}`, "danger");
    }
});

/* ---- add user ---- */

byId("addUserForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const button = byId("addUserBtn");
    setBusy(button, true, "Adding...");

    const name = byId("newUserName").value.trim();
    const email = byId("newUserEmail").value.trim();
    const password = byId("newUserPassword").value;
    const role = byId("newUserRole").value;
    let createdUser = null;
    let profileCreated = false;
    let secondaryApp = null;

    try {
        // Create a fresh secondary app for this operation to avoid state issues
        secondaryApp = initializeApp(firebaseConfig, "Secondary-" + Date.now());
        const tempAuth = getAuth(secondaryApp);

        const credential = await createUserWithEmailAndPassword(tempAuth, email, password);
        createdUser = credential.user;

        await setDoc(doc(db, "users", createdUser.uid), {
            displayName: name,
            email,
            role,
            disabled: false,
            createdAt: serverTimestamp()
        });
        profileCreated = true;

        toast(`${name} was added as ${role}. They can sign in immediately.`, "success");
        byId("addUserForm").reset();
        try {
            await loadAll();
        } catch (error) {
            console.error("User was created but the list could not be refreshed:", error);
        }
    } catch (error) {
        if (createdUser && !profileCreated) {
            try {
                await deleteUser(createdUser);
            } catch (cleanupError) {
                console.error("Could not clean up incomplete Auth account:", cleanupError);
            }
        }
        if (error.code === "auth/email-already-in-use") {
            toast("This email already exists in Firebase Auth. Delete it in Firebase Console > Authentication if you want to recreate this account.", "danger");
        } else {
            toast(`Error adding user: ${error.message}`, "danger");
        }
    } finally {
        // Clean up secondary app
        if (secondaryApp) {
            try {
                await secondaryApp.delete();
            } catch (error) {
                console.warn("Secondary app cleanup failed:", error);
            }
        }
        setBusy(button, false);
    }
});

/* ---- maintenance: backfill teacherId on older submissions ---- */

byId("backfillBtn").addEventListener("click", async () => {
    const button = byId("backfillBtn");
    const result = byId("backfillResult");
    setBusy(button, true, "Working...");
    result.textContent = "";
    try {
        const [assignments, submissions] = await Promise.all([
            getDocs(collection(db, "assignments")),
            getDocs(collection(db, "submissions"))
        ]);
        const teacherByAssignment = new Map(assignments.docs.map((item) => [item.id, item.data().teacherId]));
        const missing = submissions.docs.filter((item) => !item.data().teacherId && teacherByAssignment.get(item.data().assignmentId));

        await Promise.all(missing.map((item) =>
            updateDoc(item.ref, { teacherId: teacherByAssignment.get(item.data().assignmentId) })));

        result.textContent = missing.length
            ? `Updated ${missing.length} submission${missing.length === 1 ? "" : "s"} (out of ${submissions.size}).`
            : `Nothing to update. All ${submissions.size} submissions already have a teacher.`;
        toast("Maintenance finished.", "success");
    } catch (error) {
        result.textContent = `Failed: ${error.message}`;
        toast(`Maintenance failed: ${error.message}`, "danger");
    } finally {
        setBusy(button, false);
    }
});
