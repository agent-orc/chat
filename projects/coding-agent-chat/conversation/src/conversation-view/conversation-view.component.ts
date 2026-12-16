import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';

import { highlightPayload, MarkdownViewComponent } from 'coding-agent-chat/markdown';
import { ToolBurstChipComponent } from '../tool-burst-chip/tool-burst-chip.component';
import { ConversationSessionCardComponent } from '../conversation-session-card/conversation-session-card.component';
import { PixelProgressComponent } from '../pixel-progress/pixel-progress.component';
import { PlanChecklistComponent } from '../plan-checklist/plan-checklist.component';
import {
  ApprovalBlockComponent,
  type ApprovalDecidedEvent,
} from '../approval-block/approval-block.component';
import {
  OptionQuestionComponent,
  type OptionChosenEvent,
} from '../option-question/option-question.component';
import { OpinionGroupComponent } from '../opinion-group/opinion-group.component';
import {
  ArrowKeyScrollDirective,
  isMessageCollapsible,
  MarkdownImageLightboxDirective,
  ModelLevelIndicatorComponent,
  ParticipantAvatarComponent,
  persistExpandedMessageIds,
  readExpandedMessageIds,
  StickToBottomDirective,
  CHAT_TURN_METADATA_OPTIONS,
  TurnMetadataLineComponent,
  TooltipDirective,
  type StructuredTooltip,
} from 'coding-agent-chat/shared';
import {
  participantMention,
  parseRateLimit,
  sameParticipant,
  summarizeTurnMetadataSources,
  turnMetadataSourceChips,
  turnMetadataSummaryLabel,
  type ApprovalDecision,
  type ChatParticipant,
  type ChatQueuedFollowUp,
  type MessageContentPayload,
  type QuestionAnswer,
  type SessionCardData,
  type TurnMetadataOptions,
  type TurnMetadataChip,
} from 'coding-agent-chat/core';
import type {
  AgentNeedsInputEvent,
  ApprovalRequestEvent,
  ArtifactImageEvent,
  ConversationEvent,
  ConversationEventSeverity,
  ConversationHandoverEvent,
  FeedbackQueuedEvent,
  MessageEvent,
  MetricTokenEvent,
  OpinionGroupEvent,
  OrchestratorDecisionEvent,
  PlanUpdateEvent,
  QuestionOptionsEvent,
  RawLineRange,
  RunMarkerEvent,
  RuntimeNoticeEvent,
  SupervisorWaitEvent,
  SystemCaptureFailEvent,
  SystemParserWarningEvent,
  SystemSchemaDriftEvent,
  SystemStatusEvent,
  SystemUnknownFrameEvent,
  TaskMarkerEvent,
  ToolBurstEvent,
  ToolOutputHit,
  TraceLinkEvent,
  WorkPhaseEvent,
} from 'coding-agent-chat/core';

interface MessageGroupItem {
  id: string;
  timestamp: string;
  body: string;
  content: readonly MessageContentPayload[];
  target?: string;
  attachments?: readonly string[];
  severity?: ConversationEventSeverity;
  metadataChips?: readonly TurnMetadataChip[];
  /** True only for transcript-sized non-user messages. */
  collapsible: boolean;
  /** True while the reply is still streaming in (`MessageEvent.pending`). */
  streaming: boolean;
}

interface SessionMeta {
  /** Short form (8 chars) displayed in the chip. */
  sessionIdShort?: string;
  /** Full form used in the tooltip and as the data attribute for tests. */
  sessionIdFull?: string;
  /** ISO timestamp of the captured `Session init` line, if any. */
  sessionInitAt?: string;
  /** Captured `● Rate limit ...` line text, kept verbatim for the tooltip. */
  rateLimitText?: string;
}

interface MessageGroupRow {
  kind: 'messageGroup';
  id: string;
  actor: MessageEvent['kind'];
  firstTs: string;
  lastTs: string;
  items: MessageGroupItem[];
  meta: SessionMeta;
  /**
   * Generating model for this group's outputs, when attributable in-band
   * (per-run `[taskboard] Started ... model=` marker). A model switch closes
   * the open group so every bubble is model-uniform; `null` when the log does
   * not name a model (user turns, orchestrator decisions, aspect reviews).
   */
  model: string | null;
  /** Thinking level of the run (`thinkingLevel=` on the same marker), if named. */
  thinking: string | null;
  /**
   * Participant who wrote the group's messages (`MessageEvent.author`), or
   * null for legacy messages, which keep the actor header. A different
   * author closes the group, so every bubble has one author.
   */
  author: ChatParticipant | null;
  /**
   * True when this group's actor differs from the previous role-bearing row,
   * so the actor header should be shown. Consecutive same-actor groups (a tool
   * burst between two agent turns preserves the role) suppress the repeated
   * header and read as one continuous thread.
   */
  showHeader: boolean;
}

interface SessionMetaRow {
  kind: 'sessionMeta';
  id: string;
  data: SessionCardData;
}

interface SupervisorWaitGroupRow {
  kind: 'supervisorWaitGroup';
  id: string;
  firstTs: string;
  lastTs: string;
  items: SupervisorWaitEvent[];
  quietCount: number;
  resumedCount: number;
  longestQuietSeconds: number;
  /** Known watchdog silence budget; absent when legacy events do not name it. */
  budgetSeconds?: number;
}

/**
 * Consecutive finished live steps of an ended turn, folded into one summary
 * row ("3 steps · 11.2 s"). Expanding it shows the individual burst chips,
 * which keep their own `collapsedByDefault` semantics.
 */
interface ToolBurstGroupRow {
  kind: 'toolBurstGroup';
  id: string;
  items: ToolBurstEvent[];
  durationMs: number;
  failedSteps: number;
}

