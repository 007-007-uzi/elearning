import { auth, db } from "./firebase-config.js";
import {
    onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signOut
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";

const form = document.getElementById("loginForm");
const message = document.getElementById("message");
const loginBtn = document.getElementById("loginBtn");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const forgotBtn = document.getElementById("forgotPasswordBtn");
const passwordToggle = document.getElementById("passwordToggle");
const roleSelect = document.getElementById("role");
const ROLE_LABELS = { student: "Student", teacher: "Teacher", admin: "Admin" };

try { roleSelect.value = localStorage.getItem("login-role") || "student"; } catch { /* storage blocked */ }

const ROLE_PAGES = { student: "student.html", teacher: "teacher.html", admin: "admin.html" };

let signingIn = false;

function showMessage(type, text) {
    message.className = `alert alert-${type}`;
    message.textContent = text;
}

function setLoading(loading) {
    loginBtn.disabled = loading;
    loginBtn.textContent = loading ? "Signing in..." : "Sign in";
}

// Reads the stored profile and sends the person to the right dashboard.
// Returns false (after signing out) when the account cannot be used.
async function routeUser(user, chosenRole = "") {
    const snapshot = await getDoc(doc(db, "users", user.uid));
    if (!snapshot.exists()) {
        await signOut(auth);
        showMessage("danger", "Your account has no profile yet. Contact an administrator.");
        return false;
    }
    const profile = snapshot.data();
    if (profile.disabled === true) {
        await signOut(auth);
        showMessage("danger", "This account is disabled. Contact an administrator.");
        return false;
    }
    const page = ROLE_PAGES[profile.role];
    if (!page) {
        await signOut(auth);
        showMessage("danger", "Your account has an unknown role. Contact an administrator.");
        return false;
    }
    // The dropdown is only a convenience check: the role that counts is the one
    // stored in Firestore, which a visitor cannot change.
    if (chosenRole && chosenRole !== profile.role) {
        await signOut(auth);
        showMessage("warning", `This is a ${ROLE_LABELS[profile.role]} account. Choose "${ROLE_LABELS[profile.role]}" in "Login as" and sign in again.`);
        roleSelect.value = profile.role;
        return false;
    }
    try { localStorage.setItem("login-role", profile.role); } catch { /* storage blocked */ }
    showMessage("success", "Signed in. Redirecting...");
    window.location.href = page;
    return true;
}

// Already signed in? Skip the form.
onAuthStateChanged(auth, async (user) => {
    if (!user || signingIn) return;
    try {
        await routeUser(user);
    } catch (error) {
        console.error("Could not restore session:", error);
    }
});

form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = emailInput.value.trim();
    const password = passwordInput.value;

    if (!email || password.length < 6) {
        showMessage("danger", "Enter your email and a password of at least 6 characters.");
        return;
    }

    signingIn = true;
    setLoading(true);
    message.className = "alert d-none";

    try {
        const { user } = await signInWithEmailAndPassword(auth, email, password);
        const routed = await routeUser(user, roleSelect.value);
        if (!routed) setLoading(false);
    } catch (error) {
        if (auth.currentUser) await signOut(auth);
        const invalid = ["auth/user-not-found", "auth/wrong-password", "auth/invalid-credential", "auth/invalid-email"];
        if (invalid.includes(error.code)) {
            showMessage("danger", "Invalid email or password.");
        } else if (error.code === "auth/too-many-requests") {
            showMessage("warning", "Too many attempts. Wait a few minutes or reset your password.");
        } else if (error.code === "auth/network-request-failed") {
            showMessage("warning", "Network problem. Check your connection and try again.");
        } else {
            showMessage("danger", "Could not sign in. Please try again.");
            console.error("Sign-in error:", error);
        }
        setLoading(false);
    } finally {
        signingIn = false;
    }
});

forgotBtn.addEventListener("click", async () => {
    const email = emailInput.value.trim();
    if (!email) {
        showMessage("warning", "Type your email above first, then press \"Forgot password?\".");
        emailInput.focus();
        return;
    }
    forgotBtn.disabled = true;
    try {
        await sendPasswordResetEmail(auth, email);
    } catch (error) {
        console.warn("Password reset error:", error.code);
    } finally {
        // Same answer whether or not the account exists, so emails cannot be probed.
        showMessage("success", "If an account exists for that email, a reset link is on its way.");
        forgotBtn.disabled = false;
    }
});

passwordToggle.addEventListener("click", () => {
    const show = passwordInput.type === "password";
    passwordInput.type = show ? "text" : "password";
    passwordToggle.setAttribute("aria-pressed", String(show));
    passwordToggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
    passwordToggle.firstElementChild.className = show ? "bi bi-eye-slash" : "bi bi-eye";
});
