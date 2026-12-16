---
tags: [ui-ux, execution-and-runner, docs, architecture, accessibility]
taggingStatus: tagged
---

# Follow-up delivery: steer, queue, interrupt

`<cac-chat>` keeps the composer usable while an agent works. A message typed
during a running turn is a _follow-up_. It reaches the agent in the best way
the host's CLI supports, shows where it is, and queued follow-ups go out by
themselves when the turn ends. Nobody has to press Send a second time.

The library only emits intents and renders state. The host (or the runner
session API behind it) delivers the messages. Hosts without a session runtime
can use `FollowUpController` from `coding-agent-chat/core` for that part.

## The three modes

| Mode          | What happens                                             | Composer                         |
| ------------- | -------------------------------------------------------- | -------------------------------- |
| **Steer**     | The message is folded into the running turn.             | Enter, Send                      |
| **Queue**     | The message waits and goes out as the next turn.         | Tab, Queue (Enter without steer) |
| **Interrupt** | The running turn stops; queued messages go out after it. | Stop, Esc                        |

The host says which modes its CLI supports with
`[followUpCapabilities]` (`ChatFollowUpCapabilities`):

```ts
interface ChatFollowUpCapabilities {
  steer: boolean; // Enter folds the draft into the running turn
  queue: boolean; // Tab / Queue hold the draft for the next turn
  interrupt: boolean; // Stop is offered while a turn runs
}
```

Fields the host leaves out use the 0.6.0 defaults
`{ steer: false, queue: true, interrupt: <stoppable> }`. A host that sets no
capabilities therefore keeps the 0.6.0 behaviour: Enter queues, and Stop
follows `stoppable`.

Queueing is the fallback when the CLI cannot steer, so `queue: false` only
takes effect together with `steer: true` (otherwise a typed message would have
no way to go out). With `steer: true, queue: false`, Tab moves focus and the
Queue action is hidden.

## Capabilities per CLI

As listed in the runner concept (`docs/interactive-sessions.md` in
agent-orc/runner, cards CAR-29 to CAR-33):

| CLI / mode                        | `steer` | `queue` |
| --------------------------------- | ------- | ------- |
| Claude Code                       | yes     | yes     |
| Codex                             | yes     | yes     |
| Antigravity                       | yes     | yes     |
| Antigravity print mode (`agy -p`) | no      | yes     |

`interrupt` follows the host's Stop support for the session
(`stoppable` when the host does not set it).

## Keys

All keys apply while `pending` is true and `allowInputWhilePending` is on.

| Key / control | `steer: true`                    | `steer: false`                   |
| ------------- | -------------------------------- | -------------------------------- |
| Enter, Send   | `followUpSteer` (into the turn)  | `followUpQueued` (next turn)     |
| Tab, Queue    | `followUpQueued` (next turn)     | `followUpQueued` (next turn)     |
| Shift+Enter   | newline                          | newline                          |
| Stop, Esc     | `stopRequested` (if `interrupt`) | `stopRequested` (if `interrupt`) |

Tab only queues when a turn is pending and the draft has text or images.
With no turn pending, with an empty draft, or with Shift, Alt, Ctrl or Cmd
held, Tab moves focus as usual.

While a turn runs, one short line under the composer says what Enter does:

- steer: "Enter: into the running turn · Tab: after this turn"
  ("Enter: into the running turn" when the CLI cannot queue);
- no steer: "Enter: after this turn".

`[steerHint]` and `[queueHint]` replace the text for each case; an empty string
hides the line. The textarea references the line with `aria-describedby`.

## Delivery states

Each item of `[queuedFollowUps]` can carry a `delivery` state and a `reason`:

| `delivery`      | Shown as                 | Actions                |
| --------------- | ------------------------ | ---------------------- |
| `waiting`       | Sending…                 | none                   |
| `in-turn`       | In the running turn      | none                   |
| `queued`        | Queued for the next turn | Send now, Edit, Remove |
| `sent`          | Sent as the next turn    | none                   |
| `not-delivered` | Not delivered · `reason` | Send again, Remove     |
| _(absent)_      | no label (0.6.0)         | Send now, Edit, Remove |

A `sent` item leaves the list when the next turn starts (the host drops it).
Every state change is announced in a polite live region
(`aria-live="polite"`), for example "Not delivered: check the tests (runner
offline)". The first list the composer receives is not announced.

## Wiring a host

`<cac-chat>` outputs and what the host does with them:

