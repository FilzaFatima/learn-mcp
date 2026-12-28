function escapeHtml(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

function layout(title: string, body: string): Response {
	const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} — Stockroom Notes MCP</title>
  <style>
    :root { color-scheme: light dark; font-family: system-ui, -apple-system, sans-serif; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0f172a; color: #f8fafc; padding: 1rem; }
    .card { width: 100%; max-width: 420px; background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 1.5rem; box-shadow: 0 12px 30px rgba(0,0,0,0.35); }
    h1 { margin: 0 0 0.5rem; font-size: 1.25rem; }
    p { margin: 0 0 1rem; color: #cbd5e1; font-size: 0.92rem; line-height: 1.45; }
    .tabs { display: flex; gap: 0.5rem; margin-bottom: 1rem; }
    .tab { flex: 1; padding: 0.5rem; border-radius: 8px; border: 1px solid #475569; background: transparent; color: #e2e8f0; cursor: pointer; font-weight: 600; }
    .tab.active { background: #2563eb; border-color: #2563eb; color: #fff; }
    label { display: block; font-size: 0.85rem; margin-bottom: 0.25rem; color: #e2e8f0; }
    input { width: 100%; box-sizing: border-box; padding: 0.6rem 0.75rem; border-radius: 8px; border: 1px solid #475569; background: #0f172a; color: #f8fafc; margin-bottom: 0.85rem; font-size: 0.95rem; }
    button.primary { width: 100%; padding: 0.65rem; border-radius: 8px; border: none; background: #2563eb; color: #fff; font-weight: 600; font-size: 0.95rem; cursor: pointer; }
    button.secondary { width: 100%; padding: 0.65rem; border-radius: 8px; border: 1px solid #475569; background: transparent; color: #e2e8f0; font-weight: 600; font-size: 0.95rem; cursor: pointer; margin-top: 0.5rem; }
    .msg { margin-top: 0.85rem; font-size: 0.85rem; color: #fca5a5; min-height: 1.2em; }
    .scopes { background: #0f172a; border: 1px solid #334155; border-radius: 8px; padding: 0.75rem 1rem; margin: 0.75rem 0 1rem; font-size: 0.88rem; }
    .scopes code { color: #93c5fd; }
  </style>
</head>
<body>
  <main class="card">${body}</main>
</body>
</html>`;

	return new Response(html, {
		headers: {
			"content-type": "text/html; charset=utf-8",
			"cache-control": "no-store",
		},
	});
}

export function renderSignInPage(): Response {
	return layout(
		"Sign In",
		`<h1>Stockroom Notes MCP</h1>
    <p>Sign in or create an account to connect your MCP client.</p>
    <div class="tabs">
      <button type="button" id="tab-signin" class="tab active">Sign In</button>
      <button type="button" id="tab-signup" class="tab">Create Account</button>
    </div>
    <form id="auth-form">
      <div id="name-wrap" style="display:none;">
        <label for="name">Name</label>
        <input id="name" name="name" type="text" autocomplete="name" placeholder="Alex Rivera" />
      </div>
      <label for="email">Email</label>
      <input id="email" name="email" type="email" required autocomplete="email" placeholder="alex@company.com" />
      <label for="password">Password</label>
      <input id="password" name="password" type="password" required minlength="8" autocomplete="current-password" placeholder="At least 8 characters" />
      <button type="submit" id="submit-btn" class="primary">Sign In</button>
    </form>
    <div id="msg" class="msg"></div>
    <script>
      let mode = "signin";
      const tabSignIn = document.getElementById("tab-signin");
      const tabSignUp = document.getElementById("tab-signup");
      const nameWrap = document.getElementById("name-wrap");
      const submitBtn = document.getElementById("submit-btn");
      const msg = document.getElementById("msg");

      function setMode(next) {
        mode = next;
        msg.textContent = "";
        tabSignIn.classList.toggle("active", mode === "signin");
        tabSignUp.classList.toggle("active", mode === "signup");
        nameWrap.style.display = mode === "signup" ? "block" : "none";
        submitBtn.textContent = mode === "signup" ? "Create Account & Continue" : "Sign In";
      }
      tabSignIn.addEventListener("click", () => setMode("signin"));
      tabSignUp.addEventListener("click", () => setMode("signup"));

      document.getElementById("auth-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        msg.textContent = "";
        const email = document.getElementById("email").value.trim();
        const password = document.getElementById("password").value;
        const name = document.getElementById("name").value.trim() || email.split("@")[0];
        const oauthQuery = window.location.search.startsWith("?")
          ? window.location.search.slice(1)
          : window.location.search;
        const endpoint = mode === "signup" ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email";
        const payload = mode === "signup"
          ? { email, password, name, ...(oauthQuery ? { oauth_query: oauthQuery } : {}) }
          : { email, password, ...(oauthQuery ? { oauth_query: oauthQuery } : {}) };

        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json" },
          credentials: "include",
          body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          msg.textContent = data.message || data.error || "Authentication failed.";
          return;
        }
        if (data && data.url) {
          window.location.href = data.url;
        } else if (window.location.search) {
          window.location.href = "/api/auth/oauth2/authorize" + window.location.search;
        } else {
          msg.style.color = "#86efac";
          msg.textContent = "Signed in! You may close this window.";
        }
      });
    </script>`,
	);
}

export function renderConsentPage(url: URL): Response {
	const clientId = url.searchParams.get("client_id") ?? "MCP Client";
	const rawScopes =
		url.searchParams.get("scope") ?? "openid profile email offline_access mcp:tools";
	const scopes = rawScopes
		.split(/\s+/)
		.filter(Boolean)
		.map((s) => `<li><code>${escapeHtml(s)}</code></li>`)
		.join("");

	return layout(
		"Authorize MCP Client",
		`<h1>Authorize Access</h1>
    <p><strong>${escapeHtml(clientId)}</strong> is requesting access to your Stockroom Notes workspace.</p>
    <div class="scopes">
      <strong>Requested permissions:</strong>
      <ul>${scopes}</ul>
    </div>
    <button type="button" id="approve-btn" class="primary">Approve Access</button>
    <button type="button" id="deny-btn" class="secondary">Deny</button>
    <div id="msg" class="msg"></div>
    <script>
      const msg = document.getElementById("msg");
      async function respond(accept) {
        msg.textContent = "";
        const oauthQuery = window.location.search.startsWith("?")
          ? window.location.search.slice(1)
          : window.location.search;
        const res = await fetch("/api/auth/oauth2/consent", {
          method: "POST",
          headers: { "content-type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ accept, oauth_query: oauthQuery }),
        });
        const data = await res.json().catch(() => ({}));
        if (data && data.url) {
          window.location.href = data.url;
          return;
        }
        if (!res.ok) {
          msg.textContent = data.message || data.error || "Consent request failed.";
        }
      }
      document.getElementById("approve-btn").addEventListener("click", () => respond(true));
      document.getElementById("deny-btn").addEventListener("click", () => respond(false));
    </script>`,
	);
}
