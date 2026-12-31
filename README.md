# numi-plugins

Plugins for Numi Cube, each in a folder of its own.

## Plugins

<!-- One "### Title" section per plugin, in alphabetical order. Keep the marker lines. -->

<!-- agent-branch -->

<!-- explain-links -->

<!-- fan-out -->

### Fan-out

Select a list in a Claude Code chat and open one branch of the chat for each thing in it. Every branch remembers the whole conversation, and one card writes to all of them.

![Four list items are selected in a chat, Fan-out opens four branches, and one question is sent to all of them](fan-out/demo.gif)

1. Select a list in a chat and press **Fan-out (4)** in the popover. Bullets, numbered items, table rows and separate lines all count, from 2 to 20 things.
2. A prompt card opens with a branch for each thing. Write once and press **Send to 4**, untick the branches you want to leave out, or write in a single branch's own box.
3. The prompt card shows which branches are working, done or need you. Messages to a busy branch wait their turn.

If the chat works in a git repository, tick **Give each branch its own worktree** before you send, so that branches changing code don't overwrite each other. Worktrees start from the last commit. They are not a lock: an agent that doesn't ask for permission can still change files outside its own.

**Needs** the [Agent branch](#agent-branch) plugin in the same space, with its helper programs in `~/.config/agent-branch/`. Works with Claude Code chats only. Each branch is an agent of its own and uses tokens; opening the branches uses none.

*The recording runs the plugin's code on a stand-in canvas, with made-up replies.*

<!-- note-summary -->

### Note summary

Shows a long note at the length you want to read, without changing the note.

![A note shown in full, then as a 100-word summary, then as a 15-word one, then in full again](note-summary/demo.gif)

1. Press the button in the upper right corner of a note.
2. Pick a length: 15, 50, 100 or 250 words, 10%, or 100% for the full text. Only lengths shorter than the note are offered.
3. The summary takes the note's place on the canvas, and the button shows which length you see.

- **The note's file is never changed.** Pick 100% to see the full text again.
- **It keeps up with edits.** Change a summarized note and it is summarized again shortly after you stop writing.
- **The title stays** above the summary and is not counted.
- **It uses the app's AI**, so the note's text goes to the model and each new summary is a model call. Summaries already made are reused.

It needs no helper programs. The recording runs the plugin's own code on a test page with a made-up note; the summaries are real AI output.

## Install

1. Copy the plugin's folder into `plugins/` inside your vault.
2. If the plugin's section names helper programs, copy those too.
3. Open the space you want it in, review the plugin and press **Trust and run**. The app asks again after every change to the files.