type RenderRow =
  | MessageGroupRow
  | SessionMetaRow
  | ToolBurstGroupRow
  | { kind: 'toolBurst'; id: string; event: ToolBurstEvent }
  | { kind: 'workPhase'; id: string; event: WorkPhaseEvent }
  | { kind: 'planUpdate'; id: string; event: PlanUpdateEvent }
  | { kind: 'runtimeNotice'; id: string; event: RuntimeNoticeEvent }
  | { kind: 'runMarker'; id: string; event: RunMarkerEvent }
  | { kind: 'taskMarker'; id: string; event: TaskMarkerEvent }
  | { kind: 'decision'; id: string; event: OrchestratorDecisionEvent }
  | SupervisorWaitGroupRow
  | { kind: 'supervisorWait'; id: string; event: SupervisorWaitEvent }
  | { kind: 'needsInput'; id: string; event: AgentNeedsInputEvent }
  | { kind: 'approval'; id: string; event: ApprovalRequestEvent }
  | { kind: 'question'; id: string; event: QuestionOptionsEvent }
  | { kind: 'handover'; id: string; event: ConversationHandoverEvent }
  | { kind: 'opinionGroup'; id: string; event: OpinionGroupEvent }
  | { kind: 'captureFail'; id: string; event: SystemCaptureFailEvent }
  | { kind: 'parserWarning'; id: string; event: SystemParserWarningEvent }
  | { kind: 'systemStatus'; id: string; event: SystemStatusEvent }
  | { kind: 'unknownFrame'; id: string; event: SystemUnknownFrameEvent }
  | { kind: 'schemaDrift'; id: string; event: SystemSchemaDriftEvent }
  | { kind: 'feedbackQueued'; id: string; event: FeedbackQueuedEvent }
  | { kind: 'image'; id: string; event: ArtifactImageEvent }
  | { kind: 'tokenMetric'; id: string; event: MetricTokenEvent }
  | { kind: 'traceLink'; id: string; event: TraceLinkEvent };

/** Glyph + leading verb for the compact `feedback.queued` marker, keyed by composer mode. */
const FEEDBACK_MODE_META: Record<FeedbackQueuedEvent['mode'], { glyph: string; verb: string }> = {
  ask: { glyph: '💬', verb: 'asked' },
  defer: { glyph: '🕒', verb: 'deferred' },
  promote: { glyph: '⤴', verb: 'promoted' },
};

const MESSAGE_KINDS = new Set<MessageEvent['kind']>([
  'message.user',
  'message.taskAgent',
  'message.orchestrator',
  'message.supervisor',
  'message.supportingAgent',
]);

const SESSION_INIT_RE = /^\s*●?\s*Session init\s+([0-9a-fA-F][\w-]+)/i;
const RATE_LIMIT_RE = /^\s*●?\s*Rate limit\b/i;
// `Session task_started <id>` and `Session task_notification <id> <payload>`
// arrive as plain agent text. The first capture is the session uuid; the rest
// is the payload the operator actually wants to read.
const SESSION_TASK_RE =
  /^\s*●?\s*Session\s+task_(?:started|notification)\s+([0-9a-fA-F][\w-]+)\s*([\s\S]*)$/i;

function isMessageKind(kind: ConversationEvent['kind']): kind is MessageEvent['kind'] {
  return MESSAGE_KINDS.has(kind as MessageEvent['kind']);
}

/**
 * Kinds a host may re-emit under the same id to update a row in place: live
 * steps, streaming replies, opinion groups whose answers stream, and
 * interactive blocks re-emitted with their recorded decision or answer.
 */
function isLiveUpdatable(event: ConversationEvent): boolean {
  return (
    event.kind === 'toolBurst' ||
    event.kind === 'approval.request' ||
    event.kind === 'question.options' ||
    event.kind === 'opinion.group' ||
    isMessageKind(event.kind)
  );
}

/** Summary label of a folded step run, e.g. `3 steps · 11.2 s`. */
export function toolBurstGroupLabel(steps: number, durationMs: number, failed: number): string {
  const parts = [`${steps} ${steps === 1 ? 'step' : 'steps'}`];
  if (durationMs > 0) parts.push(`${(durationMs / 1000).toFixed(1)} s`);
  if (failed > 0) parts.push(`${failed} failed`);
  return parts.join(' · ');
}

function shortenSessionId(sessionId: string): string {
  if (sessionId.length <= 8) return sessionId;
  return `${sessionId.slice(0, 8)}…`;
}

interface ClassifiedBody {
  /** Lifecycle line that should never render as its own item. */
  meta?: 'session-init' | 'rate-limit';
  /** Optional session id captured from the body itself. */
  sessionId?: string;
  /** Payload text that should become the rendered item body. Empty string skips the item. */
  payload?: string;
  /** Verbatim text — used to populate the rate-limit tooltip. */
  raw: string;
}

function classifyMessageBody(body: string): ClassifiedBody {
  const init = SESSION_INIT_RE.exec(body);
  if (init) return { meta: 'session-init', sessionId: init[1], raw: body };
  if (RATE_LIMIT_RE.test(body)) return { meta: 'rate-limit', raw: body };
  const task = SESSION_TASK_RE.exec(body);
  if (task) {
    const payload = (task[2] ?? '').trim();
    return { sessionId: task[1], payload, raw: body };
  }
  return { raw: body };
}

/**
 * Next-gen chat conversation renderer (`Frontend:NextGenChat`).
 *
 * Pure presentational component over `ConversationEvent[]` (produced by
 * `projectConversation()`). Consecutive same-actor message events fold into
 * one bubble with a compact `<li>` list — five short agent notifications
 * become one bubble with five items instead of five framed boxes — and
 * lifecycle noise (`Session init`, `Rate limit · ...`) gets lifted into a
 * sidecar `SessionMeta` blob the bubble header surfaces on hover. The
 * coalesce rule is "same actor stays in the same box" — a USER turn or a
 * session change is the only trigger that closes the group.
 *
 * Normal message bodies are conversation content: every coalesced item and
 * every Markdown/code line renders in full. Progressive disclosure remains
 * reserved for explicitly technical rows such as tool bursts.
 *
 * See `docs/research/embedded-chat-integration-2026-05.md` and
 * `docs/mockups/chat-window-next-gen/integration-plan.md`.
 */
