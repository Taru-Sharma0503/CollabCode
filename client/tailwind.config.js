/** @type {import('tailwindcss').Config} */
// Colours resolve to CSS variables (src/styles/tokens.css) so the same
// utility classes render the dark "Graphite" or light "Paper" palette.
const v = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;

// Visual system: "Graphite & Marigold" — warm neutrals with a single
// marigold signal colour borrowed from the text caret. Everything else is
// carried by hairline rules, type weight and monospace metadata.
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
      colors: {
        bg: {
          main: v('bg-main'),       // page ground
          card: v('bg-card'),       // panels & surfaces
          raised: v('bg-raised'),   // hover / pressed surface
          editor: v('bg-editor'),   // code & input wells
        },
        border: {
          DEFAULT: v('border'),
          strong: v('border-strong'),
          hover: v('bg-raised'),    // used as a hover *fill*
        },
        text: {
          main: v('text-main'),
          muted: v('text-muted'),
          faint: v('text-faint'),
          strong: v('text-strong'),
        },
        accent: {
          DEFAULT: v('accent'),     // fills (buttons, markers)
          hover: v('accent-hover'),
          ink: v('accent-ink'),     // text on top of accent fills
          fg: v('accent-fg'),       // accent used *as text* on surfaces
        },
        success: v('success'),
        warning: v('warning'),
        error: v('error'),
        syn: {
          keyword: 'var(--syn-keyword)',
          string: 'var(--syn-string)',
          number: 'var(--syn-number)',
          comment: 'var(--syn-comment)',
          type: 'var(--syn-type)',
          lineno: 'var(--syn-lineno)',
        },
        scrim: 'var(--scrim)',
      },
      boxShadow: {
        pop: 'var(--shadow-pop)',
        modal: 'var(--shadow-modal)',
        specimen: 'var(--shadow-specimen)',
      },
      borderRadius: {
        surface: '4px',
      },
      fontSize: {
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],
      },
      keyframes: {
        'fade-in': {
          from: { opacity: '0', transform: 'translateY(2px)' },
          to: { opacity: '1', transform: 'none' },
        },
        caret: {
          '0%, 49%': { opacity: '1' },
          '50%, 100%': { opacity: '0' },
        },
      },
      animation: {
        'fade-in': 'fade-in 140ms ease-out',
        caret: 'caret 1.1s steps(1) infinite',
      },
    },
  },
  plugins: [],
}
