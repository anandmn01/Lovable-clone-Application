import React, { useState } from 'react';
import { ChevronDown, ChevronRight, FileCode2, FileJson, FileText, Folder, FolderOpen } from 'lucide-react';
import type { FileTreeNode } from '../lib/streamParser';

interface FileTreePaneProps {
  nodes: FileTreeNode[];
  selectedPath: string | null;
  onSelectFile: (path: string) => void;
}

const getFileIcon = (name: string) => {
  if (name.endsWith('.json')) {
    return <FileJson className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
  }
  if (name.endsWith('.ts') || name.endsWith('.tsx') || name.endsWith('.js') || name.endsWith('.jsx')) {
    return <FileCode2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />;
  }
  return <FileText className="w-3.5 h-3.5 text-zinc-400 shrink-0" />;
};

const TreeBranch: React.FC<{
  node: FileTreeNode;
  depth: number;
  selectedPath: string | null;
  onSelectFile: (path: string) => void;
}> = ({ node, depth, selectedPath, onSelectFile }) => {
  const [open, setOpen] = useState(true);
  const paddingLeft = 10 + depth * 14;

  if (node.isFolder) {
    return (
      <div>
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          style={{ paddingLeft }}
          className="w-full flex items-center gap-1.5 py-1.5 pr-2 text-xs text-zinc-300 hover:bg-zinc-800/60 rounded-md transition text-left cursor-pointer"
        >
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
          )}
          {open ? (
            <FolderOpen className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          ) : (
            <Folder className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          )}
          <span className="truncate font-medium">{node.name}</span>
        </button>

        {open && (
          <div>
            {node.children.map((child) => (
              <TreeBranch
                key={child.path}
                node={child}
                depth={depth + 1}
                selectedPath={selectedPath}
                onSelectFile={onSelectFile}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  const isSelected = selectedPath === node.path;

  return (
    <button
      type="button"
      onClick={() => onSelectFile(node.path)}
      style={{ paddingLeft: paddingLeft + 16 }}
      className={`w-full flex items-center gap-2 py-1.5 pr-2 text-xs rounded-md transition text-left cursor-pointer ${
        isSelected
          ? 'bg-indigo-600/20 text-indigo-200 border border-indigo-500/30'
          : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/50'
      }`}
    >
      {getFileIcon(node.name)}
      <span className="truncate font-mono text-[11px]">{node.name}</span>
    </button>
  );
};

export const FileTreePane: React.FC<FileTreePaneProps> = ({ nodes, selectedPath, onSelectFile }) => {
  if (nodes.length === 0) {
    return (
      <div className="p-4 text-xs text-zinc-500 text-center">
        No files saved yet. Generate code in the AI chat to populate MinIO files.
      </div>
    );
  }

  return (
    <div className="p-2 space-y-0.5">
      {nodes.map((node) => (
        <TreeBranch
          key={node.path}
          node={node}
          depth={0}
          selectedPath={selectedPath}
          onSelectFile={onSelectFile}
        />
      ))}
    </div>
  );
};
