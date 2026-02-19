const USERS_KEY = "afzal_auth_users";
const SESSION_KEY = "afzal_auth_session";
const THEME_KEY = "afzal_auth_theme";
const FORM_STORAGE = "afzal_form_autosave";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const isEmailValid = (email) => emailPattern.test(email.trim());

const getPasswordScore = (value) => {
	const checks = [
		value.length >= 8,
		/[A-Z]/.test(value),
		/[a-z]/.test(value),
		/\d/.test(value)
	];
	return checks.filter(Boolean).length;
};

const isStrongPassword = (value) => getPasswordScore(value) >= 3;

class AuthManager {
	constructor() {
		this.users = this.loadUsers();
	}

	loadUsers() {
		const stored = localStorage.getItem(USERS_KEY);
		if (!stored) {
			return [];
		}
		try {
			const parsed = JSON.parse(stored);
			return Array.isArray(parsed) ? parsed : [];
		} catch (error) {
			return [];
		}
	}

	saveUsers() {
		localStorage.setItem(USERS_KEY, JSON.stringify(this.users));
	}

	register(user) {
		const exists = this.users.some((item) => item.email === user.email);
		if (exists) {
			return { ok: false, message: "Email already registered." };
		}
		this.users.unshift(user);
		this.saveUsers();
		return { ok: true, message: "Account created. You can login now." };
	}

	login({ email, password, remember }) {
		const match = this.users.find((item) => item.email === email && item.password === password);
		if (!match) {
			return { ok: false, message: "Invalid credentials." };
		}
		const session = {
			email: match.email,
			name: match.name,
			loginAt: new Date().toISOString()
		};
		if (remember) {
			localStorage.setItem(SESSION_KEY, JSON.stringify(session));
		} else {
			sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
		}
		return { ok: true, message: "Login successful." };
	}

	getSession() {
		const stored = localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY);
		if (!stored) {
			return null;
		}
		try {
			return JSON.parse(stored);
		} catch (error) {
			return null;
		}
	}

	logout() {
		localStorage.removeItem(SESSION_KEY);
		sessionStorage.removeItem(SESSION_KEY);
	}
}

// autosave + undo history for forms
class FormState {
	constructor(form) {
		this.form = form;
		this.stack = [];
		this.index = -1;
		this.saveDebounced = null;
		this.bind();
	}

	bind() {
		this.form.addEventListener('input', () => {
			this.push();
			this.autosave();
		});
	}

	snapshot() {
		return JSON.stringify(Object.fromEntries(new FormData(this.form)));
	}

	push() {
		const snap = this.snapshot();
		if (this.stack[this.index] === snap) return;
		this.stack = this.stack.slice(0, this.index + 1);
		this.stack.push(snap);
		this.index = this.stack.length - 1;
	}

	undo() {
		if (this.index <= 0) return;
		this.index -= 1;
		this.restoreFrom(this.stack[this.index]);
	}

	redo() {
		if (this.index >= this.stack.length - 1) return;
		this.index += 1;
		this.restoreFrom(this.stack[this.index]);
	}

	restoreFrom(snap) {
		try {
			const obj = JSON.parse(snap || '{}');
			Object.keys(obj).forEach((k) => {
				const el = this.form.querySelector(`[name="${k}"]`);
				if (el) el.value = obj[k];
			});
		} catch (e) {}
	}

	autosave() {
		clearTimeout(this.saveDebounced);
		this.saveDebounced = setTimeout(() => {
			try { localStorage.setItem(FORM_STORAGE, this.snapshot()); } catch (e) {}
		}, 500);
	}

	restoreAuto() {
		try {
			const saved = localStorage.getItem(FORM_STORAGE);
			if (saved) this.restoreFrom(saved);
		} catch (e) {}
	}
}

class ThemeManager {
	constructor(toggle) {
		this.toggle = toggle;
	}

