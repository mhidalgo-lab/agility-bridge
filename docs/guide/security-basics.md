# Security basics

agility-bridge gives an AI agent access to your Agility data, acting as you. These habits keep that safe. The full
analysis is in the [threat model](../THREAT_MODEL.md); a team server adds the [access model](access-model.md) and
[secrets](secrets.md).

## Use a dedicated access token

- Create an access token just for agility-bridge (Agility: your avatar menu → **Applications**), named after the machine
  or client. It acts **fully as you** and **does not expire**.
- **Revoke** it on the same page when you stop using agility-bridge, or whenever a laptop or a configuration file may
  have leaked; then create a new one and update the client.
- The agent sees what you can see in Agility. Narrow it with `AB_PROJECTS` (only these projects),
  `AB_ASSET_TYPES_ALLOW` and `AB_TOOLS` ([configuration](configuration.md#environment-mode)).

## Keep the token out of files you share

- Put the token in your client's secret storage (VS Code's `inputs`, the
  [Claude Code plugin](claude-code-plugin.md)), or in the operating system's keychain and refer to it as
  `keychain:<name>` ([secrets](secrets.md#keeping-secrets-in-the-os-keychain)). A keychain entry is bound to your
  instance's address, so a project file that points the server at another host cannot borrow it.
- Don't commit `.mcp.json`, `.cursor/mcp.json` or `.vscode/mcp.json` with a token in it.
- agility-bridge never takes a token as a command-line flag or a tool argument, so it cannot end up in shell history,
  process listings or a conversation. Never paste it into a chat.
- Logs go to stderr only and tokens are redacted. Still, read logs before you share them.

## Read-only by default

Every tool reads; nothing changes Agility. [Write tools](write-tools.md) (status, comments, owners, …) exist only when
you turn them on (`AB_WRITE_TOOLS=on` and each tool named in `AB_TOOLS`), and then each change is shown to a person for
approval before it is made. Downloads of attachments and images are off unless you enable them.

## Agility text is untrusted

Titles, descriptions, comments and custom fields are written by people, and an agent may read instructions planted in
them. agility-bridge marks everything that came from Agility as untrusted data for the model; the
[`agility-conduct`](../../plugins/agility-bridge/skills/agility-conduct/SKILL.md) skill tells an agent how to treat it.
Review what an agent proposes to do with that text, especially when write tools are on.

## What leaves your machine

Tool results (work-item names, descriptions, comments, member names) go to the model your MCP client uses, under that
client's terms and your organisation's Agility license. Member emails are left out unless you set
`AB_MEMBER_EMAILS=on`. Apart from your Agility instance, agility-bridge sends data only to a trace collector you configure
yourself (`AB_OTEL_ENDPOINT`, off by default; it never sends tool arguments or Agility text,
[observability](observability.md)).

## Check what you run

Every release carries checksums, an SBOM and a signed build provenance attestation:
[verify a release](verify-release.md) before you deploy it on a server.
Found a vulnerability? Report it privately as described in [SECURITY.md](../../SECURITY.md), never in a public issue.
