import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';
import { AnchoredPopoverDirective, ParticipantAvatarComponent } from 'coding-agent-chat/shared';
import {
  participantMention,
  type ChatMentionCandidate,
  type ChatParticipant,
  type ChatRecipientChange,
} from 'coding-agent-chat/core';

let recipientChipCounter = 0;

/** One entry of the recipient menu: a participant, or the Studio chat (`participant: null`). */
interface RecipientMenuEntry {
  id: string | null;
  participant: ChatParticipant | null;
  label: string;
  disabledReason: string | null;
}

/**
 * Recipient chip above the composer input: `To @handle · reason`. Its menu
 * lists the mention candidates and a Studio chat entry (no participant) and
 * switches the recipient. `recipientChanged` fires once per change; choosing
 * the current recipient again, or a disabled candidate, emits nothing.
 *
 * Presentational only: which participant answers and why stays with the
 * host, which binds the new recipient back through `recipient`.
 */
@Component({
  selector: 'cac-recipient-chip',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AnchoredPopoverDirective, ParticipantAvatarComponent],
  templateUrl: './recipient-chip.component.html',
  styleUrl: './recipient-chip.component.scss',
})
export class RecipientChipComponent {
  /** Current recipient; null addresses the Studio chat. */
  readonly recipient = input<ChatParticipant | null>(null);
  /** Why this recipient answers, shown after the handle. */
  readonly reason = input<string>('');
  /** Participants offered in the menu. */
  readonly candidates = input<readonly ChatMentionCandidate[]>([]);
  /** Label of the entry without a participant. */
  readonly studioChatLabel = input<string>('Studio chat');
  readonly disabled = input<boolean>(false);

  readonly recipientChanged = output<ChatRecipientChange>();

  readonly menuOpen = signal(false);
  /** Recipient id as last chosen here; resets when the host binds a new recipient. */
  readonly selectedId = linkedSignal<string | null>(() => this.recipient()?.id ?? null);

  private readonly injector = inject(Injector);
  private readonly triggerRef = viewChild<ElementRef<HTMLButtonElement>>('trigger');
  private readonly itemRefs = viewChildren<ElementRef<HTMLButtonElement>>('menuItem');
  /** Per-instance id prefix for the menu. */
  readonly menuId = `cac-recipient-menu-${++recipientChipCounter}`;

  readonly entries = computed<RecipientMenuEntry[]>(() => {
    const list: RecipientMenuEntry[] = this.candidates().map((candidate) => ({
      id: candidate.id,
      participant: candidate,
      label: participantMention(candidate),
      disabledReason: candidate.disabledReason?.trim() || null,
    }));
    const current = this.recipient();
    if (current && !list.some((entry) => entry.id === current.id)) {
      list.unshift({
        id: current.id,
        participant: current,
        label: participantMention(current),
        disabledReason: null,
      });
    }
    list.push({ id: null, participant: null, label: this.studioChatLabel(), disabledReason: null });
    return list;
  });

  /** The recipient shown on the chip: the latest choice, resolved against the entries. */
  readonly shown = computed<ChatParticipant | null>(() => {
    const id = this.selectedId();
    if (id === null) return null;
    return this.entries().find((entry) => entry.id === id)?.participant ?? null;
  });

  readonly shownLabel = computed(() => {
    const shown = this.shown();
    return shown ? participantMention(shown) : this.studioChatLabel();
  });

  /** The host's reason applies only while the chip shows the host's recipient. */
  readonly shownReason = computed(() =>
    this.selectedId() === (this.recipient()?.id ?? null) ? this.reason().trim() : '',
  );

  readonly ariaLabel = computed(() => {
    const shown = this.shown();
    const who =
      shown && shown.handle ? `${participantMention(shown)} (${shown.name})` : this.shownLabel();
    const reason = this.shownReason();
    return `Recipient: ${who}${reason ? ` · ${reason}` : ''}. Change recipient`;
  });

  toggleMenu(event?: Event): void {
    event?.preventDefault();
    if (this.disabled()) return;
    if (this.menuOpen()) {
      this.closeMenu();
      return;
    }
    this.menuOpen.set(true);
    afterNextRender(() => this.focusItem(this.initialIndex()), { injector: this.injector });
  }

  closeMenu(refocus = true): void {
    if (!this.menuOpen()) return;
    this.menuOpen.set(false);
    if (refocus) queueMicrotask(() => this.triggerRef()?.nativeElement.focus());
  }

  isChecked(entry: RecipientMenuEntry): boolean {
    return entry.id === this.selectedId();
  }

  choose(entry: RecipientMenuEntry): void {
    if (entry.disabledReason) return;
    this.closeMenu();
    if (entry.id === this.selectedId()) return;
    this.selectedId.set(entry.id);
    this.recipientChanged.emit({ participantId: entry.id });
  }

  onTriggerKeydown(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      if (!this.menuOpen()) this.toggleMenu();
    }
  }

  onMenuKeydown(event: KeyboardEvent): void {
    const items = this.itemRefs().map((ref) => ref.nativeElement);
    const current = items.indexOf(event.target as HTMLButtonElement);
    switch (event.key) {
      case 'ArrowDown':
        this.focusItem(current < 0 ? 0 : (current + 1) % items.length);
        break;
      case 'ArrowUp':
        this.focusItem(current <= 0 ? items.length - 1 : current - 1);
        break;
      case 'Home':
        this.focusItem(0);
        break;
      case 'End':
        this.focusItem(items.length - 1);
        break;
      case 'Escape':
        this.closeMenu();
        break;
      case 'Tab':
        this.closeMenu(false);
        return;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  private initialIndex(): number {
    const index = this.entries().findIndex((entry) => this.isChecked(entry));
    return index < 0 ? 0 : index;
  }

  private focusItem(index: number): void {
    this.itemRefs()[index]?.nativeElement.focus();
  }
}