	init() {
		const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
		const stored = localStorage.getItem(THEME_KEY) || (prefersDark ? "dark" : "light");
		this.setTheme(stored);
		this.toggle?.addEventListener("click", () => {
			const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
			this.setTheme(next);
			localStorage.setItem(THEME_KEY, next);
		});
	}

	setTheme(mode) {
		document.documentElement.dataset.theme = mode;
		const label = this.toggle?.querySelector("span");
		if (label) {
			label.textContent = mode === "dark" ? "Dark" : "Light";
		}
	}
}

class UIController {
	constructor(auth) {
		this.auth = auth;
		this.forms = Array.from(document.querySelectorAll("[data-form]"));
		this.title = document.querySelector("[data-form-title]");
		this.subtitle = document.querySelector("[data-form-subtitle]");
	}

	init() {
		this.bindSwitches();
		this.bindPasswordToggles();
		this.bindValidation();
		this.bindSubmits();
		this.setupFormState();
		this.setupShortcuts();
		this.setupOfflineListener();
		this.setupVoiceCommands();
	}

	bindSwitches() {
		document.querySelectorAll("[data-switch-to]").forEach((button) => {
			button.addEventListener("click", () => this.switchForm(button.dataset.switchTo));
		});
	}

	switchForm(target) {
		this.forms.forEach((form) => {
			form.classList.toggle("active", form.dataset.form === target);
		});
		document.querySelectorAll(".tab").forEach((tab) => {
			tab.classList.toggle("active", tab.dataset.switchTo === target);
		});
		const titles = {
			login: ["Login", "Access your dashboard in seconds."],
			signup: ["Sign Up", "Create an account to get started."],
			forgot: ["Forgot Password", "We will send a secure reset link."],
			reset: ["Reset Password", "Set a new password to continue."]
		};
		const [title, subtitle] = titles[target] || titles.login;
		if (this.title) this.title.textContent = title;
		if (this.subtitle) this.subtitle.textContent = subtitle;
	}

	bindPasswordToggles() {
		document.querySelectorAll("[data-toggle-password]").forEach((button) => {
			button.addEventListener("click", () => {
				const input = button.closest(".input-group")?.querySelector("input");
				if (!input) return;
				const isHidden = input.type === "password";
				input.type = isHidden ? "text" : "password";
				button.textContent = isHidden ? "Hide" : "Show";
			});
		});
	}

	bindValidation() {
		this.forms.forEach((form) => {
			form.querySelectorAll("input").forEach((input) => {
				input.addEventListener("input", () => this.validateField(input));
			});
		});
	}

	validateField(input) {
		const value = input.value.trim();
		const field = input.closest(".field");
		const error = field?.querySelector("[data-error]");
		let message = "";

		if (input.type === "email" && value && !isEmailValid(value)) {
			message = "Enter a valid email.";
		}
		if (input.name === "password" && value) {
			if (!isStrongPassword(value)) {
				message = "Use 8+ chars with upper, lower, and number.";
			}
			this.updateStrength(input, value);
		}
		if (input.name === "confirm") {
			const sibling = input.closest("form")?.querySelector("input[name=password]");
			if (sibling && value && value !== sibling.value.trim()) {
				message = "Passwords do not match.";
			}
		}

		if (error) {
			error.textContent = message;
		}
		if (field) {
			field.classList.toggle("invalid", Boolean(message));
		}
		return !message;
	}

	updateStrength(input, value) {
		const meter = input.closest(".field")?.querySelector("[data-strength]");
		if (!meter) return;
		const score = getPasswordScore(value);
		meter.dataset.score = String(score);
	}

	bindSubmits() {
		this.forms.forEach((form) => {
			form.addEventListener("submit", (event) => {
				event.preventDefault();
				this.handleSubmit(form);
			});
		});
	}

	setupFormState() {
		this.forms.forEach((form) => {
			const state = new FormState(form);
			state.restoreAuto();
			// expose for console debug
			form._formState = state;
		});
	}

