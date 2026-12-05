import React from 'react';

export default function Input({
  label,
  hint,
  id,
  name,
  type = 'text',
  value,
  onChange,
  placeholder,
  error,
  required = false,
  disabled = false,
  autoFocus = false,
  autoComplete,
  className = '',
  trailing = null,
  icon: Icon
}) {
  const inputId = id || name || (label ? `f-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}` : undefined);
  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <label htmlFor={inputId} className="flex items-baseline justify-between text-[13px] font-medium text-text-main">
          <span>
            {label}
            {required && <span className="text-text-faint font-normal"> *</span>}
          </span>
          {hint && <span className="text-2xs font-normal text-text-faint">{hint}</span>}
        </label>
      )}
      <div className="relative">
        {Icon && (
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-text-faint">
            <Icon className="w-4 h-4" />
          </div>
        )}
        <input
          id={inputId}
          name={name}
          type={type}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          autoFocus={autoFocus}
          autoComplete={autoComplete}
          aria-invalid={error ? true : undefined}
          className={`w-full h-9 rounded-surface bg-bg-editor border px-3 text-sm text-text-main placeholder:text-text-faint transition-colors focus:outline-none ${
            Icon ? 'pl-9' : ''
          } ${trailing ? 'pr-10' : ''} ${
            error ? 'border-error focus:border-error' : 'border-border hover:border-border-strong focus:border-accent'
          } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
        />
        {trailing && <div className="absolute inset-y-0 right-0 flex items-center pr-1">{trailing}</div>}
      </div>
      {error && <p className="text-xs text-error">{error}</p>}
    </div>
  );
}