@Component({
  selector: 'cac-conversation-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MarkdownViewComponent,
    ToolBurstChipComponent,
    ConversationSessionCardComponent,
    PixelProgressComponent,
    PlanChecklistComponent,
    ApprovalBlockComponent,
    OptionQuestionComponent,
    OpinionGroupComponent,
    ModelLevelIndicatorComponent,
    ParticipantAvatarComponent,
    TurnMetadataLineComponent,
    TooltipDirective,
    StickToBottomDirective,
    ArrowKeyScrollDirective,
    MarkdownImageLightboxDirective,
  ],
  templateUrl: './conversation-view.component.html',
  styleUrl: './conversation-view.component.scss',
})
export class ConversationViewComponent {
  private readonly metadataDefaults = inject(CHAT_TURN_METADATA_OPTIONS);
  readonly events = input.required<readonly ConversationEvent[]>();
  /** Bind a user preference here to override the library metadata default. */
  readonly metadataEnabled = input<boolean | null>(null);
  readonly metadataOptions = computed<TurnMetadataOptions>(() => ({
    ...this.metadataDefaults,
    enabled: this.metadataEnabled() ?? this.metadataDefaults.enabled,
  }));
  readonly metadataSummary = computed(() =>
    turnMetadataSummaryLabel(
      summarizeTurnMetadataSources(
        this.latestEvents().filter(
          (event): event is MessageEvent =>
            isMessageKind(event.kind) && event.kind !== 'message.user',
        ),
        this.metadataOptions(),
      ),
    ),
  );
  readonly isRunning = input<boolean>(false);
  /**
   * Queued follow-ups. `true` shows the "Queued" status strip (legacy
   * boolean); a list additionally renders each queued message, oldest
   * first, below the feed. The composer owns the Send now / Edit / Remove
   * controls; this view only shows what is waiting.
   */
  readonly queuedFollowUp = input<boolean | readonly ChatQueuedFollowUp[]>(false);
  /** The queued follow-ups as a list (empty for the boolean form). */
  readonly queuedFollowUps = computed<readonly ChatQueuedFollowUp[]>(() => {
    const value = this.queuedFollowUp();
    return Array.isArray(value) ? value : [];
  });
  readonly variant = input<'framed' | 'embedded'>('embedded');
  readonly showHeader = input<boolean>(true);
  readonly toolsVisible = input<boolean | null>(null);

  /**
   * When true the feed windows itself — only the rows near the viewport are
   * in the DOM, top/bottom spacer rows hold the rest of the scroll height —
   * and the component owns its own scroll container (bounded by
   * {@link bodyMaxHeight}). Off by default so existing hosts, which wrap the
   * view in their own scroll area and render every row, are unchanged. Turn
   * it on for long single-task transcripts so the DOM stays ~150 nodes
   * regardless of how many thousand events the run produced.
   */
  readonly virtualised = input<boolean>(false);
  /** Estimated row height (px) for the windowing math. */
  readonly virtualRowHeightPx = input<number>(120);
  /** Over-scan rows above + below the viewport to smooth the scroll. */
  readonly virtualBufferRows = input<number>(20);
  /** Max height of the self-owned scroll container when {@link virtualised}. */
  readonly bodyMaxHeight = input<string>('100%');

  readonly openTrace = output<RawLineRange | null>();
  readonly openVerboseDebug = output<void>();
  /** Raised when the user opens the queued / re-opened follow-up of a `feedback.queued` row. */
  readonly openFollowUp = output<string>();
  /** Raised when a rendered tool output hit is clicked. The host may open a richer file viewer later. */
  readonly openSourceLocation = output<ToolOutputHit & { rawRange: RawLineRange }>();
  /** One decision per `approval.request` block. */
  readonly approvalDecided = output<ApprovalDecidedEvent>();
  /** One answer per `question.options` block. */
  readonly optionChosen = output<OptionChosenEvent>();

  /**
   * Decisions and answers given in this view, by event id. Kept here rather
   * than only in the block so a block re-created by virtualisation or a
   * re-emitted event stays read-only and never emits a second time.
   */
  readonly localApprovalDecisions = signal<ReadonlyMap<string, ApprovalDecision>>(new Map());
  readonly localQuestionAnswers = signal<ReadonlyMap<string, QuestionAnswer>>(new Map());

  private readonly expandedItems = signal<ReadonlySet<string>>(readExpandedMessageIds());
  private readonly expandedWaitGroups = signal<ReadonlySet<string>>(new Set());
  private readonly expandedHandovers = signal<ReadonlySet<string>>(new Set());
  private readonly expandedBurstGroups = signal<ReadonlySet<string>>(new Set());

  /**
   * The events with live updates applied: a streaming host re-emits a tool
   * burst or a message with the same id as it progresses. The latest copy
   * replaces the earlier one at the earlier one's position, so the row
   * updates in place instead of duplicating. Other kinds pass through as-is.
   */
  readonly latestEvents = computed<readonly ConversationEvent[]>(() => {
    const events = this.events();
    const lastIndex = new Map<string, number>();
    events.forEach((event, index) => {
      if (isLiveUpdatable(event)) lastIndex.set(event.id, index);
    });
    if (lastIndex.size === 0) return events;
    const out: ConversationEvent[] = [];
    const placed = new Set<string>();
    for (const event of events) {
      if (!isLiveUpdatable(event)) {
        out.push(event);
        continue;
      }
      if (placed.has(event.id)) continue;
      placed.add(event.id);
      out.push(events[lastIndex.get(event.id)!]);
    }
    return out;
  });

  /** The stick-to-bottom directive on the scroll root (see the template). */
  private readonly stick = viewChild(StickToBottomDirective);
  /** The scroll-root element — only read in virtualised mode for scroll math. */
  private readonly scrollRoot = viewChild<ElementRef<HTMLElement>>('scrollRoot');
  private lastUserEventId: string | null = null;

  /**
   * Highlight renderer-owned payloads without passing raw file contents
   * through Markdown. A null result preserves the plain-text template path.
   */
  highlightedPayload(payload: MessageContentPayload): string | null {
    switch (payload.type) {
      case 'code-block':
        return highlightPayload(payload.text, payload.type, payload.language);
      case 'diff':
      case 'json':
      case 'html-file':
        return highlightPayload(payload.text, payload.type);
      default:
        return null;
    }
  }

  /** First rendered row index of the virtual window. */
  readonly visibleStart = signal<number>(0);
  /** Exclusive end index of the virtual window. */
  readonly visibleEnd = signal<number>(50);

  constructor() {
    // When the LOCAL user posts a turn, always bring it into view — even if
    // they had scrolled up to read history. Agent output stays stick-gated
    // (the directive only re-pins when already at the bottom), so following a
    // long reply never yanks a reader who deliberately scrolled away; only the
    // user's own new message forces the jump. Keyed on the latest user
    // message's id so agent turns never trigger it.
    effect(() => {
      const events = this.events();
      let userId: string | null = null;
      for (let i = events.length - 1; i >= 0; i--) {
        if (events[i].kind === 'message.user') {
          userId = events[i].id;
          break;
        }
      }
      if (userId !== this.lastUserEventId) {
        this.lastUserEventId = userId;
        if (userId !== null) untracked(() => this.stick()?.scrollToBottom());
      }
    });
  }

