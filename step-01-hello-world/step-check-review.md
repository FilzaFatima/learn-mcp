# Check of step-01-hello-world before commit

Checked on 2026-12-21 with the work-checker skill. **The code half (`step-check.md`) was not run**: its self-test failed first (35 of 38), so by the skill's own rule its report could not be trusted and was not saved. The failing self-test rows were "`--run` reports a passing typecheck", "a saved report carries a valid seal" and "a review below the seal doesn't count as an edit"; report them in the bootcamp repo's issues. The leads below are the AI half's reading only: check each quote yourself before you act on it.

**Where it ran:** a project-thread-style session that can run commands, but with the code half stopped after its self-test.

## 1. What the code found

Not established: no code report exists. As background only, commands run earlier in this same session produced: `npm run typecheck` exit 0 (twice), `npm test` exit 0 with 6/6 tests passing in the Workers runtime, and live unauthenticated HTTP 200 responses from the deployed `/mcp` for `tools/list`, a `greet` call, a `get_time` call and an invalid-timezone `isError` result. None of that is a checker verdict; it is session output.

## 2. Claude's review: leads to check yourself

One line per Submission checklist item, in the README's order:

- [ ] **Fork synced with the bootcamp repo.** Can't tell from the files: compare your fork on github.com before committing.
- [ ] **All code for this step in the folder and pushed to your fork.** Evidence found: the Worker, factory, tools and tests all import only within the folder (for example `import { createServer } from "./mcp-server.ts";`, `step-01-hello-world/src/index.ts`, line 5). Pushing is yours.
- [ ] **No secrets committed (`.dev.vars.example` only).** Evidence found: the step has `.dev.vars.example` with placeholder comments and no `.dev.vars`; `.gitignore` in the step and at the repo root both exclude `.dev.vars` and `.cloudflare/`. The token from `cf auth login` lives outside the repo, in `AppData\Roaming\xdg.config\cloudflare`, not in any committed file. Treat as unverified until the code half runs.
- [ ] **Server deployed and `/mcp` URL works.** Evidence found: the deployed Worker answered unauthenticated JSON-RPC over HTTPS this session; the URL is recorded as "Live server: https://learn-mcp-step-01.fatimafilza199.workers.dev/mcp" (`step-01-hello-world/NOTES.md`, line 3).
- [ ] **Works in claude.ai or Claude Desktop.** Evidence missing: `claude.png` is not in the folder yet. Add the screenshot of the model calling `greet`.
- [ ] **Works in ChatGPT (custom MCP server).** Evidence missing: `chatgpt.png` is not in the folder yet.
- [ ] **Screenshots committed as `claude.png` and `chatgpt.png`.** Evidence missing: neither file exists yet; the note describing them sits at `step-01-hello-world/NOTES.md`, line 23, and says so itself.
- [ ] **NOTES.md starts with the live `/mcp` URL.** Evidence found: the URL line is the first content line under the title (`NOTES.md`, line 3).
- [ ] **Reflection: three lines in your own words, last before the tag.** Evidence missing: the three lines are placeholders, for example "- What I learned: (write this line yourself, in your own words)" (`NOTES.md`, lines 33–35). The step and the notes template ask for your words, so fill them in rather than keeping mine.
- [ ] **Tagged `step-01-done` and pushed.** Yours, in GitHub Desktop, after the items above.

Other leads:

- [ ] **The statelessness contract holds where it matters.** Evidence found: "One fresh server per request: createMcpHandler calls this factory for every request" (`src/mcp-server.ts`, line 6) beside the single module-level "const handler = createMcpHandler(createServer);" (`src/index.ts`, line 7); the 20-request isolation test is "keeps 20 concurrent requests isolated from each other" (`test/stateless.test.ts`, line 84). Check that you can explain why the shared handler is safe but a shared `McpServer` would not be.
- [ ] **Tool descriptions read as prompts.** Evidence found: "Return a short, friendly greeting for one person by name. … For the current time in a region, use get_time instead." (`src/tools/greet.ts`, line 24). Check `get_time`'s description reads as clearly to you.
- [ ] **Recoverable errors, not crashes.** Evidence found: "Unknown timezone '${zone}'. Give an IANA time zone name such as 'UTC'…" (`src/tools/get-time.ts`, line 58), covered by the test at `test/stateless.test.ts`, line 134.
- [ ] **Practice line still owed.** "Practice: (answer the fifteen questions in this step's README.md unaided first…)" (`NOTES.md`, line 29): answer them without AI or code open, then replace the line.
- [ ] **NOTES route and hours still owed.** Lines 4 and 5 of `NOTES.md` still hold all three routes and blank hours; keep one route and fill the numbers.

## 3. Not checked

The code half's files, secrets scan, git-hygiene and rules checks (self-test failed), the Claude and ChatGPT conversations themselves (only their screenshots can evidence them), the eventual tag and form submission.

## 4. Your decisions

- [ ] Write the three Reflection lines and the `Practice:` line yourself, pick one route, and fill the hours, all in `NOTES.md`.
- [ ] Save the two screenshots with the exact filenames before committing.
- [ ] File the self-test failures as a bootcamp issue (https://github.com/panaversity/learn-mcp/issues), quoting the three failing rows, then commit the step as planned: the checker's code half being broken is not a reason to hold your step back.
