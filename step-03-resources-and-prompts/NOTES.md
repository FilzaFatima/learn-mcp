# Step 03: Resources and Prompts (`learn-mcp-step-03`)

## Overview
Extended the stateless Cloudflare Workers MCP notes server (`learn-mcp-step-03`) with dynamic resource templates, list-changed notifications, and a reusable prompt template backed by Cloudflare KV.

## What Was Implemented

### 1. Dynamic Resource Template (`note://{id}`)
- **File:** `src/resources/note-resource.ts`
- Registered a `ResourceTemplate("note://{id}", ...)` on the MCP server:
  - **`list` callback:** Queries stored notes from KV and exposes each note as an application-controlled resource (`note://{id}`, `mimeType: "application/json"`) with account/category metadata and a content preview.
  - **`complete.id` callback:** Provides prefix-based autocomplete suggestions for valid note IDs.
  - **`read` handler:** Validates the `id` template variable, fetches the note record from KV, throws a clear error when a note ID does not exist, and returns formatted JSON contents (`uri`, `mimeType: "application/json"`, `text`).

### 2. Resource List-Changed Notifications
- **Files:** `src/mcp-server.ts`, `src/tools/create-note.ts`, `src/tools/delete-note.ts`
- Enabled `capabilities: { tools: {}, resources: { listChanged: true }, prompts: {} }` on `McpServer`.
- Emitted `await server.sendResourceListChanged()` after `create_note` and `delete_note` mutations (wrapped in `try/catch` so stateless HTTP `POST` requests without an open SSE stream succeed cleanly).

### 3. Reusable Prompt Template (`summarize_notes`)
- **File:** `src/prompts/summarize-notes.ts`
- Registered the user-controlled `summarize_notes` prompt with optional `completable` arguments:
  - `category`: Autocompletes valid categories (`call`, `follow-up`, `pricing`, `general`).
  - `account`: Autocompletes existing customer account names from KV.
- Compiles matching notes into a structured `user` message instructing the client model to extract key themes per account, urgent follow-ups/pricing requests, and recommended next actions.

## Verification & Deployment
- **Typecheck & Tests:** `npm run typecheck` and `npm test` (Vitest in Workers runtime) passed for tools, concurrency isolation, `resources/templates/list`, `resources/list`, `resources/read` (valid and missing IDs), `prompts/list`, and `prompts/get`.
- **Deployment:** Deployed to `https://workers.dev` using a dedicated KV namespace (`learn-mcp-step-03-notes`).
- **Client Verification:** Tested end-to-end in Claude (`claude.png`) and ChatGPT (`chatgpt.png`).