	setupShortcuts() {
		document.addEventListener('keydown', (e) => {
			if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
				e.preventDefault();
				this.forms.forEach(f => f._formState?.undo());
			}
			if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.shiftKey && e.key === 'Z'))) {
				e.preventDefault();
				this.forms.forEach(f => f._formState?.redo());
			}
			if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
				e.preventDefault(); document.querySelector('input[name=email]')?.focus();
			}
		});
	}

	setupOfflineListener() {
		const banner = document.createElement('div');
		banner.className = 'offline-banner hidden';
		banner.textContent = 'You are offline — changes will sync when online.';
		document.body.appendChild(banner);
		function update(){ if (navigator.onLine) banner.classList.add('hidden'); else banner.classList.remove('hidden'); }
		window.addEventListener('online', update); window.addEventListener('offline', update); update();
	}

	setupVoiceCommands(){
		if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) return;
		// lightweight hook for voice interactions
		const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
		const r = new Rec(); r.continuous = false; r.lang = 'en-US';
		r.onresult = (ev) => {
			const text = ev.results[0][0].transcript.toLowerCase();
			if (text.includes('email')) document.querySelector('input[name=email]')?.focus();
			if (text.includes('password')) document.querySelector('input[name=password]')?.focus();
		};
		// expose start via console or future UI
		document.body._voiceRec = r;
	}

	handleSubmit(form) {
		const type = form.dataset.form;
		const message = form.querySelector("[data-form-message]");
		const inputs = Array.from(form.querySelectorAll("input"));
		const isValid = inputs.map((input) => this.validateField(input)).every(Boolean);

		if (!isValid) {
			if (message) message.textContent = "Please correct the highlighted fields.";
			return;
		}

		const data = Object.fromEntries(new FormData(form));

		if (type === "signup") {
			if (!data.terms) {
				if (message) message.textContent = "Please accept the terms.";
				return;
			}
			const result = this.auth.register({
				name: data.name,
				email: data.email,
				password: data.password
			});
			if (message) message.textContent = result.message;
			if (result.ok) {
				form.reset();
				this.switchForm("login");
			}
			return;
		}

		if (type === "login") {
			const result = this.auth.login({
				email: data.email,
				password: data.password,
				remember: Boolean(data.remember)
			});
			if (message) message.textContent = result.message;
			if (result.ok) {
				// show embedded dashboard instead of redirecting
				const session = this.auth.getSession();
				if (session) showDashboard(session);
			}
			return;
		}

		if (type === "forgot") {
			if (message) message.textContent = "Reset link sent. Check your email.";
			this.switchForm("reset");
			return;
		}

		if (type === "reset") {
			if (message) message.textContent = "Password updated. Login again.";
			this.switchForm("login");
		}
	}
}

const page = document.body.dataset.page;
const authManager = new AuthManager();

new ThemeManager(document.querySelector("[data-theme-toggle]")).init();

// show/hide embedded dashboard
function showDashboard(session) {
	const dash = document.querySelector('[data-dashboard]');
	const auth = document.querySelector('.auth-wrapper');
	if (!dash || !auth) return;
	auth.classList.add('hidden');
	dash.classList.remove('hidden');
	const name = dash.querySelector('[data-user-name]');
	if (name && session) name.textContent = session.name || session.email;
	// attach logout
	dash.querySelector('[data-logout]')?.addEventListener('click', () => {
		authManager.logout();
		hideDashboard();
	});
}

function hideDashboard() {
	const dash = document.querySelector('[data-dashboard]');
	const auth = document.querySelector('.auth-wrapper');
	if (!dash || !auth) return;
	dash.classList.add('hidden');
	auth.classList.remove('hidden');
}

// initialize UI controller and show dashboard if session exists
new UIController(authManager).init();
const existingSession = authManager.getSession();
if (existingSession) showDashboard(existingSession);