  /**
   * Whether tool-activity rows (tool bursts) are shown in the feed. Defaults
   * on; the header toggle lets the operator collapse tool noise so the thread
   * reads as a plain agent/user conversation. Hiding bursts also lets two
   * agent turns that were only separated by a burst merge into one block.
   */
  private readonly localShowTools = signal(true);
  readonly showTools = computed(() => this.toolsVisible() ?? this.localShowTools());

  readonly rows = computed<RenderRow[]>(() => {
    const out: RenderRow[] = [];
    // Tuple wrapper so closures cannot narrow the cell to `never` after a
    // mutation in another closure (a TS flow-analysis quirk we hit in a
    // previous revision).
    const cell: { open: MessageGroupRow | null } = { open: null };
    const waitCell: { open: SupervisorWaitGroupRow | null } = { open: null };

    // A run re-emits its whole plan on every change, so the stream carries
    // many `plan.update` snapshots. Render only the LAST per run — a single
    // live checklist that ticks items off in place — positioned at that
    // latest snapshot, near the current activity. Earlier snapshots are
    // dropped rather than stacked.
    const renderablePlanIds = new Set<string>();
    {
      const lastByRun = new Map<string | number, string>();
      for (const e of this.latestEvents()) {
        if (e.kind === 'plan.update') lastByRun.set(e.runId ?? 'default', e.id);
      }
      for (const id of lastByRun.values()) renderablePlanIds.add(id);
    }
    let lastSeenSessionId: string | undefined;
    let lastSeenSessionInitAt: string | undefined;
    let lastSeenRateLimit: string | undefined;
    // Role of the previous *visible* row. A tool burst preserves it (an agent
    // turn → burst → agent turn stays one role); any other rendered event
    // resets it to null so the next message group re-announces its actor.
    let lastRole: MessageEvent['kind'] | null = null;
    // Generating model and thinking level of the previous role-bearing bubble.
    // Either attribution changing re-shows the header even when the actor is
    // unchanged, so every run boundary has its own compact indicator.
    let lastModel: string | null = null;
    let lastThinking: string | null = null;
    // Author of the previous role-bearing bubble; a different author re-shows
    // the header, the same author continues under the earlier one.
    let lastAuthor: ChatParticipant | null = null;
    const sessionCard: { row: SessionMetaRow | null } = { row: null };

    const closeGroup = (): void => {
      const open = cell.open;
      if (!open) return;
      // A group that ended up with no rendered items (only lifecycle noise
      // and zero payload) would paint an empty bubble — drop it instead so
      // the user never sees a hollow "Agent" frame.
      if (open.items.length > 0) {
        // Key the row by its first message rather than its position, so a
        // row folding or appearing above it (live steps) never re-creates
        // this bubble's DOM and shifts the reader's scroll position.
        open.id = `group:${open.actor}:${open.items[0].id}`;
        open.showHeader =
          lastRole !== open.actor ||
          lastModel !== open.model ||
          lastThinking !== open.thinking ||
          !sameParticipant(lastAuthor, open.author);
        lastRole = open.actor;
        lastModel = open.model;
        lastThinking = open.thinking;
        lastAuthor = open.author;
        out.push(open);
      }
      cell.open = null;
    };

    const closeWaitGroup = (): void => {
      const open = waitCell.open;
      if (!open) return;
      out.push(open);
      waitCell.open = null;
      // A visible supervisor row interrupts the conversational role flow, so
      // the next message must announce its actor again.
      lastRole = null;
    };

    const appendWait = (event: SupervisorWaitEvent): void => {
      let open = waitCell.open;
      if (!open) {
        open = {
          kind: 'supervisorWaitGroup',
          id: `wait-group:${event.id}`,
          firstTs: event.timestamp,
          lastTs: event.timestamp,
          items: [],
          quietCount: 0,
          resumedCount: 0,
          longestQuietSeconds: 0,
          budgetSeconds: event.budgetSeconds,
        };
        waitCell.open = open;
      }
      open.items.push(event);
      open.lastTs = event.timestamp;
      if (event.state === 'quiet') open.quietCount += 1;
      if (event.state === 'resumed') open.resumedCount += 1;
      open.longestQuietSeconds = Math.max(open.longestQuietSeconds, event.quietSeconds);
      if (event.budgetSeconds !== undefined) {
        open.budgetSeconds = Math.max(open.budgetSeconds ?? 0, event.budgetSeconds);
      }
    };

    /**
     * Resolve the session-meta card for the given session id, creating a fresh
     * card (on its own line) when the id changes or none exists yet. Mutated in
     * place as init / rate-limit lines arrive for the same session.
     */
    const sessionCardFor = (sessionId: string | undefined): SessionMetaRow => {
      const cur = sessionCard.row;
      if (cur) {
        const curId = cur.data.sessionIdFull;
        if (!sessionId || !curId || curId === sessionId) {
          if (sessionId && !curId) {
            cur.data = {
              ...cur.data,
              sessionIdFull: sessionId,
              sessionIdShort: shortenSessionId(sessionId),
            };
          }
          return cur;
        }
      }
      closeGroup();
      const row: SessionMetaRow = {
        kind: 'sessionMeta',
        id: `session-meta:${out.length}`,
        data: {
          sessionIdFull: sessionId,
          sessionIdShort: sessionId ? shortenSessionId(sessionId) : undefined,
        },
      };
      sessionCard.row = row;
      out.push(row);
      return row;
    };

    const ensureGroup = (
      actor: MessageEvent['kind'],
      ts: string,
      model: string | null,
      thinking: string | null,
      author: ChatParticipant | null,
    ): MessageGroupRow => {
      const current = cell.open;
      // Same actor and author with the same model and thinking level stays in
      // the bubble. A mid-run attribution switch (including a thinking-level
      // change or another author) closes the group so each bubble names one
      // author and one model / level pair at its boundary.
      if (
        current &&
        current.actor === actor &&
        current.model === model &&
        current.thinking === thinking &&
        sameParticipant(current.author, author)
      )
        return current;
      closeGroup();
      const next: MessageGroupRow = {
        kind: 'messageGroup',
        id: `group:${out.length}:${actor}:${ts}`,
        actor,
        firstTs: ts,
        lastTs: ts,
        items: [],
        model,
        thinking,
        author,
        showHeader: true,
        meta: {
          sessionIdShort: lastSeenSessionId ? shortenSessionId(lastSeenSessionId) : undefined,
          sessionIdFull: lastSeenSessionId,
          sessionInitAt: lastSeenSessionInitAt,
          rateLimitText: lastSeenRateLimit,
        },
      };
      cell.open = next;
      return next;
    };

    for (const e of this.latestEvents()) {
      // Wait groups are strictly contiguous in the source stream. Even a
      // non-rendered workbench event or filtered run marker closes the run so
      // visually adjacent rows never imply a continuity the protocol did not.
      if (e.kind !== 'supervisor.wait') closeWaitGroup();

      if (e.kind === 'supervisor.wait') {
        const wait = e as SupervisorWaitEvent;
        closeGroup();
        if (this.supervisorTerminalState(wait) !== null || wait.severity === 'error') {
          // A terminal wait may be the first place a legacy log reveals the
          // watchdog budget. Let the preceding quiet group use that denominator
          // without folding the terminal event into the group itself.
          const open = waitCell.open;
          if (open && wait.budgetSeconds !== undefined) {
            open.budgetSeconds = Math.max(open.budgetSeconds ?? 0, wait.budgetSeconds);
          }
          closeWaitGroup();
          out.push({ kind: 'supervisorWait', id: wait.id, event: wait });
          lastRole = null;
        } else {
          appendWait(wait);
          lastRole = null;
        }
        continue;
      }

      // runMarker.start is filtered: redundant with the bubble head, which
      // already says "agent active at this time". Its session id still seeds
      // the next group's dezent chip / tooltip.
      if (e.kind === 'runMarker') {
        const m = e as RunMarkerEvent;
        if (m.sessionId) {
          lastSeenSessionId = m.sessionId;
          const open = cell.open;
          if (open) {
            open.meta.sessionIdFull = m.sessionId;
            open.meta.sessionIdShort = shortenSessionId(m.sessionId);
          }
        }
        if (m.marker === 'start') continue;
        closeGroup();
        out.push({ kind: 'runMarker', id: m.id, event: m });
        lastRole = null;
        continue;
      }

      // Plan snapshots: only the latest per run becomes a row (a live
      // checklist). Earlier snapshots are skipped without breaking the thread.
      if (e.kind === 'plan.update') {
        if (renderablePlanIds.has(e.id)) {
          closeGroup();
          out.push({ kind: 'planUpdate', id: e.id, event: e as PlanUpdateEvent });
          lastRole = null;
        }
        continue;
      }

      if (isMessageKind(e.kind)) {
        const m = e as MessageEvent;
        const ts = m.timestamp;
        const classified = classifyMessageBody(m.body);

        if (classified.sessionId) {
          lastSeenSessionId = classified.sessionId;
          if (classified.meta === 'session-init') {
            lastSeenSessionInitAt = ts;
          }
        }
        if (classified.meta === 'rate-limit') {
          lastSeenRateLimit = classified.raw.trim();
        }

        // Lifecycle / telemetry lines never render as their own item.
        // They feed the sidecar meta (header chip + tooltip, kept for the
        // locked tests) and the visible session meta-card.
        if (classified.meta === 'session-init' || classified.meta === 'rate-limit') {
          const open = cell.open;
          if (open && open.actor === m.kind) {
            // Refresh the current bubble's meta in-place so a rate-limit line
            // that arrives mid-burst still surfaces on hover.
            if (classified.sessionId) {
              open.meta.sessionIdFull = classified.sessionId;
              open.meta.sessionIdShort = shortenSessionId(classified.sessionId);
            }
            if (classified.meta === 'session-init') {
              open.meta.sessionInitAt = ts;
            } else {
              open.meta.rateLimitText = classified.raw.trim();
            }
            open.lastTs = ts;
          }

          // Render the init block as a pretty meta-card at the head of the run.
          const card = sessionCardFor(classified.sessionId ?? lastSeenSessionId);
          if (classified.meta === 'session-init') {
            card.data = { ...card.data, initAt: ts };
          } else {
            card.data = { ...card.data, rateLimit: parseRateLimit(classified.raw) };
          }
          continue;
        }

        // User messages always break the run; everything else stays glued
        // to the previous bubble of the same actor (the operator-asked
        // "same-actor-stays" rule — gap time no longer matters).
        if (m.kind === 'message.user') {
          closeGroup();
        }

        const group = ensureGroup(
          m.kind,
          ts,
          m.model ?? null,
          m.thinkingLevel ?? null,
          m.author ?? null,
        );

        const body = classified.payload !== undefined ? classified.payload : m.body;
        // task_started with no payload is pure bookkeeping — its timing
        // information already rides on group.lastTs.
        if (!body || !body.trim()) {
          group.lastTs = ts;
          if (classified.sessionId) {
            group.meta.sessionIdFull = classified.sessionId;
            group.meta.sessionIdShort = shortenSessionId(classified.sessionId);
          }
          continue;
        }

        group.items.push({
          id: m.id,
          timestamp: ts,
          body,
          content:
            body === m.body && m.content?.length ? m.content : [{ type: 'markdown', text: body }],
          target: m.target,
          attachments: m.attachments,
          severity: m.severity,
          metadataChips:
            m.kind === 'message.user' ? [] : turnMetadataSourceChips(m, this.metadataOptions()),
          collapsible: m.kind !== 'message.user' && isMessageCollapsible(body),
          streaming: m.kind !== 'message.user' && !!m.pending,
        });
        group.lastTs = ts;
        if (classified.sessionId) {
          group.meta.sessionIdFull = classified.sessionId;
          group.meta.sessionIdShort = shortenSessionId(classified.sessionId);
        }
        continue;
      }

      // Non-message events break the current group and dispatch to their
      // existing inline row renderer.
      closeGroup();
      const before = out.length;
      switch (e.kind) {
        case 'toolBurst':
          out.push({ kind: 'toolBurst', id: e.id, event: e });
          break;
        case 'workPhase':
          out.push({ kind: 'workPhase', id: e.id, event: e });
          break;
        case 'runtime.notice':
          out.push({ kind: 'runtimeNotice', id: e.id, event: e });
          break;
        case 'taskMarker':
          out.push({ kind: 'taskMarker', id: e.id, event: e });
          break;
        case 'decision.orchestrator':
          out.push({ kind: 'decision', id: e.id, event: e });
          break;
        case 'agent.needsInput':
          out.push({ kind: 'needsInput', id: e.id, event: e });
          break;
        case 'approval.request':
          out.push({ kind: 'approval', id: e.id, event: e });
          break;
        case 'question.options':
          out.push({ kind: 'question', id: e.id, event: e });
          break;
        case 'conversation.handover':
          out.push({ kind: 'handover', id: e.id, event: e });
          break;
        case 'opinion.group':
          out.push({ kind: 'opinionGroup', id: e.id, event: e });
          break;
        case 'system.captureFail':
          out.push({ kind: 'captureFail', id: e.id, event: e });
          break;
        case 'system.parserWarning':
          out.push({ kind: 'parserWarning', id: e.id, event: e });
          break;
        case 'system.status':
          out.push({ kind: 'systemStatus', id: e.id, event: e });
          break;
        case 'system.unknownFrame':
          out.push({ kind: 'unknownFrame', id: e.id, event: e });
          break;
        case 'system.schemaDrift':
          out.push({ kind: 'schemaDrift', id: e.id, event: e });
          break;
        case 'feedback.queued':
          out.push({ kind: 'feedbackQueued', id: e.id, event: e });
          break;
        case 'artifact.image':
          out.push({ kind: 'image', id: e.id, event: e });
          break;
        case 'metric.token':
          out.push({ kind: 'tokenMetric', id: e.id, event: e });
          break;
        case 'traceLink':
          out.push({ kind: 'traceLink', id: e.id, event: e });
          break;
        // Workbench events fall through: existing host surfaces (run
        // timeline, screenshots strip, Verbose Debug) carry that role
        // until slice 6 lands the split presets.
        case 'workbench.summary':
        case 'workbench.gitPreview':
        case 'workbench.visualPreview':
        case 'workbench.debug':
        default:
          break;
      }
      // A tool burst preserves the surrounding role so two agent turns it
      // separates stay one thread; any other visible event resets it.
      if (e.kind !== 'toolBurst' && e.kind !== 'workPhase' && out.length > before) lastRole = null;
    }

    closeGroup();
    closeWaitGroup();
    return this.foldFinishedSteps(out);
  });

