import {
  ARTIFACT_COMMENT_LABEL_MAX,
  appendDraftLine,
  artifactCommentLine,
  artifactKindLabel,
  artifactWorkspaceLayout,
  defaultCompareVersion,
  newestArtifactVersion,
  normalizeArtifactElementRef,
  resolveArtifactSelection,
  type ChatArtifact,
} from './artifact';

const owner = { id: 'member-ada', name: 'Ada Lovelace', kind: 'agent' as const };

function artifact(id: string, versionIds: string[]): ChatArtifact {
  return {
    id,
    name: `Artifact ${id}`,
    kind: 'prototype',
    owner,
    versions: versionIds.map((v, i) => ({
      id: v,
      label: v,
      createdAt: `2026-12-1${i}T10:00:00.000Z`,
    })),
  };
}

const board = artifact('board', ['v1', 'v2', 'v3']);
const report = artifact('report', ['v1']);

describe('artifact helpers', () => {
  it('labels the three kinds and falls back for unknown ones', () => {
    expect(artifactKindLabel('app')).toBe('App');
    expect(artifactKindLabel('report')).toBe('Report');
    expect(artifactKindLabel('prototype')).toBe('Prototype');
    expect(artifactKindLabel('diagram')).toBe('Artifact');
  });

  it('picks the newest version as the last one', () => {
    expect(newestArtifactVersion(board)?.id).toBe('v3');
    expect(newestArtifactVersion(artifact('empty', []))).toBeNull();
  });

  it('offers the previous version for comparison, or the next for the oldest', () => {
    expect(defaultCompareVersion(board, 'v3')?.id).toBe('v2');
    expect(defaultCompareVersion(board, 'v2')?.id).toBe('v1');
    expect(defaultCompareVersion(board, 'v1')?.id).toBe('v2');
    expect(defaultCompareVersion(report, 'v1')).toBeNull();
  });

  describe('resolveArtifactSelection', () => {
    it('defaults to the first artifact and its newest version without comparison', () => {
      const s = resolveArtifactSelection([board, report], {});
      expect([s.artifact?.id, s.version?.id, s.compare]).toEqual(['board', 'v3', null]);
    });

    it('honours known ids', () => {
      const s = resolveArtifactSelection([board, report], {
        artifactId: 'board',
        versionId: 'v2',
        compareVersionId: 'v1',
      });
      expect([s.artifact?.id, s.version?.id, s.compare?.id]).toEqual(['board', 'v2', 'v1']);
    });

    it('falls back for unknown ids and drops a compare equal to the active version', () => {
      const unknown = resolveArtifactSelection([board, report], {
        artifactId: 'gone',
        versionId: 'v9',
        compareVersionId: 'v8',
      });
      expect([unknown.artifact?.id, unknown.version?.id, unknown.compare]).toEqual([
        'board',
        'v3',
        null,
      ]);
      const same = resolveArtifactSelection([board], { versionId: 'v2', compareVersionId: 'v2' });
      expect(same.compare).toBeNull();
    });

    it('returns an empty selection for an empty list', () => {
      expect(resolveArtifactSelection([], { artifactId: 'board' })).toEqual({
        artifact: null,
        version: null,
        compare: null,
      });
    });
  });

  it('switches to tabs below 700 px of workspace width', () => {
    expect(artifactWorkspaceLayout(null)).toBe('split');
    expect(artifactWorkspaceLayout(1400)).toBe('split');
    expect(artifactWorkspaceLayout(700)).toBe('split');
    expect(artifactWorkspaceLayout(699)).toBe('tabs');
    expect(artifactWorkspaceLayout(390)).toBe('tabs');
  });

  describe('normalizeArtifactElementRef', () => {
    it('accepts a label, data-ref or selector and cleans whitespace', () => {
      expect(
        normalizeArtifactElementRef({ dataRef: 'cta', label: '  Start\n trial ', extra: 1 }),
      ).toEqual({ dataRef: 'cta', label: 'Start trial' });
      expect(normalizeArtifactElementRef({ selector: 'main > h1' })).toEqual({
        selector: 'main > h1',
        label: 'main > h1',
      });
      expect(
        normalizeArtifactElementRef({ dataRef: 'x', artifactId: 'board', versionId: 'v2' }),
      ).toEqual({ dataRef: 'x', label: 'x', artifactId: 'board', versionId: 'v2' });
    });

    it('rejects values without any reference', () => {
      expect(normalizeArtifactElementRef(null)).toBeNull();
      expect(normalizeArtifactElementRef('cta')).toBeNull();
      expect(normalizeArtifactElementRef({ label: '  ', dataRef: 42 })).toBeNull();
    });
  });

  it('builds the comment line from the label and shortens long labels', () => {
    expect(artifactCommentLine({ label: 'Start trial', dataRef: 'cta' })).toBe(
      'Comment on Start trial: ',
    );
    expect(artifactCommentLine({ label: '', dataRef: 'cta' })).toBe('Comment on cta: ');
    const long = artifactCommentLine({ label: 'x'.repeat(200) });
    expect(long.length).toBe('Comment on : '.length + ARTIFACT_COMMENT_LABEL_MAX);
    expect(long.endsWith('…: ')).toBe(true);
  });

  it('appends a draft line on its own line', () => {
    expect(appendDraftLine('', 'Comment on A: ')).toBe('Comment on A: ');
    expect(appendDraftLine('  ', 'Comment on A: ')).toBe('Comment on A: ');
    expect(appendDraftLine('Looks good', 'Comment on A: ')).toBe('Looks good\nComment on A: ');
    expect(appendDraftLine('Looks good\n', 'Comment on A: ')).toBe('Looks good\nComment on A: ');
  });
});
