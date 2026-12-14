# Work

Work gives you a folder view of your T3 conversations on your desktop. Use **Coordinator** to see what needs a decision. Open a task to focus on its conversation and supporting files.

## Open a folder

1. In **Settings → Labs**, turn on **Work**. Code is the default. Use the sidebar or the [command palette](./keybindings.md) to switch views without leaving the conversation.
2. Choose **Open folder**. If you have multiple environments, pick the machine that holds your files. A plain folder works. No Git setup is needed.
3. Select a folder name to see its work. A workstream with an active task opens the highest-priority task. Click the folder name above that task and choose **Folder overview** to see all its tasks together. Use the arrow in the sidebar to expand a folder without switching views.
4. Check the folder under the message box. Open it to see the full path. When you browse a folder inside a project, the parent project still runs the conversation. Choose **Work in this folder** to give a subfolder its own project.

Select a file to read it. Opening a file doesn’t start an agent. When the only thing in the message box is the reference Work added for you, enter a question or instruction to enable sending. Use **Ask about this file** to add its reference to an unsent message. With several tabs open, check the filename on the button. When two tabs have the same filename, look below the name for the folder that distinguishes them. Use **Choose thread** to continue an existing conversation.

Choosing a folder filters the view. It doesn’t limit what a provider can access on the host. Review [permissions](./permission-modes.md) and any [managed policy](./managed-policy.md) before sending.

## Decide what to do first

Read the first outstanding question at the top of the folder when it’s available. When nothing needs a decision, a new overview can show the two most recent results. Choose **Catch me up** to see what changed since you last visited each task. This report uses T3’s history and file checks. It makes no model call and leaves unread tasks unread. Open a task to inspect the original exchange.

| You want to know             | Where to look                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What needs my input?         | **Decision queue** lists pending requests. A single question can appear here. Open the original task to see the complete request, review the options or answer. **Next decision** moves between tasks without responding for you. Close a narrow reader with **Back to request** to return to a pending decision.                                     |
| Is the advice still current? | **Check before acting** links to changed, unavailable or contested files. One file can affect several tasks. Compare the modification time with the request, reply or recorded change listed for each task.                                                                                                                                           |
| What finished?               | **Finished since your visit** shows results since you last opened each task, where visit data is available. Quoted text comes from the agent. Use the file links beside it to check the claim. **From request** identifies a file supplied with your question. It doesn’t prove the agent read it. Finishing a run doesn’t prove an action succeeded. |
| What was saved?              | **Deliverables** separates recorded changes from files mentioned in messages. Open the file and its task to check the actual contents and location.                                                                                                                                                                                                   |
| What can wait?               | Leave tasks in **Working** alone unless a request, blocker or changed source needs attention.                                                                                                                                                                                                                                                         |

For unrelated project folders, choose **All projects** above the folder list. The number beside it counts waiting decisions. Inside a folder report, **All projects** in the breadcrumb widens the same report. Each report stays on one environment. Opening the report keeps your draft where it is. **Next decision** follows the current folder’s queue.

For a written recommendation, choose **Brief me**. Review the suggested question, folder and references in the message box. Edit or undo the addition, then send when ready. The provider may charge for this request. Coverage can be partial. Ask the agent to state which sources it checked.

## Carry procedures forward

For recurring work, keep a procedure above the folders that use it. For example, place **Instructions.md** in **Projects** and keep **December close** and **January close** alongside each other below it. A procedure can say “Compare each bill against cleared funds. Match pending deposits before counting them. Ask separately before release.” Keep the amounts, approvals and open questions with the month they concern.

Choose **Folder instructions** from the folder name at the top or from the command palette. Inspect the existing instructions, or choose a folder, write a procedure and use **Link a file** to reference a policy. **Save instructions** creates one Markdown file. Edit an existing file in Code or your usual editor.

On **Brief me** and **Delegate**, Work looks for **Instructions.md** along the path from the open workspace to the destination. It offers the broadest guidance first. Read the links in the draft and remove any that don’t apply. For delegation you can also preview each file and uncheck it before preparing the draft. **AGENTS.md** and **CLAUDE.md** are optional references there. The provider may still load its own rules. Instructions can’t grant permissions or authorize an action.

Opening a folder or typing a message doesn’t automatically send guidance. For the next period, start a new task in its own folder. Leave the previous conversation unlinked unless you want the next agent to have access to it. Review the full draft before sending.

