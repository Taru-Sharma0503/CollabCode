import React from 'react';
import { Link } from 'react-router-dom';

// Page title block used across the app shell. `trail` is a path-like
// breadcrumb rendered in mono above the title, e.g. [{label:'workspaces', to:'/dashboard'}].
export default function PageHeader({ trail = [], title, meta, description, actions, className = '' }) {
  return (
    <header className={`flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between pb-6 border-b border-border ${className}`}>
      <div className="min-w-0">
        {trail.length > 0 && (
          <nav className="mb-2 font-mono text-2xs text-text-faint flex items-center gap-1.5 min-w-0" aria-label="Breadcrumb">
            {trail.map((t, i) => (
              <React.Fragment key={i}>
                {i > 0 && <span>/</span>}
                {t.to ? (
                  <Link to={t.to} className="hover:text-text-main transition-colors truncate">
                    {t.label}
                  </Link>
                ) : (
                  <span className="truncate">{t.label}</span>
                )}
              </React.Fragment>
            ))}
          </nav>
        )}
        <div className="flex items-center gap-3 min-w-0">
          <h1 className="text-[1.5rem] leading-tight font-semibold tracking-[-0.015em] text-text-main truncate">{title}</h1>
          {meta}
        </div>
        {description && <p className="mt-1.5 text-sm leading-6 text-text-muted max-w-2xl">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </header>
  );
}
