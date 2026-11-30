# Answer a question

The map's author can leave open questions on structures. The engineer answers them in the Questions tab. An answer becomes a pending item that goes to the agent in the next review batch.

## Sub-features

- `questions-list` groups questions into Open and Resolved, under the structure each one is on.
- `answer-open` opens an answer box for one question.
- `answer-save` saves the answer to `proposals.json` and counts it in the Pending tab.
- `answer-cancel` closes the box without saving.

## How to get to it (user POV)

- Open the `QUESTIONS · N` tab in the side panel. Edit mode is not needed.
- Choose `Answer: <question id>` under a question.

## Driving it with agent-browser

Preconditions:

- A fresh launch of `flake-pipeline` that passes doctor, with the page open.
- The tab reads `QUESTIONS · 2`, with `Q-U1` and `Q-U2` open and `Q-U3` resolved.

- **Open the tab.** Run `find role tab click --name "QUESTIONS · 2"`, then `snapshot -i -c -s "[role=tabpanel]"`. It shows headings `OPEN` and `RESOLVED` and the buttons `Answer: Q-U1` and `Answer: Q-U2`.
- **Open an answer.** Run `find role button click --name "Answer: Q-U1"`. A textbox labelled `Your answer to Q-U1` appears, with `Save answer` disabled and `Cancel`.
- **Save.** Run `find label "Your answer to Q-U1" fill "The Watchdog only"`, then `find role button click --name "Save answer"`, then `wait --text "PENDING · 1"`.
- **On disk.** `cat "$HOME_DIR/proposals.json"` shows an `answers` entry with `"question": "Q-U1"`, `"text": "The Watchdog only"` and target structure `updater`.
- **Cancel.** Open `Answer: Q-U2`, type something, and choose `Cancel`. The Pending count stays at 1, and `proposals.json` has no Q-U2 answer.

## Gotchas

- `Save answer` stays disabled until the box has text.
- While the answer box has focus, `]`, `[` and `v` type into it instead of changing the chapter or view.
