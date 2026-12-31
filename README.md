# numi-plugins

Plugins for Numi Cube, each in a folder of its own.

## Contents

- [Agent branch](#agent-branch): Select text in a Claude Code chat and carry on in a second chat that remembers the first.
- [Explain links](#explain-links): Select words in a note or chat to get a note explaining them. The same words then link to it.
- [Fan-out](#fan-out): Select a list in a Claude Code chat to open one branch per item, and write to them all from one card. Needs Agent branch.
- [Note summary](#note-summary): Show a long note as a shorter summary, from 15 words up, without changing the note.
- [Install](#install): Copy a plugin into your vault, then review and trust it.

## Plugins

<!-- One "### Title" section per plugin, in alphabetical order. Keep the marker lines. -->

<!-- agent-branch -->

### Agent branch

Select text in a Claude Code chat and press **Branch**. A second chat opens beside it that remembers the whole conversation, so you can follow up on one point without steering the original off course.

![Selecting a line in a chat, pressing Branch, and asking a follow-up in the new chat that opens beside it](agent-branch/demo.gif)

- **The original stays as it was.** The branch starts from a copy of the Claude Code session, and making it uses no tokens.
- **Nothing is sent until you write.** Your first message includes the text you selected.
- **The copy holds the whole conversation so far**, not just the part up to your selection.
- **A branch keeps the original chat's permission mode.** The card can't answer permission requests. When one comes up, it offers a command that carries the chat on in a terminal.
- **Replies appear when they are finished.** The agent's steps are not shown.

**Needs** macOS, Numi Cube in `/Applications`, and Claude Code with the Numi Cube skill installed. Works with Claude Code chats only.

It runs one small helper program, `fork.mjs`, which copies the chat's session. The app asks you to approve it the first time. To install it, run this in your copy of this repo:

```bash
mkdir -p ~/.config/agent-branch && cp agent-branch/helpers/fork.mjs ~/.config/agent-branch/
```

*The recording runs the plugin's code on a stand-in canvas, with made-up replies.*

<!-- explain-links -->

### Explain links

Select words you don't know and get a note that explains them. From then on, those words link to their note.

![Selecting a word in a note, pressing Explain, and later clicking the same word in another note to jump to its explanation](explain-links/demo.gif)

1. Select text in a note or a chat and press **Explain**.
2. The app's AI writes a note about it, using the cards in your space as context, and places it nearby.
3. The same words are underlined wherever they appear in the space's notes and chats. Click one to go to its note.

It uses the app's AI, so the selected text and context from your space go to the model, and each new explanation is a model call. It needs no helper programs.

*The recording runs the plugin's code on a stand-in canvas, with a pre-written answer.*

<!-- fan-out -->

### Fan-out

Select a list in a Claude Code chat and open one branch of the chat for each thing in it. Every branch remembers the whole conversation, and one card writes to all of them.

![Four list items are selected in a chat, Fan-out opens four branches, and one question is sent to all of them](fan-out/demo.gif)

1. Select a list in a chat and press **Fan-out (4)** in the popover. Bullets, numbered items, table rows and separate lines all count, from 2 to 20 things.
2. A prompt card opens with a branch for each thing. Write once and press **Send to 4**, untick the branches you want to leave out, or write in a single branch's own box.
3. The prompt card shows which branches are working, done or need you. Messages to a busy branch wait their turn.

If a branch stops to ask for permission, the prompt card says so, and **Show** takes you to it.

**Use it for work whose answers stand on their own**, such as questions, research, comparisons and drafts. All branches run in the same folder, so it is a poor fit for changing code or for several branches working on the same files.

**Needs** the [Agent branch](#agent-branch) plugin in the same space, with its helper program in `~/.config/agent-branch/`. Works with Claude Code chats only. Each branch is an agent of its own and uses tokens; opening the branches uses none.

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
