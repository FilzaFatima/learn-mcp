# Step 00: Readiness Check Notes

## Environment & Tool Versions
- **Node.js:** v24.22.1
- **npm:** 11.19.1
- **Git:** git version 2.53.0.windows.1
- **Cloudflare CLI (cf):** 1.2.0
- **OS / IDE:** Windows / Kiro + GitHub Desktop

## Readiness Checks Summary

| Check | Passed? | What I read |
| --- | --- | --- |
| 1. Git and GitHub | Yes | Verified fork origin, diff review, tagging, and .gitignore hygiene |
| 2. The terminal | Yes | Upgraded Node.js to 24.22.1+ for MCP Inspector and verified PowerShell env scoping |
| 3. Reading TypeScript | Yes | Verified Zod safeParse validation, async/await fetch flow, and HTTP error handling |
| 4. HTTP, JSON and APIs | Yes | Verified REST status codes (200/404), JSON headers, and Bearer auth |
| 5. SQL basics | Yes | Verified primary/foreign keys, JOIN, WHERE filtering, and GROUP BY aggregation |
| 6. Keeping secrets safe | Yes | Verified .dev.vars gitignore rules, cf secrets, and key rotation on leak |
| 7. Working with AI Agent & Skills | Yes | Configured workspace rules (never commit/push) and located bootcamp skills |

## Reflection
- **What I learned:** How the bootcamp enforces human-in-the-loop Git hygiene, isolates secrets via .dev.vars, and uses the new Cloudflare CLI (cf) alongside MCP Inspector.
- **What was hard and how I got past it:** Upgrading Node.js from v24.21.0 to v24.22.1+ on Windows without winget; resolved it by downloading the official v24.22.1 MSI directly and running the interactive installer.
- **What I will learn next on my own:** How Streamable HTTP transport and Zod 4 schemas connect a remote Cloudflare Worker MCP server to Claude and ChatGPT in Step 01.
