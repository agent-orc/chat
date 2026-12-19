/*
 * Public API surface of coding-agent-chat/core
 *
 * The pure, zero-Angular kernel: the ConversationEvent wire contract, the
 * legacy ChatMessage/ChatEvent composer contract, the lib-owned projection
 * inputs and the `projectConversation` projection (evidence -> events), plus
 * the pure helpers (session/rate-limit meta parsing, chronological merge, the
 * activity-log grouper). Importable with no Angular weight so backends, SSR
 * and tests can consume the types without the renderer.
 */

export * from './conversation-event';
export * from './message-content';
export * from './conversation-session-meta';
export * from './merge-by-timestamp';
export * from './chat-types';
export * from './chat-participant';
export * from './opinion-group';
export * from './artifact';
export * from './turn-metadata';
export * from './attachment-contract';
export * from './composer-controls';
export * from './follow-up-queue';
export * from './follow-up-controller';
export * from './model-level-indicator';
export * from './projection-inputs';
export * from './cli-frame';
export * from './conversation-projection';
export * from './conversation-projection.fixtures';

// The activity-log grouper is the projection's canonical pre-parser. Re-export
// the same headless surface the host blessed (parse + conversation turns +
// types). The parser's own ChatMessage/ChatRole shapes are intentionally NOT
// re-exported here — they would collide with the composer contract in
// chat-types; consumers that need them import the module directly.
export {
  parseActivityLog,
  buildConversationTurns,
  normalizeVisibleChatBody,
  type ActivityLogGroup,
  type ActivityLogKind,
  type NormalizedChatBody,
  type StructuredRuntimeFileChange,
  type StructuredRuntimeFrame,
  type StructuredRuntimeTodoItem,
} from './activity-log.parser';
