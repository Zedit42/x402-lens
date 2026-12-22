# Segment 2 — the case the tool exists for: the facilitator said the settlement
# failed and the ledger says the transaction succeeded. The longest segment.
# Run from the repository root: vhs demo/tapes/02-ledger-case.tape
Output "demo/out/seg2-ledger-case.mp4"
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
Type "pnpm -s -C demo ledger-case"
Enter
Sleep 15s

# The same reply with no ledger lookup: the gate holds at settlement_pending.
Type "clear; pnpm -s -C demo pending-fallback"
Enter
Sleep 15s
