import React from 'react';

// Two-column settings row: explanation on the left, controls on the right,
// separated from the next section by a hairline. Stacks on small screens.
export default function SettingsSection({ title, description, children, tone = 'default', id }) {
  return (
    <section
      aria-labelledby={id}
      className="grid gap-5 md:grid-cols-[14rem_minmax(0,1fr)] md:gap-10 py-8 border-b border-border last:border-b-0"
    >
      <div>
        <h2 id={id} className={`text-sm font-semibold ${tone === 'danger' ? 'text-error' : 'text-text-main'}`}>
          {title}
        </h2>
        {description && <p className="mt-1 text-[13px] leading-5 text-text-muted">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}
