// Helpers shared by the student, teacher and admin dashboards.
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";
import {
    collection, deleteDoc, doc, getDoc, getDocs, query, where
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";

export function escapeHtml(value = "") {
    return String(value).replace(/[&<>"']/g, (char) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
}

export function safeUrl(value) {
    try {
        const url = new URL(value);
        return ["https:", "http:"].includes(url.protocol) ? url.href : "";
    } catch {
        return "";
    }
}

export function toast(message, type = "info") {
    if (window.UI) window.UI.toast(message, type);
    else console.log(`[${type}]`, message);
}

export function timestampMillis(timestamp) {
    return timestamp?.toMillis?.() || 0;
}

export function formatDate(timestamp, fallback = "Just now") {
    return timestamp?.toDate
        ? timestamp.toDate().toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })
        : fallback;
}

// "2026-12-05" (from <input type="date">) -> end of that day, local time
export function dueDateToDate(value) {
    if (!value) return null;
    const [year, month, day] = String(value).split("-").map(Number);
    if (!year || !month || !day) return null;
    return new Date(year, month - 1, day, 23, 59, 59);
}

export function formatDueDate(value) {
    const date = dueDateToDate(value);
    return date ? date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";
}

// Whole calendar days from today to the due date (0 = due today, negative = overdue).
export function daysUntil(value, now = new Date()) {
    const due = dueDateToDate(value);
    if (!due) return null;
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startDue = new Date(due.getFullYear(), due.getMonth(), due.getDate());
    return Math.round((startDue - startToday) / 86400000);
}

export function parseYouTubeId(value) {
    try {
        const url = new URL(value);
        const host = url.hostname.replace(/^www\./, "");
        let id = "";
        if (host === "youtu.be") id = url.pathname.slice(1);
        else if (host.endsWith("youtube.com") || host.endsWith("youtube-nocookie.com")) {
            if (url.pathname === "/watch") id = url.searchParams.get("v") || "";
            else id = url.pathname.split("/").filter(Boolean).pop() || "";
        }
        return /^[\w-]{11}$/.test(id) ? id : "";
    } catch {
        return "";
    }
}

export function setBusy(button, busy, busyText) {
    if (!button) return;
    if (busy) {
        button.dataset.label = button.dataset.label || button.textContent;
        button.disabled = true;
        button.textContent = busyText;
    } else {
        button.disabled = false;
        button.textContent = button.dataset.label || button.textContent;
    }
}

export function emptyState(icon, title, text = "") {
    return `<div class="empty-state"><i class="bi ${escapeHtml(icon)}" aria-hidden="true"></i>
      <strong>${escapeHtml(title)}</strong>${text ? `<span>${escapeHtml(text)}</span>` : ""}</div>`;
}

export function skeletonRows(count = 3) {
    return Array.from({ length: count }, () => '<div class="skeleton skeleton-row"></div>').join("");
}

// Keeps the open tab in the URL (#assignments) so a refresh or shared link opens the same tab.
export function initTabs() {
    const buttons = [...document.querySelectorAll('[data-bs-toggle="pill"][data-bs-target]')];
    if (!buttons.length || !window.bootstrap) return;

    const fromHash = buttons.find((button) => button.dataset.bsTarget === location.hash);
    if (fromHash) window.bootstrap.Tab.getOrCreateInstance(fromHash).show();

    buttons.forEach((button) => {
        button.addEventListener("shown.bs.tab", () => {
            history.replaceState(null, "", button.dataset.bsTarget);
        });
    });
}

// Waits for sign-in, checks the stored role and that the account is active,
// then calls onReady({ user, profile }). Otherwise sends the person to the login page.
export function requireRole(auth, db, role, onReady) {
    onAuthStateChanged(auth, async (user) => {
        if (!user) {
            window.location.href = "index.html";
            return;
        }
        try {
            const snapshot = await getDoc(doc(db, "users", user.uid));
            const profile = snapshot.exists() ? snapshot.data() : null;
            if (!profile || profile.role !== role || profile.disabled === true) {
                toast("Access denied.", "danger");
                await signOut(auth);
                window.location.href = "index.html";
                return;
            }
            await onReady({ user, profile });
        } catch (error) {
            console.error(`Could not load the ${role} dashboard:`, error);
            toast(`Could not load your dashboard: ${error.message}`, "danger");
        }
    });
}

export function wireLogout(auth, button) {
    button.addEventListener("click", async (event) => {
        event.preventDefault();
        await signOut(auth);
        window.location.href = "index.html";
    });
}

// Deletes a course and everything that belongs to it.
// Teachers pass their own uid as `teacherId` because Firestore only allows
// them to query enrollments that carry their uid.
export async function cascadeDeleteCourse(db, courseId, teacherId = null) {
    const collections = ["assignments", "quizzes", "resources", "lectures", "enrollments"];
    for (const name of collections) {
        const constraints = [where("courseId", "==", courseId)];
        if (name === "enrollments" && teacherId) constraints.push(where("teacherId", "==", teacherId));
        const snapshot = await getDocs(query(collection(db, name), ...constraints));
        await Promise.all(snapshot.docs.map((item) => deleteDoc(item.ref)));
    }
    await deleteDoc(doc(db, "subjects", courseId));
}
