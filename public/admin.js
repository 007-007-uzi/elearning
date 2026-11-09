import { auth, db, firebaseConfig } from "./firebase-config.js";
import {
    createUserWithEmailAndPassword, deleteUser, getAuth, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";
import { getApps, initializeApp } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-app.js";
import {
    collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";

// DOM Elements
const adminName = document.getElementById("adminName");
const welcomeText = document.getElementById("welcomeText");
const logoutBtn = document.getElementById("logoutBtn");
const userTableBody = document.getElementById("userTableBody");
const allCoursesTableBody = document.getElementById("allCoursesTableBody");
const addUserForm = document.getElementById("addUserForm");
const secondaryApp = getApps().find((app) => app.name === "Secondary")
    || initializeApp(firebaseConfig, "Secondary");
const secondaryAuth = getAuth(secondaryApp);

function escapeHtml(value = "") {
    return String(value).replace(/[&<>"']/g, (char) => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
}

// 1. Check Auth & Role
onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.href = "index.html"; 
        return;
    }

    try {
        const userDoc = await getDoc(doc(db, "users", user.uid));
        if (userDoc.exists() && userDoc.data().role === "admin" && userDoc.data().disabled !== true) {
            const name = userDoc.data().displayName || "Admin";
            adminName.textContent = name;
            welcomeText.textContent = `Welcome, ${name}!`;
            await Promise.all([loadUsers(), loadCourses()]);
        } else {
            alert("Access denied. You are not an active admin.");
            await signOut(auth);
            window.location.href = "index.html";
        }
    } catch (error) {
        console.error("Could not load admin dashboard:", error);
        alert(`Could not load admin dashboard: ${error.message}`);
    }
});

// Logout
logoutBtn.addEventListener("click", (e) => {
    e.preventDefault();
    signOut(auth).then(() => {
        window.location.href = "index.html";
    });
});

// 2. Load Users Table
async function loadUsers() {
    try {
        const querySnapshot = await getDocs(collection(db, "users"));
        userTableBody.innerHTML = ""; 

        if (querySnapshot.empty) {
            userTableBody.innerHTML = "<tr><td colspan='4' class='text-center'>No users found.</td></tr>";
            return;
        }

        querySnapshot.forEach((docSnap) => {
            const u = docSnap.data();
            const canManage = u.role !== "admin" && docSnap.id !== auth.currentUser.uid;
            const actionBtn = canManage
                ? `<button class="btn btn-sm ${u.disabled ? "btn-outline-success" : "btn-outline-danger"}"
                    data-toggle-user="${escapeHtml(docSnap.id)}" data-disabled="${u.disabled === true}">
                    ${u.disabled === true ? "Enable" : "Disable"}</button>`
                : '<span class="text-muted">—</span>';

            userTableBody.innerHTML += `
                <tr>
                    <td>${escapeHtml(u.displayName || "N/A")}</td>
                    <td>${escapeHtml(u.email || "N/A")}</td>
                    <td><span class="badge bg-secondary text-capitalize">${escapeHtml(u.role || "N/A")}</span>
                      ${u.disabled === true ? '<span class="badge bg-danger ms-1">Disabled</span>' : ""}</td>
                    <td>${actionBtn}</td>
                </tr>
            `;
        });
    } catch (error) {
        userTableBody.innerHTML = `<tr><td colspan='4' class='text-danger fw-bold'>Error: ${error.message}</td></tr>`;
    }
}

// 3. Load Courses Table
async function loadCourses() {
    try {
        const querySnapshot = await getDocs(collection(db, "subjects")); 
        allCoursesTableBody.innerHTML = ""; 

        if (querySnapshot.empty) {
            allCoursesTableBody.innerHTML = "<tr><td colspan='4' class='text-center'>No subjects found.</td></tr>";
            return;
        }

        querySnapshot.forEach((docSnap) => {
            const s = docSnap.data();
            allCoursesTableBody.innerHTML += `
                <tr>
                    <td>${escapeHtml(s.title || "N/A")}</td>
                    <td>${escapeHtml(s.teacherName || "Unassigned")}</td>
                    <td>0</td> 
                    <td>
                        <button class="btn btn-sm btn-outline-danger" data-delete-course="${escapeHtml(docSnap.id)}">Delete</button>
                    </td>
                </tr>
            `;
        });
    } catch (error) {
        allCoursesTableBody.innerHTML = `<tr><td colspan='4' class='text-danger fw-bold'>Error: ${error.message}</td></tr>`;
    }
}

// 4. Add User (Secondary App Method)
addUserForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("addUserBtn");
    btn.disabled = true;
    btn.textContent = "Adding...";

    const name = document.getElementById("newUserName").value.trim();
    const email = document.getElementById("newUserEmail").value.trim();
    const password = document.getElementById("newUserPassword").value;
    const role = document.getElementById("newUserRole").value;
    let createdUser = null;
    let profileCreated = false;

    try {
        const userCredential = await createUserWithEmailAndPassword(secondaryAuth, email, password);
        createdUser = userCredential.user;

        await setDoc(doc(db, "users", createdUser.uid), {
            displayName: name,
            email: email,
            role: role,
            disabled: false,
            createdAt: new Date()
        });
        profileCreated = true;

        alert("User added successfully!");
        addUserForm.reset();
        try {
            await loadUsers();
        } catch (error) {
            console.error("User was created but the user list could not be refreshed:", error);
        }

    } catch (error) {
        if (createdUser && !profileCreated) {
            try {
                await deleteUser(createdUser);
            } catch (cleanupError) {
                console.error("Could not clean up incomplete Auth account:", cleanupError);
            }
        }
        alert("Error adding user: " + error.message);
    } finally {
        if (secondaryAuth.currentUser) {
            try {
                await signOut(secondaryAuth);
            } catch (error) {
                console.error("Could not sign out the secondary account:", error);
            }
        }
        btn.disabled = false;
        btn.textContent = "Add User";
    }
});

userTableBody.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-toggle-user]");
    if (!button) return;
    const userId = button.dataset.toggleUser;
    const disabled = button.dataset.disabled === "true";
    if (!confirm(`${disabled ? "Enable" : "Disable"} this user?`)) return;

    button.disabled = true;
    try {
        await updateDoc(doc(db, "users", userId), { disabled: !disabled });
        await loadUsers();
    } catch (error) {
        alert(`Could not update user status: ${error.message}`);
    } finally {
        button.disabled = false;
    }
});

allCoursesTableBody.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-delete-course]");
    if (!button || !confirm("Delete this course?")) return;
    button.disabled = true;
    try {
        await deleteDoc(doc(db, "subjects", button.dataset.deleteCourse));
        await loadCourses();
    } catch (error) {
        alert(`Could not delete course: ${error.message}`);
    } finally {
        button.disabled = false;
    }
});