import React from 'react';
import Avatar from '../common/Avatar';

const STATUS = {
  active: { dot: 'bg-success', label: 'active' },
  idle: { dot: 'bg-warning', label: 'idle' },
  offline: { dot: 'bg-text-faint', label: 'offline' }
};

export default function PresencePanel({ collaborators = [], activeFile = null }) {
  return (
    <div className="h-full flex flex-col bg-bg-card text-text-main select-none">
      <div className="px-4 py-2.5 border-b border-border">
        <p className="label-mono">
          {collaborators.length} {collaborators.length === 1 ? 'person' : 'people'} here
        </p>
      </div>

      <div className="flex-1 overflow-y-auto">
        {collaborators.length === 0 ? (
          <p className="px-4 py-8 text-xs leading-5 text-text-muted">
            You are the only one here right now. Invite people from the workspace overview.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {collaborators.map((c) => {
              const st = STATUS[c.status] || STATUS.idle;
              const sameFile = c.activeFileId && c.activeFileId === activeFile?.id;
              return (
                <li key={c.userId} className="flex items-center gap-3 px-4 py-2.5">
                  <Avatar id={c.userId} name={c.name} src={c.avatarUrl} size="md" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium text-text-main truncate">
                      {c.name}
                      {c.cursor?.isTyping && <span className="ml-1.5 font-mono text-2xs font-normal text-text-faint">typing…</span>}
                    </p>
                    {c.activeFileId && (
                      <p className="font-mono text-2xs text-text-faint truncate">
                        {sameFile ? `in ${activeFile?.name}` : 'in another file'}
                      </p>
                    )}
                  </div>
                  <span className="inline-flex items-center gap-1.5 font-mono text-2xs text-text-faint shrink-0">
                    <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
                    {c.status || st.label}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