## Leave a review with the files

1. Open the file and select a passage or a cell if needed. Choose **Record review**. Check the folder at the top. You can also start a review of the current folder from the command palette.
2. Write what you found and what still needs to happen. Enter your name and a new filename. Check the selected files and the exact excerpt. Work suggests direct references and nearby files, including recent outputs. **Link a file** can add another source in this workspace.
3. Leave **Needs follow-up** when evidence is incomplete. Choose **I checked the linked evidence** only after checking it yourself. Work can check that a file exists and look for changes. It can’t judge whether two documents agree.
4. Use **Preview Markdown** and **Save review**. This creates an ordinary file alongside the work. The name, time, linked sources and any recorded task history give the next reader context. The reviewer’s name is self-reported. A review does not authorize a payment, message, command or file change.

To ask for a correction, open the saved review, highlight the finding and choose **Delegate**. Include the source links you want the agent to see. Bring the result back for review. When a finding is resolved, a new review can reference the original note and the updated evidence.

Keep the whole folder hierarchy together when moving the work. Work writes relative links for the selected evidence. Anyone who can read the note can see its text, quotes and filenames. Check access before sharing. Instructions and reviews are optional. Both require host support and permission to read and write. Work won’t replace an existing file. If a save is unconfirmed, check the destination before trying again.

## Delegate and review

Select text in a reply and choose **Delegate**, or open a document and use **Delegate** in the reader. For a precise handoff, highlight a passage in the document first. When the viewer exposes selectable text, you can edit the quote and uncheck the file independently. The file checkbox shares a reference to the whole document.

For an existing conversation, use **Add file or selection to reply** in the reader. In a spreadsheet, focus a cell with the arrow keys. In a PDF, select text on one page. Check the location, displayed value and filename in the draft. You can remove a reference or quote before sending.

Review the excerpt, sources and conversation link under **Include**. A link may let the agent read that conversation. Removing the link removes the automatic route back. A file reference points to the file on its host, so the contents can change.

- **Independent task** opens its own conversation in the selected project. Describe what you want back. Leave the filename blank for a reply only. If you need a file, enter a new name relative to the destination. **Prepare draft** lets you inspect the instructions and permissions. **Send** starts the assignment. It can continue after the initiating thread stops.
- **Subagent** adds a read-only investigation request to the current conversation. This depends on the provider having the [delegation tool](./subagents.md). A T3-delegated subagent cannot exceed the parent’s permission limit and stops with the parent. Check that the provider actually started it.

For a linked assignment, follow **Open assignment**, **Open linked task** or **Linked tasks**. Use **Bring back for review** to check the note and files. You can also report a declined action or a stopped or failed run. In that case, the draft includes the outcome. **Add to draft** appends them to the originating conversation. It leaves the draft unsent. If that conversation is busy, review it first.

## Understand what you authorize

New Work drafts start in **Supervised** mode. Switching views keeps the current thread’s permission setting. In particular, an existing **Full access** thread can run commands and edit files without asking. Check the mode beneath the message before sending. Provider capabilities and administrator restrictions still apply.

| Action                        | Effect                                                                                                                                       |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Prepare a draft               | Put instructions into the message box for review.                                                                                            |
| Send to an agent              | Ask the provider to act with the displayed permissions. A request to wait for approval is guidance. The permission mode governs enforcement. |
| Answer a question             | Tell the agent what to do next. Some single-choice questions send your answer as soon as you choose.                                         |
| Approve a file change         | Permit the requested change to the stated file. Check the result before relying on it.                                                       |
| Save a review or instructions | Create one Markdown file in the displayed folder. No agent runs.                                                                             |
| Approve a command             | Permit that command. Read it carefully. A command may send information or affect an external system.                                         |

Saving a draft and delivering it to a recipient are separate actions. Review what the provider actually requested. If the interface says a reply will decline a pending request, sending that reply also rejects the specified request.

## Check the evidence

An evidence warning beside the message box can refer to earlier work or to other tasks in this folder. Open it to see which requests and replies predate the change. A fresh briefing can cite the new file while older drafts still depend on the previous version. **Earlier briefing** marks a previous run. When Work detects that a cited file changed or went missing, the earlier reply can have its own warning. Open the file from that warning to compare today’s evidence with the earlier claim.