  /**
   * Fold each run of two or more consecutive live steps with a terminal
   * status (`done` / `failed`) into one summary row once their turn has
   * ended: a later user message started the next turn, or the view is no
   * longer running. Bursts without a status (projected transcripts) and any
   * run that still contains a running step stay as individual rows.
   */
  private foldFinishedSteps(rows: readonly RenderRow[]): RenderRow[] {
    const running = this.isRunning();
    let lastUserRow = -1;
    rows.forEach((row, index) => {
      if (row.kind === 'messageGroup' && row.actor === 'message.user') lastUserRow = index;
    });
    const out: RenderRow[] = [];
    let run: Extract<RenderRow, { kind: 'toolBurst' }>[] = [];
    // `end` is the index of the first row after the run.
    const flush = (end: number): void => {
      const turnEnded = !running || lastUserRow >= end;
      if (run.length >= 2 && turnEnded) {
        const items = run.map((row) => row.event);
        out.push({
          kind: 'toolBurstGroup',
          id: `burst-group:${items[0].id}`,
          items,
          durationMs: items.reduce((sum, item) => sum + Math.max(0, item.durationMs || 0), 0),
          failedSteps: items.filter((item) => item.status === 'failed').length,
        });
      } else {
        out.push(...run);
      }
      run = [];
    };
    rows.forEach((row, index) => {
      if (
        row.kind === 'toolBurst' &&
        (row.event.status === 'done' || row.event.status === 'failed')
      ) {
        run.push(row);
        return;
      }
      if (run.length) flush(index);
      out.push(row);
    });
    if (run.length) flush(rows.length);
    return out;
  }

