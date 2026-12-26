import type { Node, Edge } from '@xyflow/react';

export interface ChatNodeData {
  topic: string;
  /** Local opt-in only. Backup decoding strips this field to prevent untrusted auto-linking. */
  codexSync?: 'live' | 'start' | 'off';
  /** Existing local messages included as reference when a new native thread was created. */
  codexPrefix?: number;
  /** Managed by the local Codex catalog. Never restored from external backups. */
  catalog?: { name: string; pending?: boolean; updatedAt?: number; missing?: boolean; placeholder?: boolean };
  /** Optional identity from a user-supplied export. Never sent as context. */
  external?: {
    provider: 'chatgpt' | 'codex' | 'claude';
    projectId?: string;
    conversationId?: string;
    importedCount?: number;
  };
  /** Standalone excerpt. Provenance is for navigation only, never an incoming edge. */
  memory?: {
    text: string;
    sourceId?: string;
    sourceMessageId?: string;
    sourceTitle?: string;
    sourceProject?: string;
  };
  projectId?: string;
  projectRoot?: boolean;
  brief?: string;
  /** Pause all incoming context without changing any wire settings. */
  localOnly?: boolean;
  icon?: string;
  created?: number;
  parentNodeId?: string;
  parentNodeIds?: string[];
  branchText?: string;
  /** Set on nodes branched from a whole assistant message: that message's id in the parent. */
  branchFromMessageId?: string;
  mergeAction?: string;
  collapsed?: boolean;
  minimized?: boolean;
  maximized?: boolean;
  [key: string]: unknown;
  color?: string
  label?: string
}

export type ChatNode = Node<ChatNodeData, 'chat'>;

export interface TopicEdgeData {
  /** View-only fields, never saved with the underlying edge. */
  cross?: boolean;
  proxy?: boolean;
  bundled?: number;
  label: string;
  /** Missing means enabled, preserving older projects. */
  enabled?: boolean;
  mode?: 'full' | 'reference' | 'selected' | 'summary' | 'snapshot';
  messageIds?: string[];
  /** Explicit grants on one directed project-to-project link. Never whole-project access. */
  projectItems?: string[];
  snapshot?: string;
  [key: string]: unknown;
}

export type TopicEdge = Edge<TopicEdgeData>;
