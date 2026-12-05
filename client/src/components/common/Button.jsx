import React from 'react';
import { Loader2 } from 'lucide-react';

const base =
  'inline-flex items-center justify-center whitespace-nowrap font-medium rounded-surface transition-colors duration-100 ' +
  'disabled:opacity-45 disabled:cursor-not-allowed select-none';

const variants = {
  // Marigold fill with dark ink — the single loud element on a screen.
  primary: 'bg-accent text-accent-ink hover:bg-accent-hover active:bg-accent',
  // Quiet outlined control for everything secondary.
  secondary: 'bg-transparent text-text-main border border-border-strong hover:bg-bg-raised hover:border-text-faint',
  danger: 'bg-transparent text-error border border-error/50 hover:bg-error hover:text-bg-main hover:border-error',
  ghost: 'bg-transparent text-text-muted hover:text-text-main hover:bg-bg-raised'
};

const sizes = {
  sm: 'text-xs h-7 px-2.5 gap-1.5',
  md: 'text-[13px] h-9 px-3.5 gap-2',
  lg: 'text-sm h-11 px-5 gap-2'
};

export default function Button({
  children,
  type = 'button',
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  onClick,
  className = '',
  title,
  icon: Icon
}) {
  const iconSize = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  return (
    <button
      type={type}
      title={title}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      onClick={onClick}
      className={`${base} ${variants[variant] || variants.primary} ${sizes[size] || sizes.md} ${className}`}
    >
      {loading ? (
        <Loader2 className={`${iconSize} animate-spin`} />
      ) : Icon ? (
        <Icon className={iconSize} strokeWidth={2} />
      ) : null}
      {children}
    </button>
  );
}
