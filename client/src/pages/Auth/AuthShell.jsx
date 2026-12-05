import React from 'react';
import { Link } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import Logo from '../../components/common/Logo';
import ThemeSwitcher from '../../components/common/ThemeSwitcher';

// Shared frame for sign-in style pages: brand top-left, a narrow
// left-aligned form column, and the "other door" link top-right.
export default function AuthShell({ title, subtitle, aside, children, footer }) {
  return (
    <div className="min-h-screen bg-bg-main flex flex-col">
      <header className="h-14 px-5 sm:px-8 flex items-center justify-between border-b border-border">
        <Logo />
        <div className="flex items-center gap-3">
          {aside && <div className="text-[13px] text-text-muted">{aside}</div>}
          <ThemeSwitcher variant="icon" />
        </div>
      </header>

      <main className="flex-1 flex justify-center px-5 sm:px-8">
        <div className="w-full max-w-[360px] pt-[10vh] pb-16">
          <h1 className="text-[1.6rem] leading-tight font-semibold tracking-[-0.015em] text-text-main">{title}</h1>
          {subtitle && <p className="mt-2 text-sm leading-6 text-text-muted">{subtitle}</p>}
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-8 pt-6 border-t border-border text-[13px] text-text-muted">{footer}</div>}
        </div>
      </main>
    </div>
  );
}

export function TextLink({ to, children }) {
  return (
    <Link to={to} className="text-text-main underline underline-offset-4 decoration-border-strong hover:decoration-accent transition-colors">
      {children}
    </Link>
  );
}

export function PasswordToggle({ shown, onToggle }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={shown ? 'Hide password' : 'Show password'}
      className="p-2 rounded-[3px] text-text-faint hover:text-text-main"
    >
      {shown ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
    </button>
  );
}
