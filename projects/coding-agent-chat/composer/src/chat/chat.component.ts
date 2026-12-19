import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  Injector,
  OnDestroy,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  ArrowKeyScrollDirective,
  MarkdownImageLightboxDirective,
  TooltipDirective,
  CHAT_TURN_METADATA_OPTIONS,
  ParticipantAvatarComponent,
  TurnMetadataLineComponent,
} from 'coding-agent-chat/shared';
import { MarkdownViewComponent } from 'coding-agent-chat/markdown';
import {
  mergeByTimestamp,
  ChatAttachmentRef,
  ChatComposerContext,
  ChatContextAttachment,
  ChatContextUsage,
  ChatDraftAttachment,
  ChatEvent,
  ChatMessage,
  ChatModelControl,
  ChatModelSelection,
  ChatPermissionControl,
  ChatRole,
  ChatSubmitEvent,
  ChatToolbarItem,
  ChatTurnProvenance,
  appendDraftLine,
  canQueueFollowUp,
  filterMentionCandidates,
  findMentionQuery,
  insertMention,
  participantMention,
  sameParticipant,
  type ChatMentionCandidate,
  type ChatMentionInserted,
  type ChatParticipant,
  type ChatRecipientChange,
  type MentionQuery,
  createFollowUpId,
  resolveFollowUpCapabilities,
  type ChatFollowUpCapabilities,
  type ChatFollowUpDelivery,
  type ChatFollowUpEdit,
  type ChatFollowUpRef,
  type ChatFollowUpSteer,
  type ChatQueuedFollowUp,
  summarizeTurnMetadataSources,
  turnMetadataSourceChips,
  turnMetadataSummaryLabel,
  TurnMetadataChip,
  TurnMetadataOptions,
} from 'coding-agent-chat/core';
import { RoleBadgeComponent } from '../role-badge/role-badge.component';
import { ModelSelectorComponent } from '../model-selector/model-selector.component';
import { PermissionSelectComponent } from '../permission-select/permission-select.component';
import { ContextRingComponent } from '../context-ring/context-ring.component';
import { RecipientChipComponent } from '../recipient-chip/recipient-chip.component';
import {
  groupIntoPhases,
  groupIntoSuperPhases,
  type ChatPhase,
  type SuperPhase,
  type PhaseInputMessage,
} from '../chat-phase';

interface RenderedMessage {
  kind: 'message';
  id: string;
  /** Sort key used to merge with events chronologically. */
  timestamp: string;
  /**
   * Pre-formatted clock label (HH:MM). Computed once when `rendered()`
   * recomputes — never per change-detection pass — so a keystroke in the
   * composer (which dirties this view) does not re-run the expensive
   * `toLocaleTimeString`/Intl path for every row. See the typing-perf note.
   */
  formattedTime: string;
  message: ChatMessage;
  /** Top-right provenance chips shown inline when values exist. */
  provenanceChips: readonly MessageProvenanceChip[];
  metadataChips: readonly TurnMetadataChip[];
  /**
   * F7: true when this is an error message that belongs to an older
   * super-phase (i.e. session). Stale errors get a dimmed look so the
   * operator can tell "history" apart from "live failure".
   */
  staleError: boolean;
  /**
   * False when the previous rendered row is a message of the same
   * {@link ChatMessage.author}; the bubble then continues under that header.
   * Messages without an author always show their header.
   */
  showHeader: boolean;
}

interface RenderedEvent {
  kind: 'event';
  id: string;
  timestamp: string;
  /** Pre-formatted clock label — see {@link RenderedMessage.formattedTime}. */
  formattedTime: string;
  /** Pre-resolved head glyph; precomputed so the loop body stays binding-only. */
  icon: string;
  /** Pre-resolved kind label; precomputed for the same reason. */
  label: string;
  event: ChatEvent;
  /** True when the event has a markdown detail body to expand. */
  hasDetail: boolean;
  expanded: boolean;
  /** F7: error/warn events older than the latest super-phase get dimmed. */
  staleError: boolean;
}

interface MessageProvenanceChip {
  label: string;
  value: string;
  tooltip?: string;
}

/** Normalised metadata structure retained for internal diagnostics. */
interface MessageDetailRow {
  label: string;
  value: string;
  copyText?: string;
  mono?: boolean;
}

type RenderedItem = RenderedMessage | RenderedEvent;

let chatInstanceCounter = 0;

/** Visible (and announced) label per follow-up delivery state. */
const FOLLOW_UP_STATE_LABELS: Record<ChatFollowUpDelivery, string> = {
  waiting: 'Sending…',
  'in-turn': 'In the running turn',
  queued: 'Queued for the next turn',
  sent: 'Sent as the next turn',
  'not-delivered': 'Not delivered',
};

/**
 * Reusable chat surface. Pure presentation layer: owns the draft and
 * attachment-staging state and emits `submit`; the host wires that up to
 * a backend. Roles render with distinct Catppuccin-flavoured bubbles
 * (matching activity-log-view so the look is consistent across the app).
 *
 * Inputs cover the parts that vary per surface (placeholder, empty state,
 * disabled while sending). Outputs are minimal: `submit` carries text and
 * the staged attachments. Before archiving a message, the host persists each
 * draft with `ChatAttachmentContract.persistDraft` and stores the returned
 * `ChatStoredAttachmentRef` in the message's attachments list.
 *
 * Why a separate component instead of folding into activity-log-view: the
 * activity log is a rendering of past run output and has no input field;
 * a chat is bidirectional. Mixing the two would muddy both.
 */
