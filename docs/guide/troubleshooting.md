# Troubleshooting

Errors from agility-bridge start with a stable code (`AB_…`) and usually a `Hint:` line that says what to do. Logs are
JSON lines on stderr: your client shows them in its MCP output or log view (VS Code: *Output → MCP: agility*; Claude
Code: `claude --debug`; Copilot CLI: `~/.copilot/logs`). Set `AB_LOG_LEVEL=debug` for one line per Agility request;
tokens are always redacted.

**Start with `agility-bridge doctor`.** It reads your configuration, probes the instance over HTTPS without credentials,
looks at the local database, the master key and the MCP client files of the common clients, and says what is wrong and
how to fix it. It never changes anything: `--fix` repairs only the file modes it lists, and `--check-token` is the one
option that sends your token (one request to your own instance). It reports on the environment of your shell, which can
differ from the one your client starts the server with; its output never contains a token or key.

```sh
agility-bridge doctor            # add --check-token to test the token, --offline for no network
```

| You see | Likely cause | Fix |
|---|---|---|
| The server does not start; the client log shows `agility-bridge: …` | Invalid configuration (one line says which setting) | Fix that setting; the [configuration guide](configuration.md) lists them all. |
| Every call answers `AB_AUTH_UNAUTHORIZED: agility-bridge is not configured yet.` | `AB_AGILITY_URL` and `AB_AGILITY_TOKEN` are not reaching the server | Put them in the client's `env` block (not your shell profile), then restart the server in the client. |
| `AB_AGILITY_AUTH: Agility rejected the access token (401).` | The token was revoked, mistyped, or belongs to another instance | Create a new token on the Agility Applications page; check `AB_AGILITY_URL`. |
| `AB_AGILITY_UNAVAILABLE: Agility is unavailable from this server: something in front of it refused the request with a web page (HTTP 403).` | A firewall, WAF or IP allowlist in front of the instance blocks this server (a browser may still get through). The token was not checked and the credential keeps its status | Ask the Agility administrators or Digital.ai support; replacing the token does not help. |
| `AB_AGILITY_WRONG_INSTANCE` | The URL points at a login page, `/Default.aspx`, or another site | Use the address you open Agility at, up to the instance name. |
| `AB_AGILITY_TLS` | The instance's certificate is not trusted (often an on-premises instance with a private CA) | Set `AB_CA_FILE` to the CA's PEM file. |
| `AB_NOT_FOUND: … not found or not visible with this token.` | The asset does not exist, your member cannot see it, or it is outside `AB_PROJECTS` | Check the number; Agility does not tell these apart. |
| `AB_AMBIGUOUS` with candidates | A name matched several projects, teams, members or sprints | Repeat with one of the OID tokens shown (`Team:1234`). |
| `AB_AGILITY_RATE_LIMITED` | Your Agility tenant's request quota for this token | Wait the seconds shown, then narrow the request. |
| `AB_BUDGET_EXHAUSTED` | One call needed more Agility requests than its limit, often on the first call while metadata loads | Repeat the call (metadata is cached for an hour), or ask for fewer fields. |
| New tools or arguments are missing after an upgrade | The client cached the old tool list | Restart or reconnect the server in the client (L-027). |
| The client cannot start `agility-bridge` (command not found) | Not installed, or the client does not see npm's global folder | `npm install -g agility-bridge`; if it is still not found, put the full path in `command` (`which agility-bridge`, on Windows `where agility-bridge`). |
| `doctor` warns that an entry uses `npx` | `npx` runs what the open project folder brings along, with your token | Install the program and use `agility-bridge` as the command, without `npx`. |

The admin panel, sign-in and device-token problems of a team server (`403 reauth_required`, sign-in refused, cookies,
`Clear-Site-Data`, a lost device) are in the [admin guide](admin-guide.md#troubleshooting).

OAuth connections (claude.ai, phones, IDEs) that do not start or stop working are in
[troubleshooting OAuth](oauth-troubleshooting.md).

Still stuck? Open an issue with the error code, the client and its version, and the agility-bridge version
(`agility-bridge --version`); never include your token or Agility content.
