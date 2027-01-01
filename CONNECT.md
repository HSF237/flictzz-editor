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
