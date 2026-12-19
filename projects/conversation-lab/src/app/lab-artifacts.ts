/**
 * Artifact fixtures and a fake host frame for the "Artifacts next to the
 * chat" scenario.
 *
 * The library never renders artifact HTML; a host does, in its own sandboxed
 * frame. `LabArtifactFrameComponent` plays that host: it renders a small
 * static page per version in an `<iframe sandbox="allow-scripts">` (no
 * `allow-same-origin`, so the page runs in an opaque origin), and the page
 * posts an element reference when the user clicks (or presses Enter on) an
 * element with a `data-ref`. The frame accepts messages only from its own
 * window and hands the validated reference up to the lab, which calls
 * `<cac-artifact-panel>.insertComment`.
 */
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  viewChild,
} from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import {
  normalizeArtifactElementRef,
  type ArtifactElementRef,
  type ArtifactVersion,
  type ChatArtifact,
  type ChatParticipant,
  type ConversationEvent,
} from 'coding-agent-chat/core';

const ADA: ChatParticipant = {
  id: 'member-ada',
  name: 'Ada Lovelace',
  handle: 'ada',
  role: 'Reviewer',
  kind: 'agent',
};
const BO: ChatParticipant = {
  id: 'member-bo',
  name: 'Bo Chen',
  handle: 'bo',
  role: 'Planner',
  kind: 'agent',
};
const ROBIN: ChatParticipant = { id: 'person-robin', name: 'Robin Park', kind: 'person' };

export const LAB_ARTIFACTS: readonly ChatArtifact[] = [
  {
    id: 'onboarding',
    name: 'Onboarding prototype',
    kind: 'prototype',
    owner: ADA,
    versions: [
      { id: 'v1', label: 'v1', createdAt: '2026-12-17T09:12:00.000Z' },
      { id: 'v2', label: 'v2', createdAt: '2026-12-18T14:40:00.000Z' },
      { id: 'v3', label: 'v3', createdAt: '2026-12-19T08:05:00.000Z' },
    ],
  },
  {
    id: 'release-checklist',
    name: 'Release checklist',
    kind: 'app',
    owner: BO,
    versions: [
      { id: 'v1', label: 'v1', createdAt: '2026-12-18T10:00:00.000Z' },
      { id: 'v2', label: 'v2', createdAt: '2026-12-19T07:30:00.000Z' },
    ],
  },
  {
    id: 'sprint-report',
    name: 'Sprint 51 report',
    kind: 'report',
    owner: ROBIN,
    versions: [{ id: 'v1', label: 'v1', createdAt: '2026-12-19T09:00:00.000Z' }],
  },
];

const RANGE = { source: 'conversation-lab.artifacts', start: 1, end: 1 };

/** The conversation next to the artifact panel. */
export const LAB_ARTIFACT_EVENTS: readonly ConversationEvent[] = [
  {
    id: 'artifacts-user',
    kind: 'message.user',
    timestamp: '2026-12-19T08:00:00.000Z',
    actor: 'You',
    author: ROBIN,
    body: '@ada make the onboarding prototype greet returning users and show the three steps.',
    rawRange: RANGE,
  },
  {
    id: 'artifacts-ada',
    kind: 'message.taskAgent',
    timestamp: '2026-12-19T08:05:00.000Z',
    actor: 'Agent',
    author: ADA,
    body: 'Done: **Onboarding prototype v3** greets returning users, marks finished steps green and renames the button to *Start trial*. Use **Compare** to see v2 next to it, or click any element in the prototype to comment on it.',
    rawRange: RANGE,
  },
];

/** Message the fake frame posts to the lab. */
const FRAME_MESSAGE_TYPE = 'lab-artifact-element';

const FRAME_STYLE = `
  body { margin: 0; padding: 18px; font: 14px/1.5 system-ui, sans-serif; color: #1f2937; background: #fff; }
  h1 { margin: 0 0 6px; font-size: 20px; }
  p { margin: 0 0 12px; color: #4b5563; }
  button { padding: 8px 14px; border: 0; border-radius: 6px; font: inherit; font-weight: 600; }
  .primary { background: #2563eb; color: #fff; }
  .secondary { background: #e5e7eb; color: #111827; }
  .steps { display: flex; gap: 8px; margin: 12px 0; padding: 0; list-style: none; }
  .steps li { flex: 1; padding: 8px; border-radius: 6px; background: #f3f4f6; font-size: 12px; }
  .steps li.done { background: #dcfce7; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  td, th { padding: 6px; border-bottom: 1px solid #e5e7eb; text-align: left; }
  [data-ref] { cursor: pointer; border-radius: 4px; }
  [data-ref]:hover, [data-ref]:focus-visible { outline: 2px dashed #f97316; outline-offset: 2px; }
  .hint { position: fixed; right: 8px; bottom: 6px; font-size: 11px; color: #9ca3af; }
`;