  readonly hasContent = computed(() => this.rows().length > 0);

  /**
   * The rows the template actually loops over. In non-virtualised mode this
   * is the full `rows()` array (unchanged behaviour); virtualised, it is the
   * slice near the viewport.
   */
  readonly windowedRows = computed<RenderRow[]>(() => {
    const items = this.rows();
    if (!this.virtualised()) return items;
    const start = Math.max(0, Math.min(this.visibleStart(), items.length));
    const end = Math.max(start, Math.min(this.visibleEnd(), items.length));
    return items.slice(start, end);
  });
  /** Spacer height (px) standing in for rows above the window. */
  readonly topSpacerPx = computed<number>(() =>
    this.virtualised() ? Math.max(0, this.visibleStart()) * this.virtualRowHeightPx() : 0,
  );
  /** Spacer height (px) standing in for rows below the window. */
  readonly bottomSpacerPx = computed<number>(() => {
    if (!this.virtualised()) return 0;
    return Math.max(0, this.rows().length - this.visibleEnd()) * this.virtualRowHeightPx();
  });

  /**
   * Keep the window in-bounds as rows arrive, and pin it to the tail while the
   * user is stuck to the bottom (so new events appear without a manual scroll).
   * The scroll-driven update lives in {@link onScroll}; this just seeds and
   * clamps the slice. No-op unless virtualised.
   */
  private readonly virtualBoundsEffect = effect(() => {
    if (!this.virtualised()) return;
    const total = this.rows().length;
    const stuck = this.stick()?.stuck() ?? true;
    const buffer = this.virtualBufferRows();
    untracked(() => {
      if (stuck) {
        const winSize = Math.max(50, this.visibleEnd() - this.visibleStart());
        this.visibleEnd.set(total);
        this.visibleStart.set(Math.max(0, total - winSize));
      } else {
        this.visibleEnd.set(Math.min(this.visibleEnd(), total));
        this.visibleStart.set(Math.min(this.visibleStart(), Math.max(0, total - buffer)));
      }
    });
  });

