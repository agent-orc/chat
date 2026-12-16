import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { resolveParticipantAvatar, type ChatParticipant } from 'coding-agent-chat/core';

/**
 * Round avatar of a conversation participant: the participant's picture, or
 * a monogram from its initials on one of eight categorical colours
 * (`--cac-participant-1` … `--cac-participant-8`). The initials carry the
 * identity, so the colour is never the only cue; screen readers get
 * `Avatar of <name>`.
 */
@Component({
  selector: 'cac-participant-avatar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span
    class="avatar"
    role="img"
    [class.avatar--image]="showImage()"
    [attr.data-color-index]="avatar().colorIndex"
    [attr.data-kind]="participant().kind"
    [attr.aria-label]="label()"
    [attr.title]="participant().name"
    [style.width.px]="size()"
    [style.height.px]="size()"
    [style.font-size.px]="fontSize()"
    data-testid="participant-avatar"
  >
    @if (showImage()) {
      <img class="avatar__image" alt="" [src]="avatar().imageUrl" (error)="imageFailed.set(true)" />
    } @else {
      <span class="avatar__initials" aria-hidden="true" data-testid="participant-avatar-initials">{{
        avatar().initials
      }}</span>
    }
  </span>`,
  styles: [
    `
      :host {
        display: inline-flex;
        flex: none;
        vertical-align: middle;
      }
      .avatar {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        overflow: hidden;
        border-radius: 50%;
        background: var(--cac-participant-color);
        color: var(--cac-participant-on-color, #fff);
        font-weight: 700;
        line-height: 1;
        letter-spacing: 0.02em;
        user-select: none;
      }
      .avatar[data-kind='system'] {
        border-radius: 5px;
      }
      .avatar--image {
        background: var(--studio-bg-elevated, #1f2430);
      }
      .avatar__image {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .avatar[data-color-index='1'] {
        --cac-participant-color: var(--cac-participant-1, #b3472d);
      }
      .avatar[data-color-index='2'] {
        --cac-participant-color: var(--cac-participant-2, #8a5a00);
      }
      .avatar[data-color-index='3'] {
        --cac-participant-color: var(--cac-participant-3, #2e7031);
      }
      .avatar[data-color-index='4'] {
        --cac-participant-color: var(--cac-participant-4, #00695f);
      }
      .avatar[data-color-index='5'] {
        --cac-participant-color: var(--cac-participant-5, #1f63a3);
      }
      .avatar[data-color-index='6'] {
        --cac-participant-color: var(--cac-participant-6, #5149b8);
      }
      .avatar[data-color-index='7'] {
        --cac-participant-color: var(--cac-participant-7, #7f3f9d);
      }
      .avatar[data-color-index='8'] {
        --cac-participant-color: var(--cac-participant-8, #a12d62);
      }
    `,
  ],
})
export class ParticipantAvatarComponent {
  readonly participant = input.required<ChatParticipant>();
  /** Diameter in px. */
  readonly size = input<number>(20);

  readonly avatar = computed(() => resolveParticipantAvatar(this.participant()));
  readonly label = computed(() => `Avatar of ${this.participant().name}`);
  readonly fontSize = computed(() => Math.max(8, Math.round(this.size() * 0.42)));
  /** Set when the picture fails to load; the monogram is shown instead. */
  readonly imageFailed = signal(false);
  readonly showImage = computed(() => !!this.avatar().imageUrl && !this.imageFailed());
}
