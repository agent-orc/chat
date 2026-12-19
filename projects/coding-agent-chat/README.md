# coding-agent-chat

[![npm](https://img.shields.io/npm/v/coding-agent-chat.svg?label=npm)](https://www.npmjs.com/package/coding-agent-chat)
[![npm downloads](https://img.shields.io/npm/dm/coding-agent-chat.svg?label=downloads)](https://www.npmjs.com/package/coding-agent-chat)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://github.com/agent-orc/chat/blob/main/LICENSE)

Best-in-class Angular library for rendering **coding-agent conversations** — the
frontend counterpart to [`coding-agent-runner`](https://github.com/agent-orc/runner).
The runner produces the server-side event stream; `coding-agent-chat` renders it
client-side: from raw evidence (CLI output lines, run timeline, tokens, screenshots,
commits) to a fully grouped, progressively-disclosed conversation.

[Live demo](https://agent-orchestrator.dev/chat/) ·
[source](https://github.com/agent-orc/chat) ·
[changelog](https://github.com/agent-orc/chat/blob/main/CHANGELOG.md)

> Status: **pre-1.0.** In production use inside Agent Studio, but the public
> surface can still shift between minor versions — pin a version and read the
> changelog before upgrading.

## Install

```sh
npm install coding-agent-chat
```

Peer dependencies: `@angular/core`, `@angular/common`, `@angular/forms` (`>=21 <22`)
and `rxjs ~7.8`.

```ts
// app.config.ts — every integration point has a safe default
import { provideCodingAgentChat } from 'coding-agent-chat';

export const appConfig: ApplicationConfig = {
  providers: [provideCodingAgentChat()],
};
```

```ts
// any component
import { ConversationViewComponent } from 'coding-agent-chat/conversation';
import type { ConversationEvent } from 'coding-agent-chat/core';

@Component({
  imports: [ConversationViewComponent],
  template: '<cac-conversation-view [events]="events()" [isRunning]="running()" />',
})
export class RunView {
  readonly events = signal<readonly ConversationEvent[]>([]);
  readonly running = signal(false);
}
```

## Entry points

| Import                           | Contents                                                                                              |
| -------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `coding-agent-chat`              | everything + `provideCodingAgentChat()`                                                               |
| `coding-agent-chat/core`         | wire contract + projection + pure helpers (zero Angular)                                              |
| `coding-agent-chat/node`         | durable project-filesystem attachment storage for Node.js hosts and runners                           |
| `coding-agent-chat/markdown`     | `<cac-markdown>` + markdown utils + task-reference seam + inline-reference renderers + mermaid loader |
| `coding-agent-chat/conversation` | `<cac-conversation-view>` + tool-burst chip + session card + approval block + option question         |
| `coding-agent-chat/composer`     | `<cac-chat>` composer + role badge + workforce/phase helpers                                          |
| `coding-agent-chat/history`      | `<cac-project-chat-list>` virtualised history + `<cac-chat-row>` + minimap rail + phase summary strip |
| `coding-agent-chat/artifacts`    | `<cac-artifact-panel>` list, versions, compare, click comments + `<cac-artifact-workspace>` layout    |
| `coding-agent-chat/shared`       | `cacTooltip`, `cacStickToBottom`, lightbox directive + tokens                                         |

The `core` entry point keeps the `ConversationEvent` wire contract importable with
zero Angular weight, so backends, SSR and tests can consume the types without the
renderer.

## Per-turn metadata

Assistant `MessageEvent` and `ChatMessage` turns may carry `turnMetadata`. The
host supplies facts from its runner or pricing service; the library does not
estimate tokens, prices, or missing timestamps. Declare what each mode can
report with `provideCodingAgentChat`:

```ts
provideCodingAgentChat({
  metadata: {
    // enabled defaults to true; omit fields to show every capable field.
    enabled: true,
    capabilities: {
      'codex-exec': {
        fields: [
          'model',
          'tokens.input',
          'tokens.cachedInput',
          'tokens.output',
          'cost.amount',
          'cost.currency',
          'durations.totalMs',
        ],
      },
    },
  },
});

const reply: ChatMessage = {
  id: 'reply-1',
  role: 'agent',
  text: 'Done.',
  timestamp: new Date().toISOString(),
  turnMetadata: {
    mode: 'codex-exec',
    model: 'gpt-5.4-mini',
    tokens: { input: 1200, cachedInput: 200, output: 300 },
    cost: { amount: 0.02, currency: 'USD', priceSource: 'host price catalog' },
    durations: { totalMs: 2400 },
  },
};
```

The same `turnMetadata` property works on assistant `ConversationEvent`
messages. `mode` selects its capability entry; `'*'` is a fallback for hosts
with one capability set. `metadata.fields` is an optional allow-list for
further filtering. A field appears only when it is both declared and present.
Cost requires both `cost.amount` and `cost.currency`. With no capabilities,
the new metadata line and session summary do not appear. The existing
`ChatTurnProvenance` display remains available for archived turns.

Both `<cac-chat>` and `<cac-conversation-view>` show a compact line under each
assistant turn and a session summary of reported tokens, costs by currency,
turns, and average reported latency. Cached input and reasoning tokens are
subsets and are not added again to totals. Bind `[metadataEnabled]` to a user
preference to override the configured `enabled` default on either component.

### Flat metadata binding

Hosts that already hold flat per-turn facts can set `metadata` (a
`TurnMetadataBinding`) and `metadataCapabilities` on the same message instead
of `turnMetadata`. The binding carries `model`, `effort`, `providerThreadId`,
`host`, `inputTokens`, `cachedInputTokens`, `outputTokens`, `reasoningTokens`,
`cost`, `currency`, `priceCatalogueVersion`, `queueDurationMs`,
`runDurationMs`, `firstOutputMs`, and `firstTextMs`. Its capabilities are per
turn booleans (`tokens`, `cost`, `reasoningTokens`, `queueDuration`,
`runDuration`, `providerThreadId`, and the optional `firstOutput`), so no
provider configuration is needed; when omitted they are derived from the facts
present. `firstOutputMs` and `firstTextMs` are milliseconds after the start of
the run; with `firstOutput: true` the line shows `First text 1.6 s` (or
`First output` when the turn produced no text) and the tooltip carries both
values. A capability object without `firstOutput` keeps the field hidden. The
nested `TurnMetadata` carries the same facts as `durations.firstOutputMs` and
`durations.firstTextMs`, each a `TurnMetadataField`. Model, effort, and host show whenever present. `turnMetadata` wins
when both are set, and `enabled` / `fields` from the provider and
`[metadataEnabled]` still apply. `turnMetadataFromBinding()` converts a binding
for hosts that render their own line.

## Live turns: Stop, live steps, streaming text

`<cac-chat>` offers a Stop action for a running reply. Bind `[stoppable]="true"`
together with `[pending]`; while both are true the Send button becomes Stop
(accessible name "Stop reply", visible text `stopLabel`, default `Stop`) and
Esc in the composer requests a stop. `(stopRequested)` fires once per click or
Esc press; stopping the run is up to the host. Stop stays enabled while the
composer is `disabled`.

`<cac-conversation-view>` treats a `toolBurst` or message event that is
re-emitted with the same `id` as an update: the latest copy replaces the
earlier one in place. Set `status` (`running`, `done`, `failed`) and
`durationMs` on a live `toolBurst` to show a live step row. Once the turn has
ended (a later user message, or `[isRunning]` false), two or more consecutive
steps with a terminal status fold into one summary row such as
`3 steps · 11.2 s`; expanding it shows each step with its own
`collapsedByDefault` behaviour. Bursts without `status` are never folded.

A streaming reply is a message event with `pending: true` whose `body` grows
with each re-emit (`ChatMessage.pending` with a growing `text` in
`<cac-chat>`). The item updates in place, is marked `aria-busy`, and the view
keeps following the bottom unless the reader scrolled up.

## Queued follow-ups

Bind `[allowInputWhilePending]="true"` on `<cac-chat>` to keep the composer
usable while a reply runs. While `pending` is true, the draft stays editable
even if the host set `disabled` for the reply, and Enter or the Queue button
(visible text `queueLabel`, default `Queue`) emits `(followUpQueued)` with a
`ChatQueuedFollowUp` (`{ id, text, attachments, queuedAt }`) instead of
`(submitMessage)`. Stop, when `stoppable`, stays next to it.

The host owns the queue and passes it back through `[queuedFollowUps]`
(oldest first). Each queued message renders above the draft with Send now, Edit
and Remove, each with an accessible name that includes the message. The
outputs are typed:

| Output              | Payload              | Meaning                                                           |
| ------------------- | -------------------- | ----------------------------------------------------------------- |
| `(followUpQueued)`  | `ChatQueuedFollowUp` | append to the queue                                               |
| `(followUpSendNow)` | `{ id }`             | send this one now instead of after the turn                       |
| `(followUpEdited)`  | `{ id, text }`       | new text, same position (inline editor, Enter saves, Esc cancels) |
| `(followUpRemoved)` | `{ id }`             | drop it without sending                                           |

`coding-agent-chat/core` provides the queue order rules as pure helpers:
`enqueueFollowUp` (FIFO, duplicate ids ignored), `editFollowUp` (in place),
`removeFollowUp`, `takeFollowUp` (for Send now) and `nextFollowUp` (the oldest,
to send when the turn ends).

```ts
queue = signal<readonly ChatQueuedFollowUp[]>([]);
onQueued(item: ChatQueuedFollowUp) { this.queue.update((q) => enqueueFollowUp(q, item)); }
onEdited(edit: ChatFollowUpEdit) { this.queue.update((q) => editFollowUp(q, edit)); }
onRemoved({ id }: ChatFollowUpRef) { this.queue.update((q) => removeFollowUp(q, id)); }
onSendNow({ id }: ChatFollowUpRef) {
  const { item, queue } = takeFollowUp(this.queue(), id);
  this.queue.set(queue);
  if (item) this.backend.sendNow(item);
}
```

`<cac-conversation-view>`'s `queuedFollowUp` input also accepts the list: it
then shows each queued message below the feed. `true` keeps the old
"Queued" status strip without a list.

### Steer, queue and delivery states

`[followUpCapabilities]` (`ChatFollowUpCapabilities`: `{ steer, queue,
interrupt }`) says what the host's CLI can do with a follow-up. Missing fields
default to `{ steer: false, queue: true, interrupt: stoppable }`, the behaviour
above. While a turn is pending:

- Enter (and Send) emits `(followUpSteer)` (`ChatFollowUpSteer {id, text,
attachments?}`) when `steer` is true, else `(followUpQueued)`;
- Tab (and the small Queue action next to Send) emits `(followUpQueued)`;
  with no turn pending or an empty draft, Tab moves focus as usual;
- Shift+Enter inserts a newline; Stop and Esc emit `(stopRequested)` when
  `interrupt` is true.

One line under the composer says what Enter does ("Enter: into the running
turn · Tab: after this turn" or "Enter: after this turn"); `[steerHint]` and
`[queueHint]` replace the text, an empty string hides it.

Each `ChatQueuedFollowUp` can carry `delivery` (`waiting`, `in-turn`,
`queued`, `sent`, `not-delivered`) and `reason`. The list shows the state per
item, announces changes in an `aria-live="polite"` region, and offers Send
again (`(followUpRetry) {id}`) and Remove for `not-delivered`. Items without
`delivery` render as before.

Hosts without a session runtime can let `FollowUpController`
(`coding-agent-chat/core`) keep the list: it merges queued follow-ups into the
next turn when the host calls `turnEnded()`, and tracks every delivery state.
See [docs/follow-up-delivery.md](../../docs/follow-up-delivery.md) for the
modes, keys, states, capabilities per CLI and the host wiring.

## Approval blocks and option questions

Two event kinds let the agent ask before it acts. Both render inside
`<cac-conversation-view>`, emit one typed answer per block and then turn
read-only. A host that replays a transcript sets the recorded `decision` /
`answer` on the event (or re-emits it with the same `id`) so a decided block
never asks again. The blocks are also exported as standalone components,
`<cac-approval-block>` and `<cac-option-question>`.

`approval.request` (`ApprovalRequestEvent`) carries `title`, a markdown
`summary`, `fields` (`{ id, label, value, editable?, multiline? }`) and
`risk` (`low` | `medium` | `high`). It renders Approve, Edit and Reject. Edit
turns the editable fields into labelled inputs; approving then reports only
the fields that changed. `(approvalDecided)` emits
`{ id, decision: 'approve' | 'reject', editedFields? }`.

`question.options` (`QuestionOptionsEvent`) carries a `question`, 2 to 6
`options` (`{ id, label, description?, recommended? }`, at most one counts as
recommended, extra options beyond six are dropped, see
`normalizeQuestionOptions`) and an optional free-text answer
(`allowFreeText`, `freeTextPlaceholder`). `(optionChosen)` emits
`{ id, optionId }` or `{ id, text }`. The options form a labelled group of
buttons; the recommended option says so in its accessible name. The older
`agent.needsInput` kind stays display-only for loop-guard transcripts.

## Participants, mentions and handovers

A conversation can name who speaks (0.8.0). `ChatParticipant` is
`{ id, name, handle?, role?, kind: 'person' | 'agent' | 'system', avatar? }`;
`avatar` is `{ initials, colorIndex: 1..8, imageUrl? }`. Without an avatar the
renderer shows a monogram from the name in a stable colour derived from the
id (`resolveParticipantAvatar`). Colour is never the only cue: the monogram
and the name always show, and the avatar is labelled `Avatar of <name>`.
Override the eight colours with `--cac-participant-1` … `--cac-participant-8`.

- **Authors.** Set `author` on a `MessageEvent` (any `ConversationEvent`
  accepts it) or on a `ChatMessage` / `ChatEvent`. The message header then
  shows avatar, name and the role in muted text, and consecutive messages of
  the same author share one header. Messages without `author` render the
  actor header as before.
- **Mentions.** `<cac-chat [mentionCandidates]>` takes
  `ChatMentionCandidate[]` (a participant plus an optional `disabledReason`).
  Typing `@` opens a list filtered by handle, name and role; ArrowUp/ArrowDown
  move, Enter or Tab inserts `@handle `, Esc closes. A disabled candidate
  shows `Unavailable: <reason>` and cannot be chosen. `(mentionInserted)`
  emits `{ participantId }` once per completed mention; a host that switches
  the recipient on a typed mention does so in this handler.
- **Recipient chip.** `[recipient]` (`ChatParticipant | null`) and
  `[recipientReason]` render `To @handle · reason` above the input whenever a
  recipient or mention candidates are set. Its menu lists the candidates and a
  `Studio chat` entry (label: `[studioChatLabel]`). `(recipientChanged)` emits
  `{ participantId }` (`null` for the Studio chat) once per change; choosing
  the current recipient or a disabled candidate emits nothing. Bind the new
  recipient back through `[recipient]`. The chip is also exported as
  `<cac-recipient-chip>`.
- **Handover.** `conversation.handover` (`ConversationHandoverEvent`:
  `{ from, to, reason, summary? }`) renders in `<cac-conversation-view>` as a
  full-width divider `@from handed over to @to: reason`; a markdown `summary`
  is collapsed behind a Summary toggle.

Which participant answers, who may be mentioned, and what a handover means
stay with the host; the library only renders and reports the choices.

## Second opinions

An `opinion.group` event (0.9.0, `OpinionGroupEvent`) shows two answers to
one question side by side, how they compare, and who decided:

```ts
{
  kind: 'opinion.group',
  question: string,
  opinions: [{
    author: ChatParticipant,
    text: string,                               // markdown
    status: 'running' | 'done' | 'failed',
    blind: boolean,
    verdict?: { position: string, optionId?: string, stance: 'yes' | 'no' | 'conditional' },
  }],
  outcome: 'pending' | 'agree' | 'dissent',
  decision?: { author: ChatParticipant, text: string },
}
```

- **Layout.** The answers sit side by side when the group is at least 720 px
  wide (`OPINION_GROUP_SIDE_BY_SIDE_MIN_WIDTH`) and stack below that. The
  group measures its own width, so a narrow chat pane stacks on a wide
  screen; before the first measurement it stacks. Each column has the author
  header of 0.8.0, `did not see the first answer` on a blind answer, and the
  verdict line (`Verdict: No · Merge after the backup (option b)`) under the
  answer.
- **Outcome.** A badge reads `Agree`, `Dissent` or `Pending` in words; the
  colour only reinforces it. The host decides the outcome; the renderer does
  not compare verdicts. A `decision` renders below the answers with its
  author and a `decides` label.
- **Streaming.** Re-emit the event with the same id and longer texts while
  the answers arrive (`status: 'running'`); both columns update in place.
  Two pending `MessageEvent`s with different ids stream the same way: each
  row updates where it is, so neither re-creates the other or moves the
  reader.
- The block is also exported as `<cac-opinion-group [event]>`; pure helpers
  `opinionGroupLayout`, `opinionOutcomeLabel`, `opinionVerdictLine` and
  friends live in `coding-agent-chat/core`.

Who gives the second opinion, who decides a dispute, and how verdicts are
compared stay with the host.

## Artifacts next to the chat

Prototypes, work apps and reports the chat produced show in an artifact panel
next to the conversation (`coding-agent-chat/artifacts`). The library shows
the list, the versions, the comparison and the click comments; **the host
renders the content** in its own frame (for example a sandboxed iframe) and
stores the artifacts. The panel never renders artifact HTML itself.

```ts
interface ChatArtifact {
  id: string;
  name: string;
  kind: 'app' | 'report' | 'prototype';
  owner: ChatParticipant;
  versions: { id: string; label: string; createdAt: string }[]; // oldest first
}
```

```html
<cac-artifact-workspace [artifactCount]="artifacts.length">
  <div cacWorkspaceConversation>
    <cac-conversation-view [events]="events" />
    <cac-chat #chat (submitMessage)="send($event)" />
  </div>
  <cac-artifact-panel
    cacWorkspaceArtifacts
    #panel
    [artifacts]="artifacts"
    [activeArtifact]="artifactId"
    [activeVersion]="versionId"
    [compareVersion]="compareId"
    [actions]="[{ id: 'docs', label: 'Take into docs' }, { id: 'wiki', label: 'Open in wiki' }]"
    [commentTarget]="chat"
    (artifactSelected)="artifactId = $event.artifactId"
    (versionSelected)="versionId = $event.versionId"
    (compareSelected)="compareId = $event.versionId"
    (actionInvoked)="runAction($event)"
    (commentRequested)="trackComment($event)"
  >
    <ng-template cacArtifactContent let-version let-artifact="artifact" let-slot="slot">
      <my-sandboxed-frame [artifact]="artifact" [version]="version" />
    </ng-template>
  </cac-artifact-panel>
</cac-artifact-workspace>
```

- **Selection.** `activeArtifact`, `activeVersion` and `compareVersion` are
  ids; null or an unknown id shows the first artifact and its newest
  version, without comparison. The panel also works without binding them: it
  keeps each choice locally until an input changes and reports it through
  `artifactSelected {artifactId}`, `versionSelected {artifactId, versionId}`
  and `compareSelected {artifactId, versionId | null}` (null: comparison
  off). Picking another artifact resets version and comparison; picking the
  compared version as the shown one swaps the two.
- **Compare.** The `Compare` toggle (disabled with one version) shows two
  content slots side by side, oldest left, with a second chip row
  `Compare with`; they stack when the panel is narrower than 520 px. Escape
  leaves the comparison.
- **Content.** The `cacArtifactContent` template is stamped once per shown
  version with the context `{ $implicit: version, artifact, version, slot }`
  (`slot` is `selected` or `compare`). Without a template the slot shows a
  placeholder.
- **Header actions.** `actions` (`ArtifactPanelAction`
  `{ id, label, title?, disabled? }`) render as buttons next to `Compare`;
  a click emits `actionInvoked {actionId, artifactId, versionId}`.
- **Click comments.** The host frame posts an element reference
  (`ArtifactElementRef` `{ dataRef?, selector?, label, artifactId?, versionId? }`);
  the host validates the posted data (`normalizeArtifactElementRef`) or
  passes it straight to `panel.insertComment(ref)`. The panel adds the line
  `Comment on <label>: ` to `commentTarget` and focuses it, and emits
  `commentRequested {artifactId, versionId, ref, text}`; the user finishes
  the sentence and sends it as the next message. `insertComment` returns
  false and does nothing for an invalid reference. `commentTarget` is any
  `ArtifactCommentTarget` (`insertDraftLine(line)`); `<cac-chat>` implements
  it with its public `insertDraftLine`, which appends the line on a new line
  of the draft.
- **Layout.** `<cac-artifact-workspace>` puts the conversation
  (`[cacWorkspaceConversation]`) and the panel (`[cacWorkspaceArtifacts]`)
  side by side; below 700 px of its own width they become the tabs
  `Conversation` and `Artifacts` (two-way `[(tab)]`, optional
  `artifactCount` badge). Both panes stay rendered, so drafts and frames
  survive a switch, and a click comment switches to the conversation tab.
- **Keyboard.** Arrow keys, Home and End move through the artifact list;
  the version and compare chips are radio groups (arrow keys choose); the
  workspace tabs follow the tab pattern.
- Pure helpers in `coding-agent-chat/core`: `resolveArtifactSelection`,
  `defaultCompareVersion`, `newestArtifactVersion`, `artifactKindLabel`,
  `artifactCommentLine`, `normalizeArtifactElementRef`, `appendDraftLine`,
  `artifactWorkspaceLayout`, `ARTIFACT_WORKSPACE_TABS_MAX_WIDTH`.

Where artifacts are stored, how their HTML is sandboxed, and what a header
action does stay with the host.

## Mermaid diagrams

A ` ```mermaid ` fence in any `<cac-markdown>` body renders as a diagram.
Mermaid is a dependency of the package but is loaded with a dynamic
`import('mermaid')` only when a rendered body contains a diagram, so bundlers
put it in lazy chunks. Until it has loaded, and whenever a diagram fails to
parse, the fence stays visible as its source. A rendered diagram is a
`role="img"` element labelled with its type (for example
"Mermaid flowchart diagram"), followed by a "Diagram source" disclosure.

Mermaid runs with `securityLevel: 'strict'`. Its colours come from the
`--studio-*` theme tokens: their current values seed Mermaid's theme
variables, and the SVG references the same CSS variables, so a light/dark
switch repaints it. Provide `CAC_MERMAID_LOADER` to load Mermaid from
elsewhere, or `() => Promise.resolve(null)` to keep diagrams as source.
Angular CLI hosts may see "not ESM" warnings for Mermaid's CommonJS
dependencies (`dayjs`, `cytoscape-*`, `fastdom`, `@braintree/sanitize-url`);
list them in `allowedCommonJsDependencies` to silence them.

## Model selector and technical blocks

`ChatCliOption.disabledReason` lists a CLI as unavailable: the option is
disabled, skipped by arrow keys, and shows the reason under its label. The
Markdown renderer fences unfenced CLI diffs and block-level HTML/SVG before
GFM parsing (`protectTechnicalMarkdown()`), so they render as highlighted
code instead of lists, rules, or escaped prose. Existing fences are untouched.

## Structured runtime projection

`projectConversation()` treats structured runtime telemetry as detail, not as
chat. Codex command clusters plus surrounding `item.*` frames become one
collapsed `workPhase` event with aggregate call, failure, and touched-file
counts. `file_change` lifecycles enrich that phase; an unmatched file update is
the exceptional `runtime.notice` fallback and links back to its raw range.
Lifecycle and reasoning frames with no user action stay Trace-only.

Codex `todo_list` and legacy TodoWrite snapshots both project to `plan.update`.
The event id is stable per source/run and only the newest full snapshot is
returned, so `<cac-plan-checklist>` updates one living checklist instead of
stacking rows. Hosts provide task context and transport; the library owns this
projection and rendering behavior.

## Composer context attachments

`<cac-chat>` can present host-owned context as removable chips above the textarea.
Each `ChatContextAttachment` contains only an `id`, display `label`, and optional
`hint`; the library does not resolve paths or inspect content. The host handles add
and remove requests and updates its signal:

```ts
import type { ChatContextAttachment } from 'coding-agent-chat/core';

readonly contextAttachments = signal<readonly ChatContextAttachment[]>([
  { id: 'api', label: 'api.md', hint: 'REST contract' },
]);

removeContextAttachment(id: string): void {
  this.contextAttachments.update((items) => items.filter((item) => item.id !== id));
}
```

```html
<cac-chat
  [contextAttachments]="contextAttachments()"
  (contextAttachmentRemoved)="removeContextAttachment($event)"
  (contextAttachmentAddRequested)="openContextPicker()"
/>
```

The add output deliberately does not open a library picker, and context attachments
are not copied into `ChatSubmitEvent`; the host already owns their state.

## Durable attachment contract

Pasted/dropped images leave the composer as `ChatDraftAttachment` objects. Before
archiving the message, persist each draft with `ChatAttachmentContract.persistDraft`
and store the returned `ChatStoredAttachmentRef` in `ChatMessage.attachments`.
The durable identity is the reference's project-relative path, SHA-256 content
hash, MIME type and byte length; `url` is optional display state and is never the
only archived locator.

The well-known layout is:

```text
<project>/.coding-agent-chat/conversations/<encoded-conversation-id>/attachments/<sha256>.<mime-extension>
```

Names are content-addressed, so retries are idempotent and the same conversation
and bytes always produce the same path. Conversation ids are percent-encoded as
one portable path segment. Node.js hosts and runners can use the included
durable storage adapter. Other hosts can implement the same three-operation
filesystem seam, keeping the core package usable in browsers and SSR without a
Node dependency:

```ts
import { NodeChatAttachmentStorage } from 'coding-agent-chat/node';
import {
  ChatAttachmentContract,
  type ChatDraftAttachment,
  type ChatMessage,
} from 'coding-agent-chat/core';

declare const projectRoot: string;
declare const conversationId: string;
declare const draft: ChatDraftAttachment;
declare const structuredLogger: { info(event: unknown): void };
declare function archive(message: ChatMessage): Promise<void>;

const attachments = new ChatAttachmentContract(new NodeChatAttachmentStorage(projectRoot), {
  log: (event) => structuredLogger.info(event),
});
const ref = await attachments.persistDraft(conversationId, draft);

const message: ChatMessage = {
  id: crypto.randomUUID(),
  role: 'user',
  text: 'See the pasted image.',
  timestamp: new Date().toISOString(),
  attachments: [ref],
};
await archive(message); // persist only after persistDraft has completed
```

After a restart, construct the contract with storage rooted at the same project.
`resolve(ref)` returns a discriminated result containing both canonical absolute
path and bytes. `absolutePath(ref)` and `bytes(ref)` are null-safe convenience
APIs for runner arguments and HTTP/media responses. Resolution validates the
reference, confines paths to the contract root, and verifies SHA-256 by default.

Rendering URLs are host-specific. The backend can resolve the ref, serve the
bytes through its authenticated media endpoint, and add that transient URL to
the in-memory ref passed to `<cac-chat>`; do not write the route URL in place of
`relativePath`.

### Existing archives

The public `ChatAttachmentRef` union still accepts the old `{ alt, url }` shape.
Call `migrate(conversationId, ref)` (or `migrateAll` for old string lists) while
loading/writing an archive:

- project-relative legacy paths such as `attachments/old.png` are read from the
  project root and copied to the contract path;
- legacy image data URLs are decoded and copied;
- missing files, traversal/absolute paths, remote URLs and expired `blob:` URLs
  become `ChatUnavailableAttachmentRef` tombstones with a reason and the old
  locator retained in `legacyUrl`.

This makes migration loss explicit while keeping every still-readable archived
attachment available.

## Host wiring

Optional seams (task-reference auto-linking, image lightbox) default to safe
no-ops. Light them up from your bootstrap providers:

```ts
provideCodingAgentChat({
  taskReferences: TaskReferenceNavigationService, // implements ChatTaskReferenceProvider
  mediaLightbox: MediaLightboxService, // implements ChatMediaLightbox
  historyWindow: {
    messageAgeDays: 7,
    loadMoreMessageCount: 1000,
  },
});
```

The `history` entry point adds two more optional seams, provided directly:
`PROJECT_CHAT_DATA_SOURCE` (the scroll/search/stats/turn transport behind
`<cac-project-chat-list>` — defaults to an empty history) and
`CHAT_HISTORY_CONFIRM` (guard prompt before loading an entire deep history —
defaults to auto-confirm).

## Keyboard containment for embedded hosts

`<cac-conversation-view>` and the conversation viewport inside `<cac-chat>`
own vertical keyboard navigation while they are focused. `ArrowUp` and
`ArrowDown` scroll by one fixed step; `PageUp` and `PageDown` scroll by one
viewport; `Home` and `End` move to the conversation boundaries. These handled
events are default-prevented and propagation stops at the conversation
viewport, including when it is already at a scroll boundary.

The `<cac-chat>` composer keeps native `ArrowUp`/`ArrowDown` editing semantics
(caret movement and any input-local history behavior) but still stops those
events from leaving the chat. Keyboard events whose target is outside a chat
surface are untouched. Embedding applications such as Agent Studio can
therefore keep board, tab, and list keyboard navigation on their ancestors
without a chat-specific workaround. This contract does not install wheel or
touch handlers and does not change pointer scrolling.

## History windowing

`<cac-project-chat-list>` owns long-history policy in the library. When stats
report more than 500 messages and any message is older than seven days relative
to the newest message, the old layer is omitted from the first request. Reaching
the top shows **Load 1,000 older messages**; each click extends the retained
window without silently crossing the 5,000-message maximum. Chats with 30 or
fewer messages always open in full, even when they span older days.

Override any threshold once at bootstrap:

```ts
provideCodingAgentChat({
  historyWindow: {
    messageCountThreshold: 750,
    messageAgeDays: 14,
    smallChatMessageCount: 40,
    loadMoreMessageCount: 500,
    maxWindowMessageCount: 3000,
    initialPageMessageCount: 100,
    pageMessageCount: 200,
    boundaryTriggerPx: 200,
    estimatedRowHeightPx: 120,
    virtualBufferRows: 50,
    jumpToStartConfirmMessageCount: 2000,
  },
});
```

Omitted properties keep
`DEFAULT_CHAT_HISTORY_WINDOW_CONFIG`; invalid non-positive values and a
small-chat threshold above the maximum are rejected during provider creation.
The same resolved object can be provided directly under
`CHAT_HISTORY_WINDOW_CONFIG`.

The data source's `stats()` result supplies `totalCount`, `oldestTs`, and
`newestTs` for the age decision. If stats are unavailable, the component falls
back to the configured initial tail page and progressive cursor loading. The
optional `historyWindowEvent` output emits stable
`history_window_initialized`, `history_window_extended`, and
`history_window_load_failed` events with counts and duration for host
instrumentation.

The reproducible measurements and rationale for these defaults live in
[`docs/history-window-benchmark.md`](../../docs/history-window-benchmark.md).

## CLI frame compatibility

Codex and Claude have different wire protocols. See the
[CLI frame compatibility matrix](../../docs/cli-frame-compatibility.md) for the
per-version deviations, typed `system.unknownFrame` host contract, versioned
fixture corpus, and CLI/library pinning rules.

## Model selector: the catalog contract

The composer's model selector (`<cac-model-selector>`, surfaced automatically by
`<cac-chat>` when the host provides a `ChatModelControl`) is **host-agnostic by
design**: it hardcodes no model ids and no reasoning-level lists. Everything it
shows comes from the catalog the host feeds in. Surfacing a brand-new model — say
`gpt-5.6` with an extra-high reasoning level — needs **zero library changes**;
the host just adds an entry to the catalog it already supplies.

A catalog is a list of `ChatModelOption` (from `coding-agent-chat/core`):

```ts
interface ChatModelOption {
  id: string; // the model id you pass back to your CLI
  label?: string; // display label; falls back to `id`
  isDefault?: boolean; // the CLI's default when no model is set
  available?: boolean; // `false` hides it from the picker
  thinkingLevels?: readonly string[]; // reasoning levels — empty ⇒ no level row
  defaultThinkingLevel?: string | null; // preselected level when this model is picked
}
```

To surface `gpt-5.6` with an extra-high level as the Codex default, the host
answers `modelCatalogRequested('codex')` with:

```ts
const control: ChatModelControl = {
  cliOptions: [{ id: 'codex', label: 'Codex', icon: '◆' }],
  cliType: 'codex',
  catalog: [
    {
      id: 'gpt-5.6',
      label: 'GPT-5.6',
      isDefault: true,
      thinkingLevels: ['low', 'medium', 'high', 'xhigh'],
      defaultThinkingLevel: 'xhigh',
    },
    // ...other Codex models
  ],
};
```

Behaviour that follows from the catalog alone:

- **Level pills** (including `xhigh` / "extra high") render from
  `thinkingLevels`. There is no per-model allow-list in the library — add a
  level to the array and it appears; drop it and it disappears.
- **No ghost entries.** A model shows up only while the catalog lists it. Remove
  `gpt-5.6` from the catalog and its pill is gone on the next
  `modelCatalogRequested` answer.
- **Readable fallback labels.** The trigger chip compacts known `claude-*` ids
  (`claude-sonnet-5` → "sonnet 5") and strips a `vendor/` prefix; any other id
  (e.g. `gpt-5.6`) passes through **unchanged** — a readable fallback, never a
  blank or crashing chip. In the picker each pill uses `label`, falling back to
  the raw `id` when a host hasn't supplied one yet.

The host owns discovery: it loads the catalog for the requested CLI in response
to `modelCatalogRequested` / `modelRefreshRequested`, and receives the user's
choice as an atomic `ChatModelSelection` (`{ cliType, model, thinkingLevel }`,
where `model === ''` means "CLI default") on `modelCommit`. See the
Conversation Lab (`projects/conversation-lab`) for a worked host example.

## Inline reference renderers

The conversation view exposes a **host-agnostic extension point** for turning
plain tokens inside message text — task keys (`AGT-1234`), ticket ids, URLs,
`@mentions` — into **live host components** (micro-cards, chips, links). The
library owns only the mechanics: it scans the rendered prose, matches each
registered pattern, and slots your component in place of the match. It never
learns what a reference _means_ — that stays with the host.

Register one or more matchers via the `INLINE_REFERENCE_RENDERERS` token (or the
`inlineReferences` option of `provideCodingAgentChat`). Each matcher is:

```ts
interface InlineReferenceMatcher {
  id: string; // stable id; also the precedence tiebreaker
  pattern: RegExp; // whole-match becomes the slot (cloned; safe to share)
  component: Type<unknown>; // standalone host component slotted per match
  inputs?: (match) => Record<string, unknown>; // defaults to { token, match }
}
```

```ts
import { INLINE_REFERENCE_RENDERERS } from 'coding-agent-chat/markdown';

bootstrapApplication(AppComponent, {
  providers: [
    provideCodingAgentChat({
      inlineReferences: [
        { id: 'task', pattern: /\b[A-Z]{2,}-\d+\b/g, component: TaskMicroCardComponent },
        { id: 'url', pattern: /https?:\/\/\S+/g, component: UrlChipComponent },
      ],
    }),
    // …or provide the token directly:
    // { provide: INLINE_REFERENCE_RENDERERS, useValue: [ …matchers… ] },
  ],
});
```

The slotted component receives the match through inputs. By default it is fed
`token` (the matched string) and `match` (`{ matcherId, token, groups }`, where
`groups` are the pattern's named capture groups); declare whichever inputs you
need — a component with just a `token` input works with zero wiring:

```ts
@Component({
  selector: 'task-micro-card',
  standalone: true,
  template: `<a class="ref-card" (click)="open(token())">{{ token() }}</a>`,
})
export class TaskMicroCardComponent {
  readonly token = input<string>('');
  readonly match = input<InlineReferenceMatch | null>(null);
  // …fetch + render the live card for token()
}
```

Contract guarantees:

- **Markdown-safe.** Matches inside fenced code blocks, inline code and links
  are left as plain text — only prose is rewritten.
- **Zero cost by default.** With no matchers registered, message text renders
  exactly as before; the extension point is fully inert for other hosts.
- **Precedence.** Matchers are tried in registration order. The earliest match
  in reading order wins; when two matchers claim the same span, the one listed
  first wins.
- **Multiple matchers.** Register as many as you like — task keys _and_ ticket
  ids _and_ URLs — each mapped to its own component.

This composes with the task-reference auto-linker (`CHAT_TASK_REFERENCE_PROVIDER`),
which remains a separate, anchor-based seam; inline renderers skip existing
links, so the two never fight over the same token.

## Theme

An optional drop-in stylesheet with the studio look ships with the package:

```scss
@import 'coding-agent-chat/theme/cac-theme.css';
```

Dark by default; light theme via `data-studio-theme="light"` on a parent.

## Agent Orchestrator ecosystem

`coding-agent-chat` is the conversation-rendering layer of the
[agent-orc](https://github.com/agent-orc) stack, and is usable on its own — any
Angular host with an event stream can render it.
[agent-studio](https://github.com/agent-orc/agent-studio) is the orchestrator on
top, [runner](https://github.com/agent-orc/runner) is the .NET process/protocol
layer that produces the stream,
[token-economy](https://github.com/agent-orc/token-economy) accounts for token
cost, and [quality-studio](https://github.com/agent-orc/quality-studio) gates the
resulting changes. More on the
[Agent Orchestrator website](https://agent-orchestrator.dev/).

## Contributing

Issues and pull requests are welcome — see
[CONTRIBUTING.md](https://github.com/agent-orc/chat/blob/main/CONTRIBUTING.md).
Report vulnerabilities through the private process in
[SECURITY.md](https://github.com/agent-orc/chat/blob/main/SECURITY.md), not
through a public issue.

## License

[Apache-2.0](../../LICENSE) © 2026 Robert Mischke.
