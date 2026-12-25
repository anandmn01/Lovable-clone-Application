import type { FileNode } from '../types/api';

export interface StreamSegment {
  id: string;
  kind: 'message' | 'tool' | 'file' | 'text';
  label: string;
  content: string;
  complete: boolean;
}

/**
 * Incrementally extracts <message>, <tool>, and <file> blocks from the backend's
 * streamed LLM XML output so users see clean live progress instead of raw tags.
 */
export function parseLiveStream(raw: string): StreamSegment[] {
  if (!raw) {
    return [];
  }

  const segments: StreamSegment[] = [];
  const tagRegex = /<(message|tool|file)\b([^>]*)>/g;
  let cursor = 0;
  let index = 0;

  while (cursor < raw.length) {
    tagRegex.lastIndex = cursor;
    const openMatch = tagRegex.exec(raw);

    if (!openMatch) {
      const trailing = raw.slice(cursor).trim();
      if (trailing) {
        segments.push({
          id: `text-${index++}`,
          kind: 'text',
          label: 'Output',
          content: trailing,
          complete: false,
        });
      }
      break;
    }

    if (openMatch.index > cursor) {
      const plain = raw.slice(cursor, openMatch.index).trim();
      if (plain) {
        segments.push({
          id: `text-${index++}`,
          kind: 'text',
          label: 'Output',
          content: plain,
          complete: true,
        });
      }
    }

    const tagName = openMatch[1] as 'message' | 'tool' | 'file';
    const attrs = openMatch[2] ?? '';
    const bodyStart = openMatch.index + openMatch[0].length;
    const closeTag = `</${tagName}>`;
    const closeIndex = raw.indexOf(closeTag, bodyStart);

    const pathMatch = attrs.match(/path=["']([^"']+)["']/);
    const argsMatch = attrs.match(/args=["']([^"']+)["']/);
    const phaseMatch = attrs.match(/phase=["']([^"']+)["']/);

    const label =
      tagName === 'file'
        ? pathMatch?.[1] ?? 'file'
        : tagName === 'tool'
          ? argsMatch?.[1] ?? 'tool'
          : phaseMatch?.[1] ?? 'assistant';

    if (closeIndex === -1) {
      segments.push({
        id: `${tagName}-${index++}`,
        kind: tagName,
        label,
        content: raw.slice(bodyStart),
        complete: false,
      });
      break;
    }

    segments.push({
      id: `${tagName}-${index++}`,
      kind: tagName,
      label,
      content: raw.slice(bodyStart, closeIndex),
      complete: true,
    });

    cursor = closeIndex + closeTag.length;
  }

  return segments;
}

export interface FileTreeNode {
  name: string;
  path: string;
  isFolder: boolean;
  children: FileTreeNode[];
}

export function buildFileTree(files: FileNode[]): FileTreeNode[] {
  const root: FileTreeNode[] = [];

  for (const file of files) {
    const cleanPath = file.path.replace(/^\/+/, '');
    if (!cleanPath) {
      continue;
    }
    const parts = cleanPath.split('/');
    let level = root;
    let currentPath = '';

    parts.forEach((part, idx) => {
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      const isFolder = idx < parts.length - 1;
      let node = level.find((item) => item.name === part && item.isFolder === isFolder);
      if (!node) {
        node = {
          name: part,
          path: currentPath,
          isFolder,
          children: [],
        };
        level.push(node);
      }
      level = node.children;
    });
  }

  const sortNodes = (nodes: FileTreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.isFolder !== b.isFolder) {
        return a.isFolder ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });
    nodes.forEach((node) => sortNodes(node.children));
  };

  sortNodes(root);
  return root;
}
