# Installing Muggle Works

Muggle Works (`@muggleai/works`) is an MCP server that drives a real browser through a web app's user flows and reports each run with screenshots. It needs Node.js 22 or newer.

## MCP configuration

Add this server to the MCP settings file (for Cline, `cline_mcp_settings.json`):

```json
{
  "mcpServers": {
    "muggle": {
      "command": "npx",
      "args": ["-y", "@muggleai/works", "serve"]
    }
  }
}
```

The config takes no API key. The first launch installs the package and downloads the local browser runner, which can take a few minutes.

## Sign-in

Call `muggle-remote-auth-status`. When it reports the user is not authenticated:

- **Existing account:** call `muggle-remote-auth-login`, give the user the verification URL it returns, then call `muggle-remote-auth-poll` until it reports success.
- **No account:** call `muggle-remote-auth-register` with the user's email and a password of their choice.

`muggle-remote-pricing-get` works without signing in.

## Verify

- `muggle-remote-auth-status` reports the user as authenticated.
- `muggle-local-check-status` reports the local browser runner.

How to use the tools: [AGENTS.md](AGENTS.md).
