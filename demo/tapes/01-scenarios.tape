# Segment 1: the four scenarios, diagnosed from their recorded fixtures.
# Run from the repository root: vhs demo/tapes/01-scenarios.tape
#
# The prompt is set to a neutral "$" so the recording never shows a home
# directory path (see README, "Recording the demo").
Output "demo/out/seg1-scenarios.mp4"
Set FontSize 19
Set Width 1920
Set Height 1080
Set Padding 24
Set Shell bash
Set TypingSpeed 0ms
Set Theme { "background": "#111318", "foreground": "#e6e6e6", "cursor": "#e6e6e6" }

Hide
Type "export PS1='\n$ '; clear"
Enter
Show
Sleep 1s

Type "pnpm -s -C examples/broken demo"
Enter
Sleep 10s
