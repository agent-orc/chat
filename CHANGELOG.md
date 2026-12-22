# Changelog

All notable changes to **coding-agent-chat** are documented here. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
adheres to [Semantic Versioning](https://semver.org/). Releases are cut by
pushing a `v<version>` tag (`scripts/release.sh <version>`), which the
`release` workflow builds and publishes to npm. The latest published version is
[0.10.0](https://www.npmjs.com/package/coding-agent-chat/v/0.10.0).

## [Unreleased]

### Changed

- The public website covers 0.6.0 to 0.10.0: live samples for artifacts next
  to the chat and for follow-ups during a running turn (both reuse the
  Conversation Lab fixtures and hosts), overview cards for participants,
  second opinions, approvals and option questions, mermaid diagrams and first
  text per turn, an `artifacts` tab in the entry point samples, and corrected
  counts (31 event kinds, 8 entry points; the spec counts are removed).

## [0.10.0] - 2026-12-19

### Added

- First output and first text per turn: `TurnMetadataBinding` gains
  `firstOutputMs` and `firstTextMs` (milliseconds after the start of the run),
  `TurnMetadataBindingCapabilities` the optional flag `firstOutput`, and the
  nested `TurnMetadata.durations` the same two facts as the fields
  `durations.firstOutputMs` and `durations.firstTextMs`.
- The turn metadata line shows `First text 1.6 s` after the duration when the
  capability is on and the value exists (`First output` when the turn produced
  no text); the tooltip carries both values. Capability objects without
  `firstOutput` keep it hidden, and `enabled` / `fields` still opt out.
- Conversation Lab scenario `First text per turn`.
- Artifacts next to the chat: new entry point `coding-agent-chat/artifacts`
  (also re-exported from `coding-agent-chat`) with `<cac-artifact-panel>`. It
  lists artifacts (`ChatArtifact` `{ id, name, kind, owner, versions }`,
  `kind` `app | report | prototype`, versions `{ id, label, createdAt }`
  oldest first) with kind, owner and version count, version chips, a
  `Compare` toggle with two content slots side by side (stacked below 520 px
  of panel width), and host header actions (`ArtifactPanelAction`, output
  `actionInvoked`). Inputs `artifacts`, `activeArtifact`, `activeVersion`,
  `compareVersion`; outputs `artifactSelected`, `versionSelected`,
  `compareSelected` (`versionId: null` turns comparison off). The panel
  never renders artifact HTML: the host fills the `cacArtifactContent`
  template, stamped once per shown version with
  `{ $implicit: version, artifact, version, slot }`.
- Click comments: the host passes an element reference posted by its frame
  (`ArtifactElementRef` `{ dataRef?, selector?, label, artifactId?, versionId? }`)
  to `insertComment(ref)`; the panel adds `Comment on <label>: ` to its
  `commentTarget`, focuses it, and emits `commentRequested`. `<cac-chat>`
  gains the public method `insertDraftLine(line)`, which appends a line to
  the draft and focuses the input, and serves as the target.
- `<cac-artifact-workspace>` puts the conversation and the panel side by
  side and turns them into the tabs `Conversation` and `Artifacts` below
  700 px of its own width; a click comment switches back to the
  conversation. Keyboard: arrow keys move through the list, the version
  chips are radio groups, Escape leaves the comparison.
- Pure helpers in `coding-agent-chat/core`: `resolveArtifactSelection`,
  `defaultCompareVersion`, `newestArtifactVersion`, `artifactKindLabel`,
  `artifactCommentLine`, `normalizeArtifactElementRef`, `appendDraftLine`,
  `artifactWorkspaceLayout`, `ARTIFACT_WORKSPACE_TABS_MAX_WIDTH`.
- Conversation Lab scenario `Artifacts next to the chat` with a fake host
  frame (static pages in `<iframe sandbox="allow-scripts">` that post the
  clicked element).

## [0.9.0] - 2026-12-19

### Added

- Event kind `opinion.group` (`OpinionGroupEvent`
  `{ question, opinions, outcome, decision? }`), rendered by
  `<cac-conversation-view>` and exported as `<cac-opinion-group>`. Each
  opinion is `{ author, text, status, blind, verdict? }` with `status`
  `running | done | failed` and `verdict` `{ position, optionId?, stance }`
  (`yes | no | conditional`); `outcome` is `pending | agree | dissent`;
  `decision` is `{ author, text }`.
- Opinion layout: the answers sit side by side from 720 px of group width and
  stack below it; each column has the 0.8.0 author header, a blind answer
  reads `did not see the first answer`, and the verdict line shows under each
  answer.
- Outcome badge `Agree`, `Dissent` or `Pending` in words, not colour alone;
  a decision renders below the answers with its author and a `decides`
  label.
- Parallel streaming: an opinion group re-emitted with the same id updates
  both columns in place, and two pending messages stream independently
  without re-creating each other's rows.
- Pure helpers in `coding-agent-chat/core`: `opinionGroupLayout`,
  `OPINION_GROUP_SIDE_BY_SIDE_MIN_WIDTH`, `opinionOutcomeLabel`,
  `opinionStanceLabel`, `opinionStatusLabel`, `opinionVerdictLine`,
  `opinionGroupRunning`.
- Conversation Lab scenario `Second opinion`.

## [0.8.0] - 2026-12-16

Not published to npm on its own; these changes ship in 0.9.0.

### Added

- Conversation participants: `ChatParticipant`
  (`{ id, name, handle?, role?, kind, avatar? }`, avatar
  `{ initials, colorIndex 1..8, imageUrl? }`) and an optional `author` on
  `ConversationEvent` (shown on message rows), `ChatMessage` and `ChatEvent`.
  Message headers show the avatar (a monogram in a categorical colour when no
  picture is set), the name, and the role in muted text; consecutive messages
  of the same author share one header. Messages without `author` render the
  actor or role label as before. New shared `<cac-participant-avatar>` and
  helpers `resolveParticipantAvatar`, `participantInitials`,
  `participantColorIndex`, `participantMention`, `sameParticipant`.
- `@` mentions in `<cac-chat>`: new `mentionCandidates` input
  (`ChatMentionCandidate[]`, optional `disabledReason`). Typing `@` opens a
  list filtered by handle, name and role; arrow keys, Enter/Tab and Esc work;
  a disabled candidate shows its reason and cannot be chosen. New output
  `mentionInserted {participantId}`. Pure helpers `findMentionQuery`,
  `filterMentionCandidates`, `insertMention` in `coding-agent-chat/core`.
- Recipient chip above the composer input: inputs `recipient`,
  `recipientReason` and `studioChatLabel`; it reads `To @handle · reason`, and
  its menu lists the candidates and a `Studio chat` entry. New output
  `recipientChanged {participantId | null}`, emitted once per change. Also
  exported as `<cac-recipient-chip>`.
- Event kind `conversation.handover` (`ConversationHandoverEvent`
  `{ from, to, reason, summary? }`), rendered by `<cac-conversation-view>` as
  a full-width divider `@from handed over to @to: reason` with a collapsible
  summary.
- Screen-reader labels for the avatar, the recipient chip and menu, the
  mention list (`aria-activedescendant`) and the handover divider.

## [0.7.0] - 2026-12-16

### Added

- Follow-up delivery in `<cac-chat>`: new `followUpCapabilities` input
  (`ChatFollowUpCapabilities` `{ steer, queue, interrupt }`, defaults
  `{ steer: false, queue: true, interrupt: stoppable }`). While a turn is
  pending, Enter emits the new `followUpSteer {id, text, attachments?}` when
  `steer` is true and `followUpQueued` otherwise; Tab and a small Queue action
  next to Send emit `followUpQueued`. Stop follows `interrupt`.
- A one-line key hint under the composer while a turn runs; new `steerHint`
  and `queueHint` inputs replace the text (an empty string hides it).
- `ChatQueuedFollowUp.delivery` (`waiting`, `in-turn`, `queued`, `sent`,
  `not-delivered`) and `reason`. The list shows the state per item, announces
  changes in an `aria-live="polite"` region, and offers Send again (new
  `followUpRetry {id}` output) and Remove for not-delivered items.
- `FollowUpController` in `coding-agent-chat/core`: a pure controller that
  keeps the follow-up list for hosts without a session runtime, merges queued
  follow-ups into the next turn on `turnEnded()` (separator line
  `FOLLOW_UP_MERGE_SEPARATOR`), and tracks steer, sent and not-delivered
  states. New helpers `resolveFollowUpCapabilities`, `canQueueFollowUp`,
  `followUpDelivery` and `setFollowUpDelivery`; the 0.6.0 queue helpers stay.
- Conversation Lab scenario "Steer and queue while a turn runs" with a
  simulated host, and `docs/follow-up-delivery.md`.

### Changed

- With `allowInputWhilePending`, Tab during a pending turn now queues the draft
  instead of moving focus, and the key hint line is shown. Hosts that set no
  new input otherwise behave as in 0.6.0.

### Removed

- Gemini CLI frame inspection, projection, and fixtures. Raw frames with
  `cli: 'gemini'` are no longer classified as known frames.

## [0.6.0] - 2026-12-13

### Added

- Queued follow-ups in `<cac-chat>`: `allowInputWhilePending` keeps the draft
  usable during a pending reply and turns submit into `followUpQueued`
  (`ChatQueuedFollowUp`). The host passes its queue back through
  `queuedFollowUps`; each item renders with Send now, Edit (inline, Enter
  saves, Esc cancels) and Remove and emits `followUpSendNow {id}`,
  `followUpEdited {id, text}` or `followUpRemoved {id}`. New `queueLabel`
  input. Pure queue helpers in `coding-agent-chat/core`: `enqueueFollowUp`,
  `editFollowUp`, `removeFollowUp`, `takeFollowUp`, `nextFollowUp`,
  `createFollowUpId`.
- `<cac-conversation-view>` `queuedFollowUp` accepts a `ChatQueuedFollowUp[]`
  and lists the queued messages below the feed; `true` keeps working as before.
- `approval.request` event kind (`ApprovalRequestEvent`: title, markdown
  summary, fields, risk level, optional recorded decision) rendered by the new
  `<cac-approval-block>` with Approve, Edit and Reject. The conversation view
  emits `approvalDecided {id, decision: 'approve' | 'reject', editedFields?}`
  once per block; a decided block is read-only.
- `question.options` event kind (`QuestionOptionsEvent`: question, 2 to 6
  options with one optional recommended, optional free text, optional recorded
  answer) rendered by the new `<cac-option-question>`. The conversation view
  emits `optionChosen {id, optionId?, text?}` once and then shows the choice.
  `normalizeQuestionOptions`, `QUESTION_OPTIONS_MIN` and `QUESTION_OPTIONS_MAX`
  in `coding-agent-chat/core`.
- Mermaid diagrams in `<cac-markdown>`: ` ```mermaid ` fences render as
  diagrams, with Mermaid loaded lazily (dynamic import) only when a body
  contains one, `securityLevel: 'strict'`, colours from the `--studio-*` theme
  tokens, and the source as fallback and in a "Diagram source" disclosure.
  `CAC_MERMAID_LOADER` lets hosts replace or disable the loader;
  `renderMermaidBlocks` and `mermaidThemeVariables` are exported.
- Conversation Lab scenario "Approval, option question + mermaid".

### Changed

- `mermaid` (`^11.17.2`) is a new runtime dependency of the package. It is only
  fetched by the browser when a diagram is shown.
- Approval and question events re-emitted with the same id update their row
  in place, like live tool steps and streaming messages.
- Mermaid fences always use the plain code shape (no line-number gutter), so
  their text stays the diagram source.

## [0.5.1] - 2026-12-13

### Added

- `<cac-chat>` Stop action: new `stoppable` and `stopLabel` inputs and a
  `stopRequested` output. While `pending && stoppable`, the Send button becomes
  Stop (accessible name "Stop reply") and Esc in the composer requests a stop.
- Live tool steps in `<cac-conversation-view>`: `ToolBurstEvent.status`
  (`running` / `done` / `failed`). A `toolBurst` or message event re-emitted
  with the same id updates its row in place. After the turn, consecutive
  finished steps fold into one expandable summary row (`3 steps · 11.2 s`);
  each step keeps its `collapsedByDefault` behaviour.
- Streaming replies: `MessageEvent.pending` marks a reply whose body grows in
  place; both chat surfaces mark it `aria-busy` and keep stick-to-bottom.
- Flat turn metadata binding: `metadata` (`TurnMetadataBinding`) and
  `metadataCapabilities` on `MessageEvent` and `ChatMessage`, plus
  `turnMetadataFromBinding`, `resolveTurnMetadata`, `turnMetadataSourceChips`,
  and `summarizeTurnMetadataSources`. New field `durations.queueMs` renders as a
  Queue chip. This is the shape the Agent Studio orchestrator chat adapter emits.
- `ChatCliOption.disabledReason`: a listed but unavailable CLI is disabled,
  skipped by arrow keys, and shows its reason (upstreamed from the Studio's
  install-time model-selector patch, including its balanced option grids and
  faded model-list scroll).
- `protectTechnicalMarkdown()` in `coding-agent-chat/markdown`: unfenced CLI
  diffs and block-level HTML/SVG are fenced before GFM parsing and render as
  highlighted `diff` / `html` code (upstreamed from the Studio's technical-blocks
  patch).

### Changed

- Conversation message rows are keyed by their first message id instead of
  their position, so rows inserted or folded above do not re-create them.

### Notes

- Version 0.5.0 was already published on 2026-09-27 without these features;
  this release ships them as 0.5.1. Hosts gating on `>= 0.5.0` keep working.

## [0.5.0] - 2026-09-27

### Added

- Typed, optional per-turn provider, model, mode, effort, token, cost, timing,
  session, thread, and execution-host metadata for both conversation surfaces.
  Hosts declare reportable fields per mode; the UI filters absent or unsupported
  facts, shows an accessible turn line and session summary, and supports a
  library opt-out plus a per-user toggle input. The Conversation Lab includes
  full and partial metadata examples.

- A versioned Codex/Claude/Gemini frame compatibility corpus, documented
  deviation matrix, capture-backed rendering regression tier, and Conversation
  Lab replays now make CLI protocol differences explicit.
- Raw protocol drift now emits the public typed `system.unknownFrame` event
  with frame kind, CLI, exact CLI version, transport, and Trace range; the
  stock renderer surfaces it as a distinct warning row.
- The next library release adds `workPhase` and `runtime.notice` conversation
  kinds. Structured Codex command bursts now absorb surrounding `item.*`
  lifecycle frames, aggregate calls/failures/files in one collapsed phase, and
  retain raw frame evidence in Trace.
- Codex `todo_list` snapshots now project to one stable per-run
  `plan.update` entry rendered by the live checklist component.
- Consecutive non-terminal `supervisor.wait` events now render as one compact,
  default-collapsed group with quiet/resumed counts, longest-silence budget
  context, a time range, and full per-event disclosure. Watchdog kills and
  timeouts remain separate high-signal alert rows.

### Fixed

- Typed code, diff, JSON, and HTML-file payloads in the conversation view now
  reuse the Markdown syntax highlighter, including line-level addition,
  deletion, and hunk-header styling for visual diffs.
- Codex `file_change` started/completed metadata no longer renders as standalone
  rows; paired frames enrich their owning work phase, orphan frames degrade to
  one compact trace-backed notice, and no-action runtime frames stay trace-only.
- Focused conversation viewports now contain vertical navigation keys so they
  scroll only the chat, while composer arrows retain native editing behavior;
  embedding hosts no longer receive those handled key events.

## [0.4.1] - 2026-08-10

### Changed

- The local release preflight now builds the library before running the same
  all-project Angular spec suite as the release workflow, preventing stale
  `dist/` entry points from reaching a tag.

### Fixed

- Tooltip directive specs now perform initial change detection explicitly and
  start with clean singleton DOM, avoiding a suite-load scheduling failure.

## [0.4.0] - 2026-08-08

### Added

- `<cac-chat>` now accepts host-owned `contextAttachments` and emits add/remove
  requests for its context chip row without interpreting paths or content.
- The public website demonstrates functional context attachment add/remove state.
- Capture-backed, opt-in `MachineBound` rendering fixtures now cover Claude,
  Codex, and Gemini across source, git diff, HTML files, Markdown, image
  references, JSON, logs, long lines, mixed turns, tables, Mermaid, and ANSI.

### Changed

- Composer Send and image attachment actions now live in the always-visible
  footer, with Send as the final right-aligned action.

### Fixed

- Codex JSONL agent messages now project renderer-safe typed content payloads,
  and raw source, diff, HTML, JSON, and log bodies bypass Markdown parsing.

## [0.3.2] - 2026-07-24

### Fixed

- Structured short answers remain fully visible, while messages over 40 source
  lines or 3000 characters collapse behind a per-message control whose expanded
  state survives component remounts for the browser session.

## [0.3.1] - 2026-07-24

### Fixed

- Conversation auto-follow releases when the user scrolls up and only
  re-engages at the bottom; jump-to-latest works again and composer input no
  longer fights the scroll position (stick-to-bottom rewrite).

## [0.3.0] - 2026-07-24

### Added

- Composer context is now a first-class input on the conversation view, so hosts can bind and restore it without side channels.
- Attachment contract: durable storage plus resolvable references for pasted images.

- Conversation Lab now includes a dedicated immutable turn-provenance fixture
  for dark, light, narrow, copy-action, and technical-detail checks.

### Fixed

- Normal `<cac-conversation-view>` messages now render every coalesced item and
  every Markdown/code line in full. Message bodies no longer clamp, expose
  expand/show-more controls, or create nested code-block scrolling.
- The turn-details popover now has stable accessible relationships, closes on
  Escape, and restores focus to its trigger.
- Built release identity now reports the package version consistently, and the
  release stamper enforces that version alongside tag/commit/timestamp.

## [0.2.1] - 2026-07-17

### Added

- `<cac-chat>` now keeps normal conversation turns fully visible while exposing
  compact immutable turn provenance and a separate details popover for
  technical metadata when the host supplies it.

### Fixed

- Remove recognized timestamp, speaker, supervisor, routing, status, and
  protocol envelopes from assistant text before it reaches the conversation
  renderer, while preserving legitimate prose and fenced code.
- Apply the same normalization to projected live output and replayed turns,
  retain stripped source frames as structured diagnostics, and avoid
  resurrecting envelope-only streaming frames through fallback text.
- Chat component tests now compile under the Angular unit-test builder by
  avoiding an untyped `querySelectorAll<T>()` call in the spec.

## [0.2.0] - 2026-07-10

### Added

- **Inline reference renderers — a host-provided extension point.** The
  conversation view (and every `<cac-markdown>` surface) can now slot live host
  components in place of matched tokens in message prose — task keys, ticket
  ids, URLs, `@mentions`. Hosts register matchers through the new
  `INLINE_REFERENCE_RENDERERS` token, or the `inlineReferences` option of
  `provideCodingAgentChat`. The library stays host-agnostic: it owns only the
  matching + slotting, never what a reference means.
  - Markdown-safe: matches inside fenced code blocks, inline code and links are
    left as plain text.
  - Multiple matchers per host, resolved in registration (precedence) order.
  - Named capture groups from the pattern are handed to the slotted component
    alongside the matched token.
  - New pure helpers `findInlineReferenceMatches` / `injectInlineReferenceMarkers`
    exported from `coding-agent-chat/markdown`.

### Unchanged

- **Zero behaviour change and zero cost when no renderer is registered** — the
  extension point is fully inert by default, so existing hosts render message
  text exactly as before.

## 0.1.0

Internal bootstrap — never published to npm; 0.2.0 was the first release.

- Initial bootstrap of the publishable Angular library carved out of the
  Agent Studio frontend: `<cac-conversation-view>`, `<cac-chat>`,
  `<cac-markdown>`, `<cac-project-chat-list>`, the `core` wire contract, the
  studio theme, and the `provideCodingAgentChat()` host-wiring helper.

[unreleased]: https://github.com/agent-orc/chat/compare/v0.4.1...HEAD
[0.4.1]: https://github.com/agent-orc/chat/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/agent-orc/chat/compare/v0.3.2...v0.4.0
[0.3.2]: https://github.com/agent-orc/chat/releases/tag/v0.3.2
[0.3.1]: https://github.com/agent-orc/chat/releases/tag/v0.3.1
[0.3.0]: https://github.com/agent-orc/chat/releases/tag/v0.3.0
[0.2.1]: https://www.npmjs.com/package/coding-agent-chat/v/0.2.1
[0.2.0]: https://www.npmjs.com/package/coding-agent-chat/v/0.2.0
