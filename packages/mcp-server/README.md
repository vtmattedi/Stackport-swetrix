<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://swetrix.com/assets/logo_white.png?v=2">
  <img alt="" src="https://swetrix.com/assets/logo_blue.png?v=2" height="80">
</picture>

# `@swetrix/mcp-server` - Swetrix MCP server

Ask your AI assistant questions about your Swetrix analytics. The server connects a Model Context Protocol (MCP) client to Swetrix Cloud or Community Edition so you can explore traffic, custom events, funnels and errors in a chat.

## Quick start

**Hosted (recommended).** Add a custom connector, or run `claude mcp add --transport http mw-analytics https://<host>/mcp`, and sign in when asked. There is no API key to create or paste: you approve a consent page that lists what the assistant may read or change and which projects it may see. Disconnect it any time under **Account settings → Connected apps**. See [MW-MCP.md](../../MW-MCP.md) for the consent levels, tokens and gateway settings.

**Local stdio, with an API key.** This is the alternative for a client that runs the server on your machine. You'll need Node.js 26.15.1 or newer and a Swetrix API key.

1. In Swetrix, open **Account Settings → Account → API keys** and create a key for the projects you want to explore.
2. Grant **Analytics → Read only** for traffic reports and **Project settings → Read only** to find projects by name.
3. In VS Code, run **MCP: Open User Configuration** from the Command Palette and add the configuration below. Start the Swetrix server and enter your API key when prompted. VS Code uses `npx` to install and launch the package.

```json
{
  "inputs": [
    {
      "id": "swetrix-key",
      "type": "promptString",
      "description": "Swetrix API key",
      "password": true
    }
  ],
  "servers": {
    "swetrix": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@swetrix/mcp-server"],
      "env": { "SWETRIX_API_KEY": "${input:swetrix-key}" }
    }
  }
}
```

For another MCP client that supports local servers, use `npx -y @swetrix/mcp-server` as the launch command and pass your key through the `SWETRIX_API_KEY` environment variable.

## Usage

Start with “List my Swetrix projects.” Then pick a project and ask:

- “Which five pages had the most pageviews last week?”
- “How many visitors did we have each day this month?”
- “Which countries sent the most visitors to our pricing page?”
- “What changed since last week?” (`compare_breakdown`, `get_weekly_digest`)
- “What is the signup conversion rate by traffic source?” (`get_conversion_rate`)
- “Which sources have the highest bounce rate?” (`get_stats_breakdown` with `bounce_rate`)

The full tool list, with the scopes each needs, is in [MW-MCP.md](../../MW-MCP.md#tools).

For questions about custom events, saved funnels or JavaScript errors, grant read access to **Events**, **Funnels** or **Errors** respectively. Funnel analysis requires **Funnels**, **Analytics** and **Events**. [API key permissions](https://swetrix.com/docs/settings/api-keys)

## Configuration

**Self-hosted Swetrix.** The server uses Swetrix Cloud by default. For Community Edition, add `SWETRIX_API_URL` to the server environment and set it to your API base URL, for example `https://analytics.example.com/api` if your reverse proxy serves the API under `/api`. The server adds the API version to each request.

**Write access.** The default tools are read-only. To offer the change tools (projects, segments, funnels, annotations, error status and groups), set `SWETRIX_MCP_ENABLE_WRITES=true` on the MCP server and restart it. A signed-in user or API key still needs the matching write scope, and `create_project` and the group tools also need an administrator whose connection covers all projects. Each create tool takes an `idempotencyKey`. Use a new UUID for each creation and reuse it with the same arguments if you retry within 24 hours.

**Streamable HTTP.** Run `npx -y @swetrix/mcp-server --http` to serve MCP at `http://127.0.0.1:3100/mcp`. Each client sends its own credential in the `Authorization: Bearer <token>` header: an OAuth access token (`swo_…`) from signing in, or a scoped API key (`swx_…`). Set `SWETRIX_MCP_PUBLIC_URL` so the server can point clients at the OAuth sign-in. For a shared HTTPS endpoint, follow the reverse proxy setup in the [MCP guide](https://swetrix.com/docs/mcp#host-an-endpoint-for-a-team).

## License

[MIT License](https://github.com/Swetrix/swetrix/blob/main/packages/mcp-server/LICENSE).
