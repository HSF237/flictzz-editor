# Connect an AI

Open Flictzz Editor first. Keep it open while using the clients. Select **AI** in the header and click **Test connection** to test the authenticated local listener. Permissions start in **Suggest only** each time the app launches.

## Claude Desktop

1. Open Settings and manage Extensions in the Desktop app section.
2. Choose the local or advanced installation option and select the included **Flictzz.mcpb**. Review the extension before enabling it.
3. Open a new conversation. Ask Claude to call project_get and read flictzz://guide.

## Codex CLI

1. Open a terminal in the extracted editor folder. Run this one line in PowerShell. It stores the absolute bridge path for later sessions.

   ```powershell
   codex mcp add flictzz -- node "$PWD\extension\bridge.cjs" Codex
   ```

2. Restart Codex. Use /mcp to check the connection and request project_get. If the folder moves, remove the old entry and repeat setup. The AI panel also shows a command with the full path.

## Permissions and editing

- Approve only folders needed for source media and exports. A selected folder includes its subfolders. The local interface uses its own native file pickers.
- **Suggest only** supports reads and edit validation with dry_run set to true. **Can edit** enables changes and background jobs. Reset access clears both edit grants and folder approvals. Cancel active jobs explicitly in Jobs.
- The bridge connects to 127.0.0.1. Credentials are generated locally at startup in the user's .flictzz directory. Do not share them. The editor does not upload files. An attached AI client can send information returned by tools to its own provider, including images and transcripts.
- For media_transcribe, choose a trusted GGML whisper.cpp .bin model from disk. The tool runs on CPU. No model download is performed by the app.
- All timeline positions are zero-based frames. Use project_get before editing, dry-run first, and send the current revision with every mutation. If a revision changes, read the timeline again. Use Undo for one change or History to undo the latest uninterrupted agent session.
- Ask for a numbered sheet around each cut, then review it before requesting a new MP4. Replacement of an existing export is only available through the desktop export dialog.

## Integration references

- [MCP standard transports](https://modelcontextprotocol.io/specification/latest/basic/transports)
- [Claude Desktop local extensions](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop)
- [MCP bundle format](https://github.com/modelcontextprotocol/mcpb)
- [Codex MCP configuration](https://developers.openai.com/codex/mcp/)

## Google Antigravity

Open **Connect an AI** and copy the generated JSON. In Antigravity MCP configuration merge the flictzz entry into the existing mcpServers map, keeping your other servers. Save and refresh. The entry starts Node with the absolute bridge.cjs path and Antigravity as the second argument. Use a separate permission selector for each client. Start with project_get and a dry run. See [Antigravity MCP configuration](https://antigravity.google/docs/mcp/).

## Live agent in the browser preview

This is an optional, separate server for the Vercel image timeline. It never starts the desktop file tools. It needs a recent Chromium browser on the same computer, Node 24 and the source checkout with dependencies installed. In your MCP client's JSON configuration add a separate entry, using the full path to your checkout and the correct client name (Claude, Antigravity or Codex).

```json
{
  "mcpServers": {
    "flictzz-review": {
      "command": "node",
      "args": ["C:\\Projects\\flictzz-editor\\review-agent.mjs", "Claude"]
    }
  }
}
```

1. Start the server from the client. It creates a temporary Review-CLIENT-PORT.json file under %USERPROFILE%\\.flictzz. Keep that token private.
2. At [the preview](https://flictzz-editor.vercel.app), choose AI and select that file. Allow local network access if prompted. One browser agent can be paired at a time.
3. Ask the agent to use project_get. It sees the timeline and titles. Pair only with a client you trust. A hosted agent may send that data to its provider.
4. Use timeline_edit with the current revision and dry_run enabled. Select Can edit, then repeat with dry_run false. The editor rejects stale requests and respects track locks. Undo with Ctrl+Z. Disconnect or reload to end access.

The preview never sends the pairing file to Vercel. The bridge listens only on 127.0.0.1 and accepts the preview origin and current bearer token. If a browser blocks loopback requests use the desktop MCP instead.