@Component({
  selector: 'cac-chat',
  standalone: true,
  imports: [
    FormsModule,
    RoleBadgeComponent,
    MarkdownImageLightboxDirective,
    MarkdownViewComponent,
    TooltipDirective,
    ArrowKeyScrollDirective,
    ModelSelectorComponent,
    PermissionSelectComponent,
    ContextRingComponent,
    TurnMetadataLineComponent,
    ParticipantAvatarComponent,
    RecipientChipComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat.component.html',
  styleUrl: './chat.component.scss',
})
export class ChatComponent implements AfterViewInit, OnDestroy {
  private readonly metadataDefaults = inject(CHAT_TURN_METADATA_OPTIONS);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly injector = inject(Injector);
  readonly messages = input<ChatMessage[]>([]);
  /** Bind a user preference here to override the library metadata default. */
  readonly metadataEnabled = input<boolean | null>(null);
  readonly metadataOptions = computed<TurnMetadataOptions>(() => ({
    ...this.metadataDefaults,
    enabled: this.metadataEnabled() ?? this.metadataDefaults.enabled,
  }));
  readonly metadataSummary = computed(() =>
    turnMetadataSummaryLabel(
      summarizeTurnMetadataSources(
        this.messages().filter(
          (message) => message.role === 'agent' || message.role === 'orchestrator',
        ),
        this.metadataOptions(),
      ),
    ),
  );
  readonly events = input<ChatEvent[]>([]);
  readonly placeholder = input<string>('Type a message…');
  readonly emptyState = input<string>('No messages yet.');
  readonly submitLabel = input<string>('Send');
  readonly bodyMaxHeight = input<string>('100%');
  readonly disabled = input<boolean>(false);
  readonly pending = input<boolean>(false);
  readonly variant = input<'framed' | 'embedded'>('framed');
  readonly allowAttachments = input<boolean>(true);
  readonly maxAttachmentBytes = input<number>(10 * 1024 * 1024);
  /** Host-owned context items rendered as removable chips above the textarea. */
  readonly contextAttachments = input<readonly ChatContextAttachment[]>([]);

  /**
   * Buttons rendered on the left of the composer's toolbar row above
   * the textarea. Hosts plug in chat-surface-specific affordances
   * (e.g. `#` to reference a task, `@` to mention, fork to start a
   * new thread, search). Clicking emits `toolbarAction({id})`.
   * Empty by default — the toolbar row only renders if any of
   * `toolbarStart`, `toolbarEnd`, `routingLabel` or `contextLabel` is set.
   */
  readonly toolbarStart = input<readonly ChatToolbarItem[]>([]);
  /** Right-side toolbar items (e.g. `/task` quick action). */
  readonly toolbarEnd = input<readonly ChatToolbarItem[]>([]);
  /**
   * Optional "what this chat is about" chip, left-aligned in the toolbar
   * row — e.g. "acme-website · Fix login redirect". The chat does not
   * interpret the string, so hosts are free to fold in whatever they have
   * (project, task, ticket, branch…) or omit it entirely: null (the
   * default) renders nothing, since not every host has a project/task to
   * bind a chat to.
   */
  readonly contextLabel = input<string | null>(null);
  /**
   * Optional project/location context rendered by the standard composer
   * footer. Prefer this typed API over projecting a custom footer fragment.
   */
  readonly composerContext = input<ChatComposerContext | null>(null);
  /**
   * Routing/status chip rendered right-aligned in the toolbar row,
   * e.g. "routing: Codex (Claude paused)". The chat does not interpret
   * the string; it is just an at-a-glance affordance for the host to
   * surface which model/agent will receive the next submit.
   */
  readonly routingLabel = input<string | null>(null);

  /** Emitted when the user clicks a toolbar button by id. */
  readonly toolbarAction = output<{ id: string }>();
  /** Emitted with the chip id when the user requests that a context item be removed. */
  readonly contextAttachmentRemoved = output<string>();
  /** Emitted when the user asks the host to add a context item. */
  readonly contextAttachmentAddRequested = output<void>();

  /**
   * When true, only the rows inside (or near) the scroll viewport are
   * rendered — top/bottom spacer divs hold the rest of the scroll
   * height so the scroll bar reflects the full timeline. Stays at ~150
   * DOM nodes regardless of how many thousand turns the chat carries.
   *
   * Off by default to keep small-N hosts simple. Hosts with deep
   * history (project chat, long-running task chats) should switch it
   * on so the chat can grow without the browser stalling.
   */
  readonly virtualised = input<boolean>(false);
  /** Estimated row height in px. Tuned for typical turns + event cards. */
  readonly virtualRowHeightPx = input<number>(120);
  /** Over-scan rows above + below the viewport to smooth the scroll. */
  readonly virtualBufferRows = input<number>(20);

  readonly submitMessage = output<ChatSubmitEvent>();
  /**
   * Offer a Stop action while {@link pending}. When true and a reply is
   * pending, the Send button becomes Stop (accessible name "Stop reply") and
   * Esc in the composer requests a stop. Stop stays available even while
   * {@link disabled}, because hosts commonly lock the draft during a reply.
   */
  readonly stoppable = input<boolean>(false);
  /** Visible label of the Stop button. */
  readonly stopLabel = input<string>('Stop');
  /** Emitted once per Stop click or Esc press while a stoppable reply is pending. */
  readonly stopRequested = output<void>();
  /** True while the composer's primary action is Stop instead of Send. */
  readonly showStop = computed(() => this.pending() && this.capabilities().interrupt);

  /**
   * Keep the composer usable while a reply is pending. Submitting during a
   * pending reply then emits {@link followUpQueued} instead of
   * {@link submitMessage}, and the draft stays editable even when the host
   * set {@link disabled} for the duration of the reply.
   */
  readonly allowInputWhilePending = input<boolean>(false);
  /** Visible label of the submit button while it queues a follow-up. */
  readonly queueLabel = input<string>('Queue');
  /**
   * Follow-ups the host has queued, oldest first. The composer renders them
   * above the draft with Send now, Edit and Remove; the host owns the list
   * (see `enqueueFollowUp` and friends in `coding-agent-chat/core`).
   */
  readonly queuedFollowUps = input<readonly ChatQueuedFollowUp[]>([]);
  /** A draft submitted while pending; the host appends it to its queue. */
  readonly followUpQueued = output<ChatQueuedFollowUp>();
  /** Send this queued follow-up now instead of waiting for the turn to end. */
  readonly followUpSendNow = output<ChatFollowUpRef>();
  /** New text for a queued follow-up; its position stays the same. */
  readonly followUpEdited = output<ChatFollowUpEdit>();
  /** Remove a queued follow-up without sending it. */
  readonly followUpRemoved = output<ChatFollowUpRef>();
  /**
   * What the host's CLI can do with a message typed during a running turn.
   * Missing fields default to `{ steer: false, queue: true, interrupt:
   * stoppable }`, which is the 0.6.0 behaviour.
   */
  readonly followUpCapabilities = input<Partial<ChatFollowUpCapabilities> | null>(null);
  /**
   * Hint under the composer while a turn runs and Enter steers. Null uses
   * the default text; an empty string hides the hint.
   */
  readonly steerHint = input<string | null>(null);
  /**
   * Hint under the composer while a turn runs and Enter queues. Null uses
   * the default text; an empty string hides the hint.
   */
  readonly queueHint = input<string | null>(null);
  /** A draft to hand into the running turn (Enter while pending, `steer` on). */
  readonly followUpSteer = output<ChatFollowUpSteer>();
  /** Send a not-delivered follow-up again. */
  readonly followUpRetry = output<ChatFollowUpRef>();

  // ── Participants (0.8.0) ───────────────────────────────────────────────
  /**
   * Participants offered when the user types `@`. The list filters by
   * handle, name and role; a candidate with `disabledReason` shows the reason
   * and cannot be chosen. The same list feeds the recipient menu.
   */
  readonly mentionCandidates = input<readonly ChatMentionCandidate[]>([]);
  /** Emitted once per completed `@handle` with the chosen participant's id. */
  readonly mentionInserted = output<ChatMentionInserted>();
  /**
   * Who receives the next message. Null addresses the Studio chat. The
   * recipient chip above the input shows it whenever a recipient or mention
   * candidates are set.
   */
  readonly recipient = input<ChatParticipant | null>(null);
  /** Why {@link recipient} answers; shown on the chip as `To @handle · reason`. */
  readonly recipientReason = input<string>('');
  /** Label of the recipient entry without a participant. */
  readonly studioChatLabel = input<string>('Studio chat');
  /** Emitted once per recipient change from the chip menu; `null` is the Studio chat. */
  readonly recipientChanged = output<ChatRecipientChange>();
  /** True when the recipient chip is shown. */
  readonly showRecipientChip = computed(
    () => this.recipient() !== null || this.mentionCandidates().length > 0,
  );
  /** The `@` query at the caret, or null when no mention is being typed. */
  readonly mentionQuery = signal<MentionQuery | null>(null);
  /** Index of the highlighted entry in {@link mentionResults}. */
  readonly mentionActiveIndex = signal(0);
  /** Candidates matching the current `@` query. */
  readonly mentionResults = computed<ChatMentionCandidate[]>(() => {
    const query = this.mentionQuery();
    if (query === null) return [];
    return filterMentionCandidates(this.mentionCandidates(), query.query);
  });
  /** True while the `@` suggestion list is open. */
  readonly mentionOpen = computed(() => this.mentionResults().length > 0);
  /** DOM id of the highlighted suggestion, for `aria-activedescendant`. */
  readonly mentionActiveId = computed(() =>
    this.mentionOpen() ? `${this.mentionListId}-${this.mentionActiveIndex()}` : null,
  );
  /** The effective capabilities after defaults. */
  readonly capabilities = computed(() =>
    resolveFollowUpCapabilities(this.followUpCapabilities(), this.stoppable()),
  );
  /** True while a pending turn takes follow-ups (steer or queue). */
  readonly queueing = computed(() => this.pending() && this.allowInputWhilePending());
  /** True while Enter hands the draft into the running turn. */
  readonly steering = computed(() => this.queueing() && this.capabilities().steer);
  /** True while Tab and the Queue action hold the draft for the next turn. */
  readonly canQueueDuringTurn = computed(
    () => this.queueing() && canQueueFollowUp(this.capabilities()),
  );
  /** The one-line key hint under the composer while a turn runs, or null. */
  readonly pendingHint = computed<string | null>(() => {
    if (!this.queueing()) return null;
    const custom = this.steering() ? this.steerHint() : this.queueHint();
    if (custom !== null) return custom.trim() || null;
    if (!this.steering()) return 'Enter: after this turn';
    return this.canQueueDuringTurn()
      ? 'Enter: into the running turn · Tab: after this turn'
      : 'Enter: into the running turn';
  });
  /** True when every listed follow-up only waits (the 0.6.0 "Queued" title). */
  readonly allFollowUpsQueued = computed(() =>
    this.queuedFollowUps().every((item) => (item.delivery ?? 'queued') === 'queued'),
  );
  /** Polite announcement of the latest delivery-state changes. */
  readonly followUpAnnouncement = signal('');
  /** Delivery state per id as last seen; null before the first list arrives. */
  private announcedDelivery: Map<string, ChatFollowUpDelivery | undefined> | null = null;
  private readonly followUpAnnounceEffect = effect(() => {
    const items = this.queuedFollowUps();
    untracked(() => this.announceDeliveryChanges(items));
  });
  /** Draft lock: the host's `disabled`, lifted while follow-ups can be queued. */
  readonly composerLocked = computed(() => this.disabled() && !this.queueing());
  /** Id of the queued follow-up being edited inline, if any. */
  readonly editingFollowUpId = signal<string | null>(null);
  /** Draft text of the inline follow-up editor. */
  readonly followUpEditDraft = signal('');
  /** Per-instance id so two composers on one page label their own queue. */
  readonly queueTitleId = `cac-chat-queue-${++chatInstanceCounter}`;
  /** Per-instance id of the key hint, referenced by the textarea. */
  readonly pendingHintId = `${this.queueTitleId}-hint`;
  /** Per-instance id of the `@` suggestion list. */
  readonly mentionListId = `${this.queueTitleId}-mentions`;
  /**
   * Slice E: emitted when the user clicks an inline event card's
   * action affordance (e.g. "Open task" on a /bug confirmation card).
   * The host uses the event id to look up the right payload it queued
   * and routes the click in-app rather than via a new browser tab.
   */
  readonly eventAction = output<{ eventId: string }>();

  // ── Built-in composer-footer controls ──────────────────────────────────
  // Policy: show-by-default. Each control renders in the composer footer as
  // soon as the host supplies its data (the model catalog comes from the
  // backend), and can be turned off per control via the matching `show*`
  // flag. The footer itself remains visible for the standard composer actions.

  /** Model / CLI / thinking selector config. Non-null shows the selector. */
  readonly modelControl = input<ChatModelControl | null>(null);
  /** Turn the model selector off even when {@link modelControl} is provided. */
  readonly showModelControl = input<boolean>(true);
  /** Permission-mode select config. Non-empty options show the control. */
  readonly permissionControl = input<ChatPermissionControl | null>(null);
  /** Turn the permission select off even when {@link permissionControl} is provided. */
  readonly showPermissionControl = input<boolean>(true);
  /** Context-window usage snapshot. Non-null shows the context ring. */
  readonly contextUsage = input<ChatContextUsage | null>(null);
  /** True while the host is capturing a fresh context snapshot. */
  readonly contextBusy = input<boolean>(false);
  /** Turn the context ring off even when {@link contextUsage} is provided. */
  readonly showContextRing = input<boolean>(true);

  /** Atomic model/CLI/thinking commit from the built-in selector. */
  readonly modelCommit = output<ChatModelSelection>();
  /** The built-in selector asks the host to (re)load a CLI's catalog. */
  readonly modelCatalogRequested = output<string>();
  /** The built-in selector's explicit Refresh affordance. */
  readonly modelRefreshRequested = output<string>();
  /** The built-in context ring asks the host to capture a fresh snapshot. */
  readonly contextRefreshRequested = output<void>();
  /** The built-in permission select's chosen mode id. */
  readonly permissionChange = output<string>();

  readonly showModelSelector = computed<boolean>(
    () => this.showModelControl() && this.modelControl() !== null,
  );
  readonly showPermissionSelect = computed<boolean>(
    () => this.showPermissionControl() && (this.permissionControl()?.options?.length ?? 0) > 0,
  );
  readonly showContextIndicator = computed<boolean>(
    () => this.showContextRing() && this.contextUsage() !== null,
  );

  readonly drafts = signal<ChatDraftAttachment[]>([]);
  readonly attachmentError = signal<string | null>(null);
  readonly stickToBottom = signal(true);
  readonly isDragging = signal(false);
  /** Per-event-id override: ids of events the user has expanded. */
  readonly expandedEventIds = signal<ReadonlySet<string>>(new Set());

  draftText = '';

  private readonly bodyRef = viewChild<ElementRef<HTMLDivElement>>('body');
  private readonly latestAnchorRef = viewChild<ElementRef<HTMLElement>>('latestAnchor');
  private readonly inputRef = viewChild<ElementRef<HTMLTextAreaElement>>('input');
  private readonly fileInputRef = viewChild<ElementRef<HTMLInputElement>>('fileInput');

  private scrollFrame: number | null = null;
  private suppressScrollEvent = false;
  private latestIntersectionObserver: IntersectionObserver | null = null;
  private observedBody: HTMLElement | null = null;
  private observedLatestAnchor: HTMLElement | null = null;
  private lastScrollTop = 0;

  /**
   * Chat phases derived from the merged message stream. The chat
   * component already orders by timestamp; we feed the same source
   * directly into the grouping helper so the dividers line up exactly
   * with what the verbatim feed shows.
   */
  readonly phases = computed<ChatPhase[]>(() => {
    const input: PhaseInputMessage[] = this.messages().map((m) => ({
      id: m.id,
      ts: m.timestamp,
      author: m.role,
    }));
    return groupIntoPhases(input);
  });

  /**
   * Super-phases — outer grouping. A new super-phase opens when there
   * is an idle gap of ≥ 15 min between two phases (rule lives in
   * {@link groupIntoSuperPhases}). All phases otherwise belong to the
   * same super-phase, so a single active conversation just paints one
   * "Session" header at the top.
   */
  readonly superPhases = computed<SuperPhase[]>(() => groupIntoSuperPhases(this.phases()));

  /** First index of the rendered() slice that the template should draw
   *  when virtualisation is on. */
  readonly visibleStart = signal<number>(0);
  /** Exclusive end index of the visible slice (clamped to length). */
  readonly visibleEnd = signal<number>(50);

  readonly rendered = computed<RenderedItem[]>(() => {
    const expandedEvents = this.expandedEventIds();
    // F7: cutoff = start ts of the latest super-phase. Errors before
    // this point belong to a previous session and render dimmed so
    // the operator can tell historical failures apart from a live one.
    const superPhases = this.superPhases();
    const staleCutoffMs =
      superPhases.length > 0
        ? Date.parse(superPhases[superPhases.length - 1].startTs)
        : Number.NEGATIVE_INFINITY;
    const isStaleError = (ts: string, hasError: boolean): boolean => {
      if (!hasError) return false;
      const t = Date.parse(ts);
      return Number.isFinite(t) && Number.isFinite(staleCutoffMs) && t < staleCutoffMs;
    };
    const messageItems: RenderedItem[] = this.messages().map((message) => {
      // Every chat turn can carry Markdown. Route all roles through the
      // canonical <app-markdown> renderer so operator-pasted tables/lists and
      // orchestrator replies render with the same GFM, code, link, and
      // sanitisation path used elsewhere.
      const provenanceChips = this.messageProvenanceChips(message);
      return {
        kind: 'message',
        id: message.id,
        timestamp: message.timestamp,
        formattedTime: this.formatTime(message.timestamp),
        message,
        provenanceChips,
        metadataChips:
          message.role === 'agent' || message.role === 'orchestrator'
            ? turnMetadataSourceChips(message, this.metadataOptions())
            : [],
        staleError: isStaleError(message.timestamp, !!message.error),
        showHeader: true,
      };
    });
    const eventItems: RenderedItem[] = this.events().map((event) => ({
      kind: 'event',
      id: event.id,
      timestamp: event.timestamp,
      formattedTime: this.formatTime(event.timestamp),
      icon: this.eventIcon(event),
      label: this.eventLabel(event),
      event,
      hasDetail: !!event.detail,
      expanded: expandedEvents.has(event.id),
      staleError: isStaleError(
        event.timestamp,
        event.severity === 'error' || event.severity === 'warn',
      ),
    }));
    // F15: phase / super-phase dividers no longer render inline in the
    // chat stream — in the orchestrator chat every "phase" is a single
    // Q-A pair, so the bracket is visual noise. The `phases()` and
    // `superPhases()` computed signals stay alive: they still drive
    // the F7 stale-error cutoff above, and the verbose-debug overlay's
    // Phases tab computes its own grouping over the same shape.
    const merged = mergeByTimestamp(messageItems, eventItems);
    // Consecutive bubbles of the same author share one header. Any other row
    // in between (an event or a notice) starts a new header.
    let previous: RenderedItem | null = null;
    for (const item of merged) {
      if (
        item.kind === 'message' &&
        item.message.author &&
        previous?.kind === 'message' &&
        previous.message.presentation !== 'notice' &&
        item.message.presentation !== 'notice' &&
        sameParticipant(previous.message.author, item.message.author)
      ) {
        item.showHeader = false;
      }
      previous = item;
    }
    return merged;
  });

  /**
   * Rendered() slice the template actually loops over when virtualised
   * mode is on. In non-virtualised mode this just returns the full
   * rendered() array — callers can use it unconditionally.
   */
  readonly windowedItems = computed<RenderedItem[]>(() => {
    const items = this.rendered();
    if (!this.virtualised()) return items;
    const start = Math.max(0, Math.min(this.visibleStart(), items.length));
    const end = Math.max(start, Math.min(this.visibleEnd(), items.length));
    return items.slice(start, end);
  });
  /** Top-spacer height keeping scroll position correct in virtual mode. */
  readonly topSpacerPx = computed<number>(() => {
    if (!this.virtualised()) return 0;
    return Math.max(0, this.visibleStart()) * this.virtualRowHeightPx();
  });
  /** Bottom-spacer height for rows below the visible window. */
  readonly bottomSpacerPx = computed<number>(() => {
    if (!this.virtualised()) return 0;
    const total = this.rendered().length;
    return Math.max(0, total - this.visibleEnd()) * this.virtualRowHeightPx();
  });

  /**
   * Keep visibleEnd within bounds as rendered() grows (new turns
   * arrive) and seed the visible window when virtualisation is first
   * enabled. The actual scroll-driven update happens inside
   * onBodyScroll; this effect just makes sure the initial slice is
   * sensible and that pushing new messages doesn't leave visibleEnd
   * pointing past the array.
   */
  private readonly virtualBoundsEffect = effect(() => {
    if (!this.virtualised()) return;
    const total = this.rendered().length;
    const buffer = this.virtualBufferRows();
    const sticky = this.stickToBottom();
    untracked(() => {
      // When the user is at the bottom (sticky), keep visibleEnd at the
      // end so new turns appear without manual scroll. Otherwise clamp.
      if (sticky) {
        const winSize = Math.max(50, this.visibleEnd() - this.visibleStart());
        this.visibleEnd.set(total);
        this.visibleStart.set(Math.max(0, total - winSize));
      } else {
        this.visibleEnd.set(Math.min(this.visibleEnd(), total));
        this.visibleStart.set(Math.min(this.visibleStart(), Math.max(0, total - buffer)));
      }
    });
  });

  private readonly autoScrollEffect = effect(() => {
    this.messages();
    this.events();
    this.pending();
    if (!this.stickToBottom()) return;
    this.scheduleScrollToBottom();
  });

  ngAfterViewInit(): void {
    this.observeLatestAnchor();
    this.scheduleScrollToBottom();
  }

  ngOnDestroy(): void {
    if (this.scrollFrame !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.scrollFrame);
    }
    this.latestIntersectionObserver?.disconnect();
    this.latestIntersectionObserver = null;
    this.observedBody = null;
    this.observedLatestAnchor = null;
    for (const draft of this.drafts()) URL.revokeObjectURL(draft.previewUrl);
    this.autoScrollEffect.destroy();
    this.virtualBoundsEffect.destroy();
    this.followUpAnnounceEffect.destroy();
  }

  canSend(): boolean {
    return this.draftText.trim().length > 0 || this.drafts().length > 0;
  }

  attachmentUrl(ref: ChatAttachmentRef): string | null {
    return ref.kind === 'unavailable' ? null : ref.url || null;
  }

  attachmentStatus(ref: ChatAttachmentRef): string | null {
    if (ref.kind === 'unavailable') return `Unavailable: ${ref.reason}`;
    if (ref.kind === 'stored' && !ref.url) return 'Stored attachment; preview URL not loaded';
    return null;
  }

  attachmentKey(ref: ChatAttachmentRef): string {
    if (ref.kind === 'stored') return ref.relativePath;
    if (ref.kind === 'unavailable') return ref.legacyUrl ?? `unavailable:${ref.alt}`;
    return ref.url;
  }

  roleLabel(role: ChatRole): string {
    switch (role) {
      case 'user':
        return 'You';
      case 'agent':
        return 'Agent';
      case 'orchestrator':
        return '⚙ Orchestrator';
      case 'system':
        return 'System';
    }
  }

  formatTime(iso: string): string {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return iso;
    }
  }

  formatDateTime(iso: string): string {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      return d.toLocaleString([], {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
    } catch {
      return iso;
    }
  }

  onSubmit(event: Event): void {
    event.preventDefault();
    this.submitDraft(this.steering() ? 'steer' : 'queue');
  }

  /** Queue the draft for the next turn (Tab or the Queue action while pending). */
  queueDraft(event?: Event): void {
    event?.preventDefault();
    if (!this.canQueueDuringTurn()) return;
    this.submitDraft('queue');
  }

  /**
   * Hand the draft over. While a turn is pending it becomes a follow-up in
   * the given mode; otherwise it is a normal `submitMessage`.
   */
  private submitDraft(mode: 'steer' | 'queue'): void {
    if (this.composerLocked() || !this.canSend()) return;
    const text = this.draftText.trim();
    const attachments = this.drafts();
    if (this.queueing() && mode === 'steer') {
      this.followUpSteer.emit({ id: createFollowUpId(), text, attachments });
    } else if (this.queueing()) {
      this.followUpQueued.emit({
        id: createFollowUpId(),
        text,
        attachments,
        queuedAt: new Date().toISOString(),
      });
    } else {
      this.submitMessage.emit({ text, attachments });
    }
    this.draftText = '';
    this.closeMentions();
    this.drafts.set([]);
    this.attachmentError.set(null);
    this.stickToBottom.set(true);
    queueMicrotask(() => this.inputRef()?.nativeElement.focus());
  }

  /**
   * Add a prefilled line to the draft and focus the input with the caret at
   * its end: an empty draft becomes the line, otherwise the line starts on a
   * new line below the existing text. Hosts call it for click comments
   * (`<cac-artifact-panel>`'s `commentTarget`) or any other prefill.
   */
  insertDraftLine(line: string): void {
    const textarea = this.inputRef()?.nativeElement;
    const next = appendDraftLine(textarea?.value ?? this.draftText, line);
    this.draftText = next;
    if (textarea) textarea.value = next;
    this.closeMentions();
    this.changeDetector.markForCheck();
    const focus = (): void => {
      const input = this.inputRef()?.nativeElement;
      if (!input) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    };
    focus();
    // The input may only become visible after the next render (for example
    // when a narrow workspace switches from the Artifacts tab back to the
    // conversation), so focus once more after it.
    afterNextRender(focus, { injector: this.injector });
  }

  sendFollowUpNow(item: ChatQueuedFollowUp): void {
    if (this.editingFollowUpId() === item.id) this.cancelFollowUpEdit();
    this.followUpSendNow.emit({ id: item.id });
  }

  retryFollowUp(item: ChatQueuedFollowUp): void {
    this.followUpRetry.emit({ id: item.id });
  }

  /** Visible label of a follow-up's delivery state; null for a plain 0.6.0 item. */
  followUpStateLabel(item: ChatQueuedFollowUp): string | null {
    return item.delivery ? FOLLOW_UP_STATE_LABELS[item.delivery] : null;
  }

  private announceDeliveryChanges(items: readonly ChatQueuedFollowUp[]): void {
    const previous = this.announcedDelivery;
    this.announcedDelivery = new Map(items.map((item) => [item.id, item.delivery]));
    // The first list is the starting point, not a change.
    if (previous === null) return;
    const lines: string[] = [];
    for (const item of items) {
      if (!item.delivery || previous.get(item.id) === item.delivery) continue;
      const reason = item.delivery === 'not-delivered' && item.reason ? ` (${item.reason})` : '';
      lines.push(
        `${FOLLOW_UP_STATE_LABELS[item.delivery]}: ${this.followUpExcerpt(item)}${reason}`,
      );
    }
    if (lines.length > 0) this.followUpAnnouncement.set(lines.join('. '));
  }

  removeFollowUp(item: ChatQueuedFollowUp): void {
    if (this.editingFollowUpId() === item.id) this.cancelFollowUpEdit();
    this.followUpRemoved.emit({ id: item.id });
  }

  startFollowUpEdit(item: ChatQueuedFollowUp): void {
    this.editingFollowUpId.set(item.id);
    this.followUpEditDraft.set(item.text);
  }

  cancelFollowUpEdit(): void {
    this.editingFollowUpId.set(null);
    this.followUpEditDraft.set('');
  }

  /** Emit the edited text once; unchanged or empty text just closes the editor. */
  saveFollowUpEdit(item: ChatQueuedFollowUp): void {
    const text = this.followUpEditDraft().trim();
    if (!text) return;
    this.cancelFollowUpEdit();
    if (text !== item.text) this.followUpEdited.emit({ id: item.id, text });
  }

  onFollowUpEditKeydown(event: KeyboardEvent, item: ChatQueuedFollowUp): void {
    // Keep the keys inside the inline editor: Esc must not stop the reply and
    // arrows must not drive host navigation.
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.cancelFollowUpEdit();
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.saveFollowUpEdit(item);
    }
  }

  onFollowUpEditInput(event: Event): void {
    this.followUpEditDraft.set((event.target as HTMLTextAreaElement).value);
  }

  /** Short one-line excerpt used in the queued item's accessible names. */
  followUpExcerpt(item: ChatQueuedFollowUp): string {
    const line = item.text.replace(/\s+/g, ' ').trim();
    return line.length > 40 ? `${line.slice(0, 39)}…` : line;
  }

  /** Ask the host to stop the pending reply. No-op unless Stop is shown. */
  requestStop(event?: Event): void {
    if (!this.showStop()) return;
    event?.preventDefault();
    event?.stopPropagation();
    this.stopRequested.emit();
  }

  onInputKeydown(event: KeyboardEvent): void {
    if (this.mentionOpen() && !event.isComposing && this.onMentionKeydown(event)) return;

    if (event.key === 'Escape' && !event.isComposing && this.showStop()) {
      this.requestStop(event);
      return;
    }

    // Keep vertical-arrow editing/history behaviour native to the composer,
    // while preventing an embedding host from also treating the key as
    // board, tab, or list navigation.
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.stopPropagation();
      return;
    }

    // Tab while a turn runs queues the draft for the next turn. With an empty
    // draft (or when queueing is not possible) Tab moves focus as usual, so
    // keyboard users are never trapped in the composer.
    if (event.key === 'Tab') {
      if (
        event.shiftKey ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.isComposing ||
        !this.canQueueDuringTurn() ||
        !this.canSend()
      ) {
        return;
      }
      this.queueDraft(event);
      return;
    }

    // Enter to send, Shift+Enter for newline. Ctrl/Cmd+Enter also sends so the
    // user can submit even from inside a multi-line draft without losing the
    // newline shortcut.
    if (event.key !== 'Enter') return;
    if (event.shiftKey) return;
    if (event.isComposing) return;
    event.preventDefault();
    this.onSubmit(event);
  }

  /** Re-read the `@` query at the caret after the draft or caret changed. */
  updateMentionQuery(): void {
    const textarea = this.inputRef()?.nativeElement;
    if (!textarea || this.mentionCandidates().length === 0) {
      this.closeMentions();
      return;
    }
    const caret = textarea.selectionStart ?? textarea.value.length;
    const end = textarea.selectionEnd ?? caret;
    const query = caret === end ? findMentionQuery(textarea.value, caret) : null;
    const previous = this.mentionQuery();
    if (query?.start !== previous?.start || query?.query !== previous?.query) {
      this.mentionActiveIndex.set(0);
    }
    this.mentionQuery.set(query);
  }

  closeMentions(): void {
    this.mentionQuery.set(null);
    this.mentionActiveIndex.set(0);
  }

  /** Keys of the open `@` list. Returns true when the key was handled. */
  private onMentionKeydown(event: KeyboardEvent): boolean {
    const count = this.mentionResults().length;
    switch (event.key) {
      case 'ArrowDown':
        this.mentionActiveIndex.update((index) => (index + 1) % count);
        break;
      case 'ArrowUp':
        this.mentionActiveIndex.update((index) => (index - 1 + count) % count);
        break;
      case 'Enter':
      case 'Tab':
        if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return false;
        // A disabled candidate cannot be chosen; the key does nothing else
        // either, so Enter never sends a half-typed mention.
        this.chooseMention(this.mentionActiveIndex());
        break;
      case 'Escape':
        this.closeMentions();
        break;
      default:
        return false;
    }
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  /** Insert the mention at `index` of the list; disabled candidates are refused. */
  chooseMention(index: number): void {
    const candidate = this.mentionResults()[index];
    const query = this.mentionQuery();
    const textarea = this.inputRef()?.nativeElement;
    if (!candidate || !query || !textarea || candidate.disabledReason) return;
    const caret = query.start + 1 + query.query.length;
    const next = insertMention(textarea.value, query.start, caret, candidate);
    this.draftText = next.text;
    textarea.value = next.text;
    textarea.setSelectionRange(next.caret, next.caret);
    this.closeMentions();
    this.mentionInserted.emit({ participantId: candidate.id });
    textarea.focus();
  }

  /** Mouse choice keeps the focus in the textarea. */
  onMentionMousedown(event: MouseEvent, index: number): void {
    event.preventDefault();
    this.mentionActiveIndex.set(index);
    this.chooseMention(index);
  }

  /** `@handle` of a participant, or its name when it has none. */
  mention(participant: ChatParticipant): string {
    return participantMention(participant);
  }

  onPaste(event: ClipboardEvent): void {
    if (!this.allowAttachments()) return;
    const file = imageFromClipboard(event.clipboardData);
    if (!file) return;
    event.preventDefault();
    this.addAttachment(file);
  }

  onDragOver(event: DragEvent): void {
    if (!this.allowAttachments()) return;
    if (!event.dataTransfer) return;
    if (!Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
    this.isDragging.set(true);
  }

  onDragLeave(event: DragEvent): void {
    if (event.target !== event.currentTarget) return;
    this.isDragging.set(false);
  }

  onDrop(event: DragEvent): void {
    this.isDragging.set(false);
    if (!this.allowAttachments()) return;
    const files = Array.from(event.dataTransfer?.files ?? []).filter((f) =>
      f.type.startsWith('image/'),
    );
    if (files.length === 0) return;
    event.preventDefault();
    for (const file of files) this.addAttachment(file);
  }

  triggerFilePicker(): void {
    this.fileInputRef()?.nativeElement.click();
  }

  onFileInputChange(event: Event): void {
    const target = event.target as HTMLInputElement;
    const files = Array.from(target.files ?? []);
    for (const file of files) {
      if (file.type.startsWith('image/')) this.addAttachment(file);
    }
    target.value = '';
  }

  removeDraftAttachment(id: string): void {
    const list = this.drafts();
    const found = list.find((a) => a.id === id);
    if (found) URL.revokeObjectURL(found.previewUrl);
    this.drafts.set(list.filter((a) => a.id !== id));
  }

  private addAttachment(file: File): void {
    if (file.size > this.maxAttachmentBytes()) {
      const mb = Math.round(this.maxAttachmentBytes() / (1024 * 1024));
      this.attachmentError.set(`Image too large (max ${mb} MB).`);
      return;
    }
    this.attachmentError.set(null);
    const id = makeId();
    const alt = deriveAlt(file);
    const previewUrl = URL.createObjectURL(file);
    this.drafts.set([...this.drafts(), { id, file, alt, previewUrl }]);
  }

  onBodyScroll(): void {
    if (this.suppressScrollEvent) return;
    const el = this.bodyRef()?.nativeElement;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= 24;
    const movedUp = el.scrollTop < this.lastScrollTop - 1;
    this.lastScrollTop = el.scrollTop;
    if (nearBottom) {
      this.stickToBottom.set(true);
    } else if (movedUp) {
      // Only an actual upward move releases following. Async content growth
      // can widen distanceFromBottom without user intent; the latest-anchor
      // observer will correct that layout shift while sticky remains true.
      this.stickToBottom.set(false);
    }
    const sticky = this.stickToBottom();

    if (!this.virtualised()) return;
    const total = this.rendered().length;
    if (sticky) {
      // At the bottom: the window is owned by virtualBoundsEffect, which
      // pins it to the tail. Do NOT re-derive it from scrollTop here. The
      // row-height estimate (virtualRowHeightPx) is much taller than short
      // orchestrator turns, so a scroll-derived window would land a phantom
      // bottom spacer under the freshly loaded tail and push it out of the
      // viewport — the "content vanishes after load, reappears on scroll"
      // bug (ASS-613 sibling). Scroll-anchoring reflow during the side-sheet
      // open animation, async markdown growth, or the programmatic pin's own
      // event all fire a scroll while sticky; keep the tail pinned for each.
      const winSize = Math.max(50, this.visibleEnd() - this.visibleStart());
      this.visibleEnd.set(total);
      this.visibleStart.set(Math.max(0, total - winSize));
      return;
    }
    const rowH = Math.max(1, this.virtualRowHeightPx());
    const buffer = this.virtualBufferRows();
    const firstVisibleRow = Math.floor(el.scrollTop / rowH);
    const visibleRows = Math.ceil(el.clientHeight / rowH);
    const start = Math.max(0, firstVisibleRow - buffer);
    const end = Math.min(total, firstVisibleRow + visibleRows + buffer);
    this.visibleStart.set(start);
    this.visibleEnd.set(end);
  }

  jumpToBottom(): void {
    this.stickToBottom.set(true);
    // This is an explicit user action, so land on the newest rendered row in
    // the click turn. The queued pass remains for lazy content that settles
    // after the browser's next layout.
    this.pinToBottom();
    this.scheduleScrollToBottom();
  }

  onEventAction(event: Event, eventId: string): void {
    event.preventDefault();
    event.stopPropagation();
    this.eventAction.emit({ eventId });
  }

  onToolbarAction(id: string): void {
    this.toolbarAction.emit({ id });
  }

  /** True when at least one of the toolbar slots has content. */
  readonly toolbarVisible = computed<boolean>(() => {
    return (
      this.toolbarStart().length > 0 ||
      this.toolbarEnd().length > 0 ||
      this.contextLabel() !== null ||
      this.routingLabel() !== null
    );
  });

  toggleEventExpanded(eventId: string): void {
    const next = new Set(this.expandedEventIds());
    if (next.has(eventId)) {
      next.delete(eventId);
    } else {
      next.add(eventId);
    }
    this.expandedEventIds.set(next);
  }

  private messageProvenanceChips(message: ChatMessage): readonly MessageProvenanceChip[] {
    const provenance = message.provenance ?? null;
    if (!provenance) return [];
    const chips: MessageProvenanceChip[] = [];
    const cli = this.cleanText(provenance.cli);
    const provider = this.cleanText(provenance.provider);
    const model = this.cleanText(provenance.model);
    const thinkingLevel = this.cleanText(provenance.thinkingLevel);
    const totalTokens = this.totalTokens(provenance.tokenUsage);
    const duration = this.formatDuration(provenance.durationMs);

    if (cli) chips.push({ label: 'CLI', value: cli });
    if (provider && provider !== cli) chips.push({ label: 'Provider', value: provider });
    if (model) chips.push({ label: 'Model', value: this.shortModel(model), tooltip: model });
    if (thinkingLevel) chips.push({ label: 'Think', value: thinkingLevel });
    if (totalTokens !== null)
      chips.push({
        label: 'Tokens',
        value: this.formatCompactNumber(totalTokens),
        tooltip: this.formatTokenTooltip(provenance.tokenUsage),
      });
    if (duration)
      chips.push({
        label: 'Duration',
        value: duration,
        tooltip: this.formatDurationTooltip(provenance.durationMs),
      });
    return chips;
  }

  private messageDetailRows(message: ChatMessage): readonly MessageDetailRow[] {
    const provenance = message.provenance ?? null;
    const rows: MessageDetailRow[] = [];
    if (message.timestamp) {
      rows.push({
        label: 'Timestamp',
        value: this.formatDateTime(message.timestamp),
        copyText: message.timestamp,
        mono: true,
      });
    }
    if (provenance) {
      const taskBits = [
        this.cleanText(provenance.taskKey),
        this.cleanText(provenance.taskId),
        this.cleanText(provenance.project),
      ].filter((bit): bit is string => !!bit);
      if (taskBits.length > 0) {
        rows.push({
          label: 'Task',
          value: taskBits.join(' · '),
          copyText: taskBits.join(' | '),
          mono: false,
        });
      }

      const contextBits = [
        this.cleanText(provenance.contextKey),
        this.cleanText(provenance.contextType),
      ].filter((bit): bit is string => !!bit);
      if (contextBits.length > 0) {
        rows.push({
          label: 'Context',
          value: contextBits.join(' · '),
          copyText: contextBits.join(' | '),
          mono: false,
        });
      }

      const cliBits = [this.cleanText(provenance.cli), this.cleanText(provenance.provider)].filter(
        (bit): bit is string => !!bit,
      );
      if (cliBits.length > 0) {
        rows.push({
          label: 'CLI',
          value: cliBits.join(' · '),
          copyText: cliBits.join(' | '),
        });
      }

      const model = this.cleanText(provenance.model);
      if (model) {
        rows.push({ label: 'Model', value: model, copyText: model, mono: true });
      }

      const thinkingLevel = this.cleanText(provenance.thinkingLevel);
      if (thinkingLevel) {
        rows.push({ label: 'Thinking', value: thinkingLevel, copyText: thinkingLevel });
      }

      const tokenUsage = provenance.tokenUsage ?? null;
      if (tokenUsage) {
        const tokenBits = [
          this.formatTokenMetric('input', tokenUsage.inputTokens),
          this.formatTokenMetric('output', tokenUsage.outputTokens),
          this.formatTokenMetric('reasoning', tokenUsage.reasoningTokens),
        ].filter((bit): bit is string => !!bit);
        const total = this.totalTokens(tokenUsage);
        const tokenSummary =
          total !== null ? `${this.formatCount(total)} total` : tokenBits.join(' · ');
        rows.push({
          label: 'Tokens',
          value: tokenSummary || 'Unavailable',
          copyText: [
            total !== null ? `total=${total}` : null,
            tokenBits.join(' '),
            tokenUsage.cost !== undefined && tokenUsage.cost !== null
              ? `cost=$${tokenUsage.cost.toFixed(4)}`
              : null,
          ]
            .filter((bit): bit is string => !!bit)
            .join(' | '),
        });
        if (tokenUsage.cost !== undefined && tokenUsage.cost !== null) {
          rows.push({
            label: 'Cost',
            value: `$${tokenUsage.cost.toFixed(4)}`,
            copyText: `$${tokenUsage.cost.toFixed(4)}`,
          });
        }
      }

      if (provenance.durationMs !== undefined && provenance.durationMs !== null) {
        rows.push({
          label: 'Duration',
          value: this.formatDuration(provenance.durationMs),
          copyText: this.formatDurationTooltip(provenance.durationMs),
        });
      }

      const turnId = this.cleanText(provenance.turnId);
      if (turnId) {
        rows.push({ label: 'Turn', value: turnId, copyText: turnId, mono: true });
      }

      const sessionId = this.cleanText(provenance.sessionId);
      if (sessionId) {
        rows.push({ label: 'Session', value: sessionId, copyText: sessionId, mono: true });
      }

      const runId = this.cleanText(provenance.runId);
      if (runId) {
        rows.push({ label: 'Run', value: runId, copyText: runId, mono: true });
      }

      if (provenance.navigationContext?.length) {
        const nav = provenance.navigationContext.map((item) => item.trim()).filter(Boolean);
        if (nav.length > 0) {
          rows.push({
            label: 'Navigation',
            value: nav.join(' · '),
            copyText: nav.join(' | '),
          });
        }
      }
    }

    if (message.attachments?.length) {
      rows.push({
        label: 'Attachments',
        value: message.attachments.map((att) => att.alt || att.url).join(' · '),
        copyText: message.attachments.map((att) => att.url).join('\n'),
      });
    }
    if (message.error) {
      rows.push({
        label: 'Technical error',
        value: message.error,
        copyText: message.error,
      });
    }
    return rows;
  }

  private cleanText(value: string | number | null | undefined): string {
    if (value === null || value === undefined) return '';
    const text = String(value).trim();
    return text;
  }

  private totalTokens(
    tokenUsage: NonNullable<ChatTurnProvenance['tokenUsage']> | null | undefined,
  ): number | null {
    if (!tokenUsage) return null;
    if (tokenUsage.totalTokens !== undefined && tokenUsage.totalTokens !== null) {
      return tokenUsage.totalTokens;
    }
    const parts = [
      tokenUsage.inputTokens,
      tokenUsage.outputTokens,
      tokenUsage.reasoningTokens,
    ].filter((part): part is number => typeof part === 'number' && Number.isFinite(part));
    if (parts.length === 0) return null;
    return parts.reduce((sum, part) => sum + part, 0);
  }

  private formatCount(value: number): string {
    return new Intl.NumberFormat([], { notation: 'compact', maximumFractionDigits: 1 }).format(
      value,
    );
  }

  private formatCompactNumber(value: number): string {
    return `${this.formatCount(value)}`;
  }

  private shortModel(model: string): string {
    const parts = model.split('/').filter(Boolean);
    return parts[parts.length - 1] ?? model;
  }

  private formatTokenMetric(label: string, value: number | undefined | null): string {
    if (value === undefined || value === null) return '';
    return `${label} ${this.formatCount(value)}`;
  }

  private formatDuration(durationMs: number | null | undefined): string {
    if (durationMs === undefined || durationMs === null || !Number.isFinite(durationMs)) return '';
    const totalSeconds = Math.max(0, Math.round(durationMs / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    if (minutes === 0) return `${seconds}s`;
    return `${minutes}m ${seconds.toString().padStart(2, '0')}s`;
  }

  private formatDurationTooltip(durationMs: number | null | undefined): string {
    if (durationMs === undefined || durationMs === null || !Number.isFinite(durationMs)) return '';
    return `${durationMs} ms`;
  }

  private formatTokenTooltip(
    tokenUsage: NonNullable<ChatTurnProvenance['tokenUsage']> | null | undefined,
  ): string {
    if (!tokenUsage) return '';
    const parts = [
      tokenUsage.inputTokens !== undefined ? `input=${tokenUsage.inputTokens}` : null,
      tokenUsage.outputTokens !== undefined ? `output=${tokenUsage.outputTokens}` : null,
      tokenUsage.reasoningTokens !== undefined ? `reasoning=${tokenUsage.reasoningTokens}` : null,
      tokenUsage.totalTokens !== undefined ? `total=${tokenUsage.totalTokens}` : null,
      tokenUsage.cost !== undefined && tokenUsage.cost !== null
        ? `cost=$${tokenUsage.cost.toFixed(4)}`
        : null,
    ].filter((part): part is string => !!part);
    return parts.join(' · ');
  }

  eventIcon(event: ChatEvent): string {
    // F15: decision events pick a subtype-specific glyph so the
    // inline orchestrator card communicates the verdict at a glance
    // without forcing the operator to expand the detail body.
    if (event.kind === 'decision') return decisionIcon(event.decisionType);
    switch (event.kind) {
      case 'tool-call':
        return '🔧';
      case 'watchdog':
        return '⏱';
      case 'rate-limit':
        return '⏳';
      case 'update':
        return '↻';
      case 'task':
        return '🎯';
      case 'session-recovered':
        return '⟳';
      case 'memory-refreshed':
        return '⊕';
    }
    return '•';
  }

  eventLabel(event: ChatEvent): string {
    // F15: render decision events as "Orchestrator: <decisionType>" so
    // the kind chip is self-describing in the merged chat stream.
    if (event.kind === 'decision') {
      const sub = (event.decisionType ?? '').trim();
      return sub ? `Orchestrator: ${sub}` : 'Orchestrator';
    }
    switch (event.kind) {
      case 'tool-call':
        return 'Tool call';
      case 'watchdog':
        return 'Watchdog';
      case 'rate-limit':
        return 'Rate limit';
      case 'update':
        return 'Update';
      case 'task':
        return 'Task';
      case 'session-recovered':
        return 'Session recovered';
      case 'memory-refreshed':
        return 'Memory refreshed';
    }
    return '';
  }

  /** Apply the immediate half of an explicit Jump to latest action. */
  private pinToBottom(): void {
    this.observeLatestAnchor();
    const el = this.bodyRef()?.nativeElement;
    if (!el || !this.stickToBottom()) return;
    this.suppressScrollEvent = true;
    el.scrollTop = el.scrollHeight;
    this.lastScrollTop = el.scrollTop;
    if (typeof requestAnimationFrame !== 'undefined') {
      requestAnimationFrame(() => {
        this.suppressScrollEvent = false;
      });
    } else {
      this.suppressScrollEvent = false;
    }
  }

  private scheduleScrollToBottom(): void {
    if (typeof requestAnimationFrame === 'undefined') return;
    // Coalesce to a single pin per frame. A poll tick can fire the
    // autoscroll effect several times (new message + event + pending
    // arrays all land together), but we only want one scrollTop write,
    // after Angular has rendered the new rows — never multiple per tick.
    if (this.scrollFrame !== null) cancelAnimationFrame(this.scrollFrame);
    this.scrollFrame = requestAnimationFrame(() => {
      this.scrollFrame = null;
      // The body is conditional and may have been created since init. Keep
      // the observer attached to the current body/anchor pair.
      this.observeLatestAnchor();
      const el = this.bodyRef()?.nativeElement;
      if (!el) return;
      // The user may have scrolled up between scheduling and this frame;
      // honour that and never yank them back to the bottom once they've
      // left it. The autoscroll effect re-schedules us when they return.
      if (!this.stickToBottom()) return;
      // Suppress the scroll event this write provokes so onBodyScroll
      // doesn't misread the position and flip stickToBottom. The write
      // is instant (the body intentionally has no smooth scroll-behavior),
      // so it fires exactly one scroll event — cleared on the next frame.
      this.suppressScrollEvent = true;
      el.scrollTop = el.scrollHeight;
      this.lastScrollTop = el.scrollTop;
      requestAnimationFrame(() => {
        this.suppressScrollEvent = false;
      });
    });
  }

  /**
   * While auto-follow is active, verify the actual end of the rendered feed
   * remains visible. Unlike scrollHeight snapshots, IntersectionObserver is
   * notified when a lazy image or another async layout change moves the end
   * target, so one jump keeps correcting until the viewport truly reaches the
   * latest content. A user up-scroll flips stickToBottom off before the
   * observer callback and is therefore never yanked back.
   */
  private observeLatestAnchor(): void {
    if (typeof IntersectionObserver === 'undefined') return;
    const body = this.bodyRef()?.nativeElement ?? null;
    const anchor = this.latestAnchorRef()?.nativeElement ?? null;
    if (body === this.observedBody && anchor === this.observedLatestAnchor) return;

    this.latestIntersectionObserver?.disconnect();
    this.latestIntersectionObserver = null;
    this.observedBody = body;
    this.observedLatestAnchor = anchor;
    if (!body || !anchor) return;

    this.latestIntersectionObserver = new IntersectionObserver(
      (entries) => {
        const latest = entries.find((entry) => entry.target === anchor);
        if (!latest || latest.intersectionRatio >= 1 || !this.stickToBottom()) return;
        this.scheduleScrollToBottom();
      },
      { root: body, threshold: 1 },
    );
    this.latestIntersectionObserver.observe(anchor);
  }
}

function imageFromClipboard(data: DataTransfer | null): File | null {
  if (!data) return null;
  for (const item of Array.from(data.items)) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  for (const file of Array.from(data.files ?? [])) {
    if (file.type.startsWith('image/')) return file;
  }
  return null;
}

function deriveAlt(file: File): string {
  const stem = (file.name ?? '').replace(/\.[^.]+$/, '').trim();
  return stem || 'screenshot';
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
  }
  return Math.random().toString(36).slice(2, 14);
}

/**
 * Decision-event glyph dispatcher. The orchestrator currently emits four
 * `decisionType` values (see `OrchestratorChatLog.cs`); each one gets a
 * distinct one-character chrome so a glance at the chat stream tells the
 * operator what happened without expanding the detail body:
 *   `decision`  → ⚙  (a deliberate verdict)
 *   `reissue`   → ↻  (re-run with stronger framing)
 *   `heuristic` → ◌  (fallback, low confidence)
 *   `giveup`    → ⊘  (terminal; ask the human)
 * Unknown subtypes fall back to ⚙ so a new backend kind never renders
 * as the empty string in the head row.
 */
function decisionIcon(decisionType: string | undefined): string {
  switch ((decisionType ?? '').toLowerCase()) {
    case 'reissue':
      return '↻';
    case 'heuristic':
      return '◌';
    case 'giveup':
      return '⊘';
    case 'decision':
      return '⚙';
    default:
      return '⚙';
  }
}

function countSourceLines(text: string): number {
  if (!text) return 0;
  // Newline-separated source lines; trailing newlines don't count as a row.
  return text.replace(/\n+$/, '').split('\n').length;
}
