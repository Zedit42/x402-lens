# Segment 0: the one-sentence title card.
# Rendered with vhs like the other terminal segments, so every segment has the
# same typeface, background and size.
Output "demo/out/seg0-title.mp4"
Set FontSize 34
Set Width 1920
Set Height 1080
Set Padding 72
Set Shell bash
Set TypingSpeed 0ms
Set Theme { "background": "#111318", "foreground": "#e6e6e6", "cursor": "#e6e6e6" }

Hide
Type "clear; printf '\n\n  x402-lens\n\n  A read-only diagnostic layer for x402 payments on Stellar.\n\n  It tells you why a payment failed, from the ledger,\n  instead of repeating what the facilitator said.\n\n  When the facilitator says failed and the ledger says SUCCESS,\n  the money has moved. Paying again pays twice.\n\n'; printf '  %s\n\n' '---'; sleep 1"
Enter
Show
Sleep 7s
