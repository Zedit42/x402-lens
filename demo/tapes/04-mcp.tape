# Segment 4 — MCP: an agent calls x402_diagnose and gets structured content.
# Run from the repository root: vhs demo/tapes/04-mcp.tape
Output "demo/out/seg4-mcp.mp4"
Set FontSize 22
Set Width 1920
Set Height 1080
Set Padding 28
Set Shell bash
Set TypingSpeed 25ms
Set Theme { "background": "#111318", "foreground": "#e6e6e6", "cursor": "#e6e6e6" }

Hide
Type "export PS1='\n$ '; clear"
Enter
Show

Sleep 1s
Type "pnpm -s -C demo mcp"
Enter
Sleep 10s
