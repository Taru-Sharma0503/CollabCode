import React from 'react';

// A flat surface separated by a hairline. No shadow: depth in this UI comes
// from tone (card vs. page) rather than drop shadows.
export default function Card({ children, className = '', hover = false, onClick }) {
  return (
    <div
      onClick={onClick}
      className={`rounded-surface bg-bg-card border border-border p-5 ${
        hover ? 'transition-colors hover:border-border-strong hover:bg-bg-raised cursor-pointer' : ''
      } ${className}`}
    >
      {children}
    </div>
  );
}
