import { auth, db } from "./firebase-config.js?v=8";
import {
    sendPasswordResetEmail, signInWithEmailAndPassword, signOut
} from "https://www.gstatic.com/firebasejs/10.7.0/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.7.0/firebase-firestore.js";

const form = document.getElementById("loginForm");
const message = document.getElementById("message");
const loginBtn = document.getElementById("loginBtn");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const forgotBtn = document.getElementById("forgotPasswordBtn");
const passwordToggle = document.getElementById("passwordToggle");
const roleSelect = document.getElementById("roleSelect");

const ROLE_PAGES = { student: "student.html", teacher: "teacher.html", admin: "admin.html" };

function showMessage(type, text) {
    if (!message) return;
    message.className = `alert alert-${type}`;
    message.textContent = text;
}

function setLoading(loading) {
    if (!loginBtn) return;
    loginBtn.disabled = loading;
    loginBtn.textContent = loading ? "Signing in..." : "Sign in";
}

// Reads the stored profile and sends the person to the right dashboard.
async function routeUser(user) {
    try {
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

        // Validate selected role against actual role in Firestore (if user selected one)
        const selectedRole = roleSelect?.value;
        if (selectedRole && profile.role !== selectedRole) {
            await signOut(auth);
            showMessage("danger", `This account is registered as ${profile.role}, not ${selectedRole}. Please select the correct role.`);
            return false;
        }

        const page = ROLE_PAGES[profile.role];
        if (!page) {
            await signOut(auth);
            showMessage("danger", "Your account has an unknown role. Contact an administrator.");
            return false;
        }
        
        showMessage("success", "Signed in. Redirecting...");
        window.location.href = page;
        return true;
    } catch (error) {
        console.error("Error in routeUser:", error);
        showMessage("danger", "Error loading profile. Please try again.");
        return false;
    }
}

form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    const selectedRole = roleSelect?.value;

    if (!email || password.length < 6) {
        showMessage("danger", "Enter your email and a password of at least 6 characters.");
        return;
    }

    if (!selectedRole) {
        showMessage("warning", "Please select your role before signing in.");
        if (roleSelect) roleSelect.focus();
        return;
    }

    setLoading(true);
    if (message) message.className = "alert d-none";

    try {
        const { user } = await signInWithEmailAndPassword(auth, email, password);
        const routed = await routeUser(user);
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
    }
});

if (forgotBtn) {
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
            showMessage("success", "If an account exists for that email, a reset link is on its way.");
            forgotBtn.disabled = false;
        }
    });
}

if (passwordToggle) {
    passwordToggle.addEventListener("click", () => {
        const show = passwordInput.type === "password";
        passwordInput.type = show ? "text" : "password";
        passwordToggle.setAttribute("aria-pressed", String(show));
        passwordToggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
        passwordToggle.firstElementChild.className = show ? "bi bi-eye-slash" : "bi bi-eye";
    });
}