**From request** identifies a file supplied in your message. **From agent replies** identifies files linked in an answer, including paths that T3 displays as file links. Neither proves the agent read or understood a source. Use **Show activity** to inspect recorded steps. When an answer has no usable file links, choose **Draft a source request** to prepare an editable follow-up.

Follow a link to a specific cell in a CSV to inspect the cited amount. For example, `Statement.csv#cell=2,3` refers to C2, with the first row and column numbered 1. Work follows the row position, so check the label as well as the number if the table has been sorted. Use arrow keys to compare neighboring cells.

For a broken link, check **File path** and the folder. After restoring the file at the cited location, choose **Try again**. A similarly named file in a different folder can belong to another period.

Opening a Markdown workpaper checks up to 16 direct local references in the first 65,536 characters. Check missing files, files newer than the note, and references that couldn’t be verified. Work does not follow a chain of links or visit external sites. When you delegate from the workpaper, choose the sources you want to include.

If **Overlapping writes** appears, choose **Review tasks** on the file request or open **Deliverables**. Check the competing tasks before deciding. Decline or stop a duplicate request and read the file again. Work can only flag competing writes that T3 has observed. It can’t lock the file.

A later modification time is a reason to read the source again. For example, a new statement might close a funding gap while a separate approval is still outstanding. Refresh the file, ask for a new recommendation and check the remaining condition before acting.

- The initial check covers up to 48 tasks and 64 file paths. Opening a report expands this to at most 96 tasks and 192 paths. Work examines the last three available runs per task, up to three assistant messages per run and a limited number of references and recorded changes. It doesn’t scan the folder recursively.
- Work compares file times reported by the host. It can miss edits that preserve timestamps, indirect changes, unlinked sources or changes outside the checked range. Use **Check again** before a consequential decision. An older host may supply fewer details.
- A recorded file change needs a matching change event, a completed run and file metadata consistent with the run. An agent’s claim alone is insufficient. If an approval was declined, a run stopped, a file check failed or two writes overlap, review the thread and disk before retrying. A process may have left partial work.
- A proposed name is checked when preparing an assignment. If the host can’t confirm a new name is available, remove it to request a reply only. No file is reserved. Other agents and applications can still write later. Use distinct filenames for concurrent tasks. Work’s reader is for review. Switch to Code for direct editing.

## Resume work

**Home** returns to the folder. To use a saved conversation as the folder briefing, open that thread, select its project name at the top and choose **Use as briefing**. This changes the view without sending a message. The option applies to the project’s own folder. Worktrees and subagents keep their original context. Pinned conversations are also available under **Resume briefing** in the folder overview.

Use **Unsent messages** in the sidebar to return to another draft on this device. It lists the folder and task without showing the message. Empty drafts and untouched file links stay out of the list. When a restored assignment has one available conversation link, **Open linked task** takes you to that thread. If a project has moved, check the original location before resuming.

Unsent drafts, reader tabs and the display preference are local to the client. On another authorized client, open the same environment and look for the sent conversation. When moving work between devices, keep procedures and handovers in the shared folder.

When disconnected, treat visible results as last known. Reconnect to the same machine, refresh and check the existing task before sending anything again. For a missing folder, verify its full path before relinking. For a failed run, inspect the error and provider settings. Starting another task can duplicate existing work.

## Keyboard

Open the command palette with **⌘K** on Mac or **Ctrl+K** elsewhere. Search by action name. Default Work shortcuts use **⌘⌥** on Mac and **Ctrl+Alt** elsewhere, followed by a number.

| Key | Action              |
| --- | ------------------- |
| 1   | Catch me up         |
| 2   | Decision queue      |
| 3   | Deliverables        |
| 4   | Delegate            |
| 5   | Next decision       |
| 6   | Record review       |
| 7   | Folder instructions |

Use **Tab** to reach controls, arrow keys to explore the folder tree and **Esc** to close a report. In Deliverables, the first **Esc** clears an active search. Use **F6** to move between workspace areas. If a browser captures F6, use **⌘F6** or **Ctrl+F6**. If the operating system reserves a shortcut, use the palette or customize [keybindings](./keybindings.md).

Switch to **Code** in the sidebar at any time. To remove Work controls from this device, turn off **Settings → Labs → Work**. Neither action stops running agents. Use **Stop** in each active conversation when you need to stop work.