  /** Recompute the virtual window from the scroll position. No-op unless virtualised. */
  onScroll(): void {
    if (!this.virtualised()) return;
    const el = this.scrollRoot()?.nativeElement;
    if (!el) return;
    const total = this.rows().length;
    // Derive stuck from the element itself (not the directive's signal) so the
    // window is correct regardless of scroll-listener ordering.
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom <= 24) {
      const winSize = Math.max(50, this.visibleEnd() - this.visibleStart());
      this.visibleEnd.set(total);
      this.visibleStart.set(Math.max(0, total - winSize));
      return;
    }
    const rowH = Math.max(1, this.virtualRowHeightPx());
    const buffer = this.virtualBufferRows();
    const firstVisibleRow = Math.floor(el.scrollTop / rowH);
    const visibleRows = Math.ceil(el.clientHeight / rowH);
    this.visibleStart.set(Math.max(0, firstVisibleRow - buffer));
    this.visibleEnd.set(Math.min(total, firstVisibleRow + visibleRows + buffer));
  }

  /**
   * Resume following the newest entry and immediately re-slice a virtualised
   * feed. `scrollTop` writes do not synchronously emit `scroll` in every
   * browser, so relying on the template's scroll handler can leave the
   * viewport pinned at the bottom while its old window still renders.
   */
  jumpToLatest(): void {
    this.stick()?.scrollToBottom();
    this.onScroll();
  }

  readonly statusKind = computed<'working' | 'queued' | null>(() => {
    if (this.isRunning()) return 'working';
    if (this.queuedFollowUp() === true || this.queuedFollowUps().length > 0) return 'queued';
    return null;
  });

  onApprovalDecided(event: ApprovalDecidedEvent): void {
    if (this.localApprovalDecisions().has(event.id)) return;
    const decision: ApprovalDecision = { decision: event.decision };
    if (event.editedFields) decision.editedFields = event.editedFields;
    this.localApprovalDecisions.update((map) => new Map(map).set(event.id, decision));
    this.approvalDecided.emit(event);
  }

  onOptionChosen(event: OptionChosenEvent): void {
    if (this.localQuestionAnswers().has(event.id)) return;
    const answer: QuestionAnswer = event.optionId
      ? { optionId: event.optionId }
      : { text: event.text };
    this.localQuestionAnswers.update((map) => new Map(map).set(event.id, answer));
    this.optionChosen.emit(event);
  }

  /**
   * Model / thinking level of the most recent event that names one — the
   * best in-band proxy for "what's generating right now". Drives the
   * pixel-progress scene's build material (a stronger model lays bigger,
   * differently-coloured blocks), so a mid-run model switch shows up live.
   */
  readonly activeModel = computed<string | null>(() => this.latestAttr('model'));
  readonly activeThinking = computed<string | null>(() => this.latestAttr('thinkingLevel'));

  private latestAttr(key: 'model' | 'thinkingLevel'): string | null {
    const events = this.latestEvents();
    for (let i = events.length - 1; i >= 0; i--) {
      const value = (events[i] as unknown as { [k: string]: unknown })[key];
      if (typeof value === 'string' && value.length > 0) return value;
    }
    return null;
  }

  /** Short, human model label (e.g. "sonnet 5") — matches the composer chip;
   *  the full id sits on the badge's tooltip. */
  trackByEvent = (_: number, row: RenderRow): string => row.id;

  actorLabel(kind: MessageEvent['kind']): string {
    switch (kind) {
      case 'message.user':
        return 'You';
      case 'message.taskAgent':
        return 'Agent';
      case 'message.orchestrator':
        return 'Orchestrator';
      case 'message.supervisor':
        return 'Supervisor';
      case 'message.supportingAgent':
        return 'Supporting agent';
    }
  }

  actorGlyph(kind: MessageEvent['kind']): string {
    switch (kind) {
      case 'message.user':
        return '🧑';
      case 'message.taskAgent':
        return '🤖';
      case 'message.orchestrator':
        return '🛰';
      case 'message.supervisor':
        return '🛡';
      case 'message.supportingAgent':
        return '🧰';
    }
  }

  /** Human-readable labels for the orchestrator's decision kinds. */
  private static readonly DECISION_LABELS: Record<string, string> = {
    'auto-review': 'Auto-Review',
    reissue: 'Reissue',
    'reissue-open-items': 'Reissue · Open items',
    accept: 'Accept',
    escalate: 'Escalate',
    intervention: 'Intervention',
    'worktree-containment': 'Worktree containment',
    'environment-blocker': 'Environment blocker',
    decision: 'Decision',
  };

  /**
   * Map a raw decision type (`auto-review`, `reissue-open-items`, …) to a
   * presentable label. Unknown kinds are title-cased from their kebab/snake
   * form so a new orchestrator decision still reads cleanly without code.
   */
  decisionTypeLabel(type: string | undefined | null): string {
    if (!type) return 'Decision';
    const known = ConversationViewComponent.DECISION_LABELS[type.toLowerCase()];
    if (known) return known;
    return type.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }

  emitOpenTrace(range?: RawLineRange | null): void {
    this.openTrace.emit(range ?? null);
  }

  emitOpenSourceLocation(hit: ToolOutputHit, rawRange: RawLineRange): void {
    this.openSourceLocation.emit({ ...hit, rawRange });
    this.openTrace.emit(rawRange);
  }

  emitOpenFollowUp(jobId: string | null | undefined): void {
    if (jobId) this.openFollowUp.emit(jobId);
  }

  /** Template-side handle for {@link FEEDBACK_MODE_META}. */
  readonly feedbackMeta = FEEDBACK_MODE_META;

  emitOpenVerboseDebug(): void {
    this.openVerboseDebug.emit();
  }

  toggleTools(): void {
    this.localShowTools.update((v) => !v);
  }

  formatTime(iso: string): string {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '';
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  }

  formatGroupTime(group: MessageGroupRow): string {
    const first = this.formatTime(group.firstTs);
    if (group.items.length <= 1) return first;
    const last = this.formatTime(group.lastTs);
    if (!last || last === first) return first;
    return `${first}–${last}`;
  }

  /**
   * Full date + time for hover/click disclosure. The visible `<time>` shows
   * only the clock; this surfaces the calendar date so an operator can tell
   * which day a turn happened without leaving the chat.
   */
  formatDateTime(iso: string): string {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '';
      return d.toLocaleString([], {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  }

  /** Tooltip text for a message group's `<time>`: full date(s) behind the clock. */
  groupTimeTooltip(group: MessageGroupRow): string {
    const first = this.formatDateTime(group.firstTs);
    if (group.items.length <= 1) return first;
    const last = this.formatDateTime(group.lastTs);
    if (!last || last === first) return first;
    return `${first} – ${last}`;
  }

  formatSessionIdShort(sessionId: string | undefined): string {
    if (!sessionId) return '';
    return shortenSessionId(sessionId);
  }

  formatTokens(n: number): string {
    if (!Number.isFinite(n) || n <= 0) return '0';
    if (n < 1000) return `${n}`;
    if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`;
    return `${(n / 1_000_000).toFixed(1)}M`;
  }

  // ── Progressive disclosure ──────────────────────────────────────────

  isItemExpanded(itemId: string): boolean {
    return this.expandedItems().has(itemId);
  }

  toggleItem(itemId: string): void {
    const next = new Set(this.expandedItems());
    if (next.has(itemId)) next.delete(itemId);
    else next.add(itemId);
    this.expandedItems.set(next);
    persistExpandedMessageIds(next);
  }

  burstGroupLabel(group: ToolBurstGroupRow): string {
    return toolBurstGroupLabel(group.items.length, group.durationMs, group.failedSteps);
  }

  isBurstGroupExpanded(groupId: string): boolean {
    return this.expandedBurstGroups().has(groupId);
  }

  toggleBurstGroup(groupId: string): void {
    const next = new Set(this.expandedBurstGroups());
    if (next.has(groupId)) next.delete(groupId);
    else next.add(groupId);
    this.expandedBurstGroups.set(next);
  }

  burstGroupPanelId(group: ToolBurstGroupRow): string {
    return `tool-burst-group-${group.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  }

  isHandoverExpanded(id: string): boolean {
    return this.expandedHandovers().has(id);
  }

  toggleHandover(id: string): void {
    const next = new Set(this.expandedHandovers());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.expandedHandovers.set(next);
  }

  /** `@handle` of a participant, or its name when it has none. */
  mention(participant: ChatParticipant): string {
    return participantMention(participant);
  }

  /** Visible divider text of a handover: `@from handed over to @to: reason`. */
  handoverText(event: ConversationHandoverEvent): string {
    const head = `${participantMention(event.from)} handed over to ${participantMention(event.to)}`;
    const reason = this.handoverReason(event);
    return reason ? `${head}: ${reason}` : head;
  }

  /** Trimmed handover reason, or null when empty. */
  handoverReason(event: ConversationHandoverEvent): string | null {
    return event.reason?.trim() || null;
  }

  /** Trimmed handover summary, or null when the event carries none. */
  handoverSummary(event: ConversationHandoverEvent): string | null {
    return event.summary?.trim() || null;
  }

  /** Title of a message header tooltip: author name and role, or the actor label. */
  headerLabel(group: MessageGroupRow): string {
    const author = group.author;
    if (!author) return this.actorLabel(group.actor);
    return author.role ? `${author.name}, ${author.role}` : author.name;
  }

  isWaitGroupExpanded(groupId: string): boolean {
    return this.expandedWaitGroups().has(groupId);
  }

  toggleWaitGroup(groupId: string): void {
    const next = new Set(this.expandedWaitGroups());
    if (next.has(groupId)) next.delete(groupId);
    else next.add(groupId);
    this.expandedWaitGroups.set(next);
  }

  waitGroupPanelId(group: SupervisorWaitGroupRow): string {
    return `supervisor-wait-events-${group.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
  }

  formatWaitGroupTime(group: SupervisorWaitGroupRow): string {
    const first = this.formatTime(group.firstTs);
    const last = this.formatTime(group.lastTs);
    if (!last || last === first) return first;
    return `${first}–${last}`;
  }

  waitGroupTimeTooltip(group: SupervisorWaitGroupRow): string {
    const first = this.formatDateTime(group.firstTs);
    const last = this.formatDateTime(group.lastTs);
    if (!last || last === first) return first;
    return `${first} – ${last}`;
  }

  waitBudgetLabel(group: SupervisorWaitGroupRow): string {
    if (group.budgetSeconds) {
      return `Longest quiet period ${group.longestQuietSeconds} seconds of a ${group.budgetSeconds} second budget`;
    }
    return `Longest quiet period ${group.longestQuietSeconds} seconds; watchdog budget not reported`;
  }

  waitBudgetPercent(group: SupervisorWaitGroupRow): number {
    if (!group.budgetSeconds || group.budgetSeconds <= 0) return 0;
    return Math.min(100, Math.max(0, (group.longestQuietSeconds / group.budgetSeconds) * 100));
  }

  formatSupervisorReason(reason: string | undefined): string {
    return reason?.replace(/^\s*\[watchdog[^\]]*\]\s*/i, '').trim() ?? '';
  }

  supervisorTerminalState(event: SupervisorWaitEvent): 'killed' | 'timeout' | null {
    if (event.state === 'killed') return 'killed';
    if (
      /\[watchdog-timeout\]|\b(?:silence|watchdog)\s+timeout\b|\btimeout\s+(?:after|at)\b/i.test(
        event.reason ?? '',
      )
    ) {
      return 'timeout';
    }
    return null;
  }

  // ── Session-meta tooltip ────────────────────────────────────────────

  hasMetaTooltip(group: MessageGroupRow): boolean {
    return !!(group.meta.sessionIdFull || group.meta.sessionInitAt || group.meta.rateLimitText);
  }

  metaTooltip(group: MessageGroupRow): StructuredTooltip | null {
    if (!this.hasMetaTooltip(group)) return null;
    const lines: string[] = [];
    if (group.meta.sessionIdFull) {
      lines.push(
        `<div><strong>Session</strong> <code>${escapeHtml(group.meta.sessionIdFull)}</code></div>`,
      );
    }
    if (group.meta.sessionInitAt) {
      lines.push(
        `<div><strong>Init</strong> ${escapeHtml(this.formatDateTime(group.meta.sessionInitAt))}</div>`,
      );
    }
    if (group.meta.rateLimitText) {
      lines.push(
        `<div><strong>Rate limit</strong> <small>${escapeHtml(group.meta.rateLimitText)}</small></div>`,
      );
    }
    lines.push(
      `<div><small>First ${escapeHtml(this.formatDateTime(group.firstTs))} · Last ${escapeHtml(this.formatDateTime(group.lastTs))}</small></div>`,
    );
    return { title: this.headerLabel(group), body: lines.join('') };
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