/** Runs inside the sandboxed frame: report clicked `[data-ref]` elements. */
const FRAME_SCRIPT = `
  function report(el) {
    var label = el.getAttribute('aria-label') || el.textContent.replace(/\\s+/g, ' ').trim();
    parent.postMessage({ type: '${FRAME_MESSAGE_TYPE}', ref: { dataRef: el.dataset.ref, label: label } }, '*');
  }
  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-ref]');
    if (!el) return;
    e.preventDefault();
    report(el);
  });
  document.addEventListener('keydown', function (e) {
    var el = e.target.closest && e.target.closest('[data-ref]');
    if (el && e.key === 'Enter') { e.preventDefault(); report(el); }
  });
  document.querySelectorAll('[data-ref]').forEach(function (el) {
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
  });
`;

function onboardingBody(version: string): string {
  const steps = ['Account', 'Team', 'First project'];
  const done = version === 'v1' ? 0 : version === 'v2' ? 1 : 2;
  const title = version === 'v3' ? 'Welcome back, Robin' : 'Welcome to Studio';
  return `
    <h1 data-ref="headline">${title}</h1>
    <p data-ref="intro">${
      version === 'v1'
        ? 'Create an account to start.'
        : 'Three short steps and your first project is ready.'
    }</p>
    ${
      version === 'v1'
        ? ''
        : `<ol class="steps" data-ref="steps" aria-label="Progress steps">${steps
            .map((s, i) => `<li class="${i < done ? 'done' : ''}">${i + 1}. ${s}</li>`)
            .join('')}</ol>`
    }
    <button class="primary" data-ref="cta">${version === 'v3' ? 'Start trial' : 'Continue'}</button>
    ${version === 'v1' ? '' : '<button class="secondary" data-ref="skip">Skip for now</button>'}
  `;
}

function checklistBody(version: string): string {
  const rows = [
    ['Changelog written', 'done'],
    ['Tests green', 'done'],
    ['Captures attached', version === 'v2' ? 'done' : 'open'],
    ...(version === 'v2' ? [['Owner approval', 'open']] : []),
  ];
  return `
    <h1 data-ref="title">Release 0.10.0</h1>
    <table data-ref="checklist" aria-label="Checklist table">
      <tr><th>Step</th><th>State</th></tr>
      ${rows.map(([s, st]) => `<tr data-ref="row-${s.toLowerCase().replace(/\s+/g, '-')}"><td>${s}</td><td>${st}</td></tr>`).join('')}
    </table>
  `;
}

function reportBody(): string {
  return `
    <h1 data-ref="title">Sprint 51 report</h1>
    <p data-ref="summary">14 cards done, 2 carried over. Lead time fell from 3.1 to 2.4 days.</p>
    <p data-ref="risks">Risk: the Studio artifact frame depends on the storage card.</p>
  `;
}

/** The static page of one fixture version. */
export function labArtifactHtml(artifact: ChatArtifact, version: ArtifactVersion): string {
  const body =
    artifact.id === 'onboarding'
      ? onboardingBody(version.id)
      : artifact.id === 'release-checklist'
        ? checklistBody(version.id)
        : reportBody();
  return `<!doctype html><html><head><meta charset="utf-8"><style>${FRAME_STYLE}</style></head><body>${body}<span class="hint">Click an element to comment</span><script>${FRAME_SCRIPT}</script></body></html>`;
}

/** Fake host frame: one sandboxed iframe per shown version. */
@Component({
  selector: 'app-lab-artifact-frame',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:message)': 'onMessage($event)' },
  template: `<iframe
    #frame
    class="lab-artifact-frame"
    sandbox="allow-scripts"
    data-testid="lab-artifact-frame"
    [attr.data-version-id]="version().id"
    [title]="artifact().name + ' ' + version().label"
    [srcdoc]="html()"
  ></iframe>`,
  styles: `
    :host {
      display: flex;
      flex: 1 1 auto;
      min-height: 260px;
    }
    .lab-artifact-frame {
      flex: 1 1 auto;
      width: 100%;
      min-height: 260px;
      border: 0;
      background: #fff;
    }
  `,
})
export class LabArtifactFrameComponent {
  readonly artifact = input.required<ChatArtifact>();
  readonly version = input.required<ArtifactVersion>();
  /** A validated element reference from this frame. */
  readonly elementClicked = output<ArtifactElementRef>();

  private readonly sanitizer = inject(DomSanitizer);
  private readonly frame = viewChild.required<ElementRef<HTMLIFrameElement>>('frame');

  // Lab-only: the fixture page is our own static markup and runs sandboxed
  // without same-origin access, which is what Studio's frame does as well.
  readonly html = computed<SafeHtml>(() =>
    this.sanitizer.bypassSecurityTrustHtml(labArtifactHtml(this.artifact(), this.version())),
  );

  onMessage(event: MessageEvent): void {
    if (event.source !== this.frame().nativeElement.contentWindow) return;
    const data = event.data as { type?: unknown; ref?: unknown } | null;
    if (!data || data.type !== FRAME_MESSAGE_TYPE) return;
    const ref = normalizeArtifactElementRef(data.ref);
    if (!ref) return;
    this.elementClicked.emit({
      ...ref,
      artifactId: this.artifact().id,
      versionId: this.version().id,
    });
  }
}
