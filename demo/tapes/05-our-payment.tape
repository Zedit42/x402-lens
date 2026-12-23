# Segment 5 — our own payment: the hash we settled, diagnosed from the record.
# Run from the repository root: vhs demo/tapes/05-our-payment.tape
Output "demo/out/seg5-our-payment.mp4"
Set FontSize 20
Set Width 1920
Set Height 1080
Set Padding 26
Set Shell bash
Set TypingSpeed 25ms
Set Theme { "background": "#111318", "foreground": "#e6e6e6", "cursor": "#e6e6e6" }

Hide
Type "export PS1='\n$ '; clear"
Enter
Show

Sleep 1s
Type "pnpm -s -C demo our-payment"
Enter
Sleep 12s
