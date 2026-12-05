import React from 'react';
import { Link } from 'react-router-dom';

// Brand mark: an opening bracket followed by two text carets — yours in
// marigold, a collaborator's beside it. Same drawing as /favicon.svg.
export function LogoMark({ className = 'w-6 h-6' }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="5" fill="#1A1A17" />
      <rect x="0.5" y="0.5" width="31" height="31" rx="4.5" fill="none" stroke="#3D3C36" />
      <path d="M12 9l-6 7 6 7" fill="none" stroke="#ECE9E1" strokeWidth="2.6" strokeLinecap="square" />
      <rect x="17" y="8" width="3.2" height="16" fill="#EBB13D" />
      <rect x="23" y="8" width="3.2" height="16" fill="#ECE9E1" opacity=".35" />
    </svg>
  );
}

export default function Logo({ to = '/', size = 'md', className = '' }) {
  const mark = size === 'sm' ? 'w-6 h-6' : 'w-7 h-7';
  const text = size === 'sm' ? 'text-sm' : 'text-[15px]';
  return (
    <Link
      to={to}
      className={`inline-flex items-center gap-2 text-text-main hover:text-white transition-colors ${className}`}
      aria-label="CollabCode home"
    >
      <LogoMark className={mark} />
      <span className={`font-mono font-semibold tracking-tight ${text}`}>
        collab<span className="text-text-muted">code</span>
      </span>
    </Link>
  );
}
