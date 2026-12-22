---
name: cua-driver
description: Operate or visually verify a native macOS app or Helium's own UI (menus, profiles, extension popups) via Cua Driver. Use browse for Helium page content.
compatibility: Pi with the computer MCP server on macOS.
---

# Cua Driver

1. **Discover.** Use `describeNamespace("mcp__computer")` in codemode. Use the advertised schemas and keep the workflow on this MCP connection. For unfamiliar operations, consult the server's `get_guide` tool if available or the [Cua Driver docs](https://cua.ai/docs/cua-driver).
2. **Target.** Find the intended app and exact window, then inspect its current state. Prefer the accessibility tree and fresh element tokens. Use coordinates only from a fresh screenshot of that same window.
3. **Act and verify.** Prefer background input. Ask before taking foreground or desktop control. Check a fresh observation for the requested result before finishing, and inspect before retrying an action that might already have landed.

For Helium, use the `browse` skill for reading and operating pages; use Cua for the profile switcher, browser settings, and extension popups. For profile-specific work, confirm the intended profile in the target window before proceeding. Ask if the identity is ambiguous.

If macOS denies access, ask the user to run `cua-driver permissions grant` and approve the required permissions. Keep recordings off unless requested.
