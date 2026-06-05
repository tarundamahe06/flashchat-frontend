// ─────────────────────────────────────────────
// Auth Page — Login & Register Logic
// ─────────────────────────────────────────────

// Redirect to chat if already logged in
if (Auth.isLoggedIn()) {
    window.location.href = "chat.html";
}

// ─────────────────────────────────────────────
// Tab Switching
// ─────────────────────────────────────────────

function switchTab(tab) {
    const loginTab = document.getElementById("loginTab");
    const registerTab = document.getElementById("registerTab");
    const loginForm = document.getElementById("loginForm");
    const registerForm = document.getElementById("registerForm");

    // Clear errors
    document.getElementById("loginError").textContent = "";
    document.getElementById("registerError").textContent = "";

    if (tab === "login") {
        loginTab.classList.add("active");
        registerTab.classList.remove("active");
        loginForm.classList.add("active");
        registerForm.classList.remove("active");
    } else {
        registerTab.classList.add("active");
        loginTab.classList.remove("active");
        registerForm.classList.add("active");
        loginForm.classList.remove("active");
    }
}

// ─────────────────────────────────────────────
// Password Toggle
// ─────────────────────────────────────────────

function togglePassword(inputId) {
    const input = document.getElementById(inputId);
    input.type = input.type === "password" ? "text" : "password";
}

// ─────────────────────────────────────────────
// Set Loading State
// ─────────────────────────────────────────────

function setLoading(btnId, loading) {
    const btn = document.getElementById(btnId);
    const text = btn.querySelector(".btn-text");
    const loader = btn.querySelector(".btn-loader");

    if (loading) {
        text.classList.add("hidden");
        loader.classList.remove("hidden");
        btn.disabled = true;
    } else {
        text.classList.remove("hidden");
        loader.classList.add("hidden");
        btn.disabled = false;
    }
}

// ─────────────────────────────────────────────
// Show Error
// ─────────────────────────────────────────────

function showError(elementId, message) {
    const el = document.getElementById(elementId);
    if (el) el.textContent = message;
}

// ─────────────────────────────────────────────
// Handle Login
// ─────────────────────────────────────────────

async function handleLogin(event) {
    event.preventDefault();
    showError("loginError", "");

    const username = document.getElementById("loginUsername").value.trim();
    const password = document.getElementById("loginPassword").value;

    if (!username || !password) {
        showError("loginError", "Please fill in all fields.");
        return;
    }

    setLoading("loginBtn", true);

    try {
        const { ok, data } = await AuthAPI.login(username, password);

        if (ok) {
            // Fetch user profile and store it
            const profile = await UsersAPI.getMyProfile();
            if (profile) Auth.setUser(profile);
            window.location.href = "chat.html";
        } else {
            const msg = data.detail || data.non_field_errors?.[0] || "Invalid username or password.";
            showError("loginError", msg);
        }
    } catch (err) {
        showError("loginError", "Something went wrong. Please try again.");
    } finally {
        setLoading("loginBtn", false);
    }
}

// ─────────────────────────────────────────────
// Handle Register
// ─────────────────────────────────────────────

async function handleRegister(event) {
    event.preventDefault();
    showError("registerError", "");

    const full_name = document.getElementById("regFullName").value.trim();
    const username = document.getElementById("regUsername").value.trim();
    const email = document.getElementById("regEmail").value.trim();
    const bio = document.getElementById("regBio").value.trim();
    const password = document.getElementById("regPassword").value;
    const password2 = document.getElementById("regPassword2").value;

    // Client side validation
    if (!full_name || !username || !email || !password || !password2) {
        showError("registerError", "Please fill in all required fields.");
        return;
    }

    if (password !== password2) {
        showError("registerError", "Passwords do not match.");
        return;
    }

    if (password.length < 8) {
        showError("registerError", "Password must be at least 8 characters.");
        return;
    }

    setLoading("registerBtn", true);

    try {
        const { ok, data } = await AuthAPI.register({
            full_name,
            username,
            email,
            bio,
            password,
            password2,
        });

        if (ok) {
            // Auto login after register
            const loginResult = await AuthAPI.login(username, password);
            if (loginResult.ok) {
                const profile = await UsersAPI.getMyProfile();
                if (profile) Auth.setUser(profile);
                window.location.href = "chat.html";
            } else {
                // Registration succeeded but login failed — redirect to login tab
                switchTab("login");
                showError("loginError", "Account created! Please sign in.");
            }
        } else {
            // Show first error from server
            const firstError = Object.values(data)[0];
            const msg = Array.isArray(firstError) ? firstError[0] : firstError;
            showError("registerError", msg || "Registration failed. Please try again.");
        }
    } catch (err) {
        showError("registerError", "Something went wrong. Please try again.");
    } finally {
        setLoading("registerBtn", false);
    }
}