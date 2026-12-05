import React from 'react';
import { getCollaboratorColor, COLLAB_INK } from '../../utils/collabColors';

const SIZES = {
  xs: 'w-5 h-5 text-[9px]',
  sm: 'w-6 h-6 text-[10px]',
  md: 'w-8 h-8 text-xs',
  lg: 'w-14 h-14 text-xl'
};

// Square-ish initials tile in the person's collaborator colour, so the same
// person is the same colour in the member list, the presence bar and as a
// cursor inside the editor.
export default function Avatar({ name, id, src, size = 'md', className = '', ring = false, title }) {
  const color = getCollaboratorColor(id || name || '');
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <span
      title={title ?? name}
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[3px] font-mono font-semibold select-none ${SIZES[size] || SIZES.md} ${
        ring ? 'ring-2 ring-bg-card' : ''
      } ${className}`}
      style={{ backgroundColor: color, color: COLLAB_INK }}
    >
      {src ? <img src={src} alt="" className="h-full w-full object-cover" /> : initial}
    </span>
  );
}