| Output              | Payload                                      | Host action                              |
| ------------------- | -------------------------------------------- | ---------------------------------------- |
| `(followUpSteer)`   | `ChatFollowUpSteer {id, text, attachments?}` | hand to the running turn                 |
| `(followUpQueued)`  | `ChatQueuedFollowUp`                         | hold for the next turn                   |
| `(followUpSendNow)` | `{ id }`                                     | steer it now, or interrupt and send next |
| `(followUpRetry)`   | `{ id }`                                     | send a not-delivered follow-up again     |
| `(followUpEdited)`  | `{ id, text }`                               | new text, same position                  |
| `(followUpRemoved)` | `{ id }`                                     | drop it                                  |
| `(stopRequested)`   | none                                         | interrupt the running turn               |

A host with a session runtime (the runner session API) forwards steer, queue
and interrupt to the runner and maps the runner's answers onto `delivery`.

A host without one uses `FollowUpController`. Every call returns a
`FollowUpStep`: `items` to bind to `[queuedFollowUps]`, the delivery `updates`,
and at most one action: `dispatch` (send a merged next turn), `steer` (hand one
message to the running turn) or `interrupt`.

```ts
import { FollowUpController, type FollowUpStep } from 'coding-agent-chat/core';

controller = new FollowUpController({ capabilities: { steer: true, interrupt: true } });
followUps = signal(this.controller.items);

apply(step: FollowUpStep) {
  this.followUps.set(step.items);
  if (step.steer) {
    this.runner.steer(step.steer.text).then(
      () => this.apply(this.controller.steerAccepted(step.steer!.id)),
      (error) => this.apply(this.controller.steerFailed(step.steer!.id, String(error))),
    );
  }
  if (step.dispatch) {
    this.runner.startTurn(step.dispatch.text, step.dispatch.attachments).then(
      () => this.apply(this.controller.turnStarted()),
      (error) => this.apply(this.controller.deliveryFailed(String(error))),
    );
  }
  if (step.interrupt) this.runner.stop();
}

onSteer(item: ChatFollowUpSteer) { this.apply(this.controller.steerFollowUp(item)); }
onQueued(item: ChatQueuedFollowUp) { this.apply(this.controller.queueFollowUp(item)); }
onSendNow({ id }: ChatFollowUpRef) { this.apply(this.controller.sendNow(id)); }
onRetry({ id }: ChatFollowUpRef) { this.apply(this.controller.retry(id)); }
onEdited(edit: ChatFollowUpEdit) { this.apply(this.controller.edit(edit)); }
onRemoved({ id }: ChatFollowUpRef) { this.apply(this.controller.remove(id)); }
// The runner reports turn boundaries:
onTurnStarted() { this.apply(this.controller.turnStarted()); }
onTurnEnded() { this.apply(this.controller.turnEnded()); }
```

The controller rules:

- Queued follow-ups keep their order (FIFO). When the turn ends,
  `turnEnded()` merges all of them into one message, with a separator line
  (`FOLLOW_UP_MERGE_SEPARATOR`, `\n\n---\n\n`; `separator` option to change
  it), marks them `sent` and returns the `dispatch`.
- A follow-up queued while no turn runs goes out at once. While a dispatched
  turn has not started yet, further follow-ups wait for that turn to end, so
  two turns never go out at the same time. Until the host calls
  `turnStarted()` or `deliveryFailed()` for a dispatch, `turnEnded()` is ignored.
- `turnStarted()` drops the `sent` items. `deliveryFailed(reason)` marks them
  `not-delivered`; `retry(id)` (Send again) queues one again and sends it when
  no turn runs. Not-delivered items can still be edited.
- A steer is `waiting` until `steerAccepted(id)` (`in-turn`) or
  `steerFailed(id, reason)`. A refused steer is queued for the next turn when
  the CLI can queue, otherwise `not-delivered`. `in-turn` items leave the list
  when the turn ends.
- `sendNow(id)` steers the item when the CLI can steer; with no turn running it
  goes out at once; otherwise it moves to the front and the step asks the host
  to interrupt (when `interrupt` is on). Without steer or interrupt it keeps
  waiting for the turn to end.

The 0.6.0 queue helpers (`enqueueFollowUp`, `editFollowUp`, `removeFollowUp`,
`takeFollowUp`, `nextFollowUp`, `createFollowUpId`) stay exported; the
controller builds on them. `setFollowUpDelivery`, `followUpDelivery`,
`resolveFollowUpCapabilities` and `canQueueFollowUp` are exported too.

## Try it

The Conversation Lab (`npm run lab`) has the scenario "Steer and queue while a
turn runs": a simulated host in steer-capable or queue-only mode, a turn you
end yourself while messages wait, and a "Fail the next delivery" switch for the
not-delivered case.
