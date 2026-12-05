/** @type {import('tailwindcss').Config} */
// Visual system: "Graphite & Marigold"
// Warm graphite neutrals (paper-like text on soot surfaces) with a single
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
          main: '#131311',    // page ground
          card: '#1A1A17',    // panels & surfaces
          raised: '#22221E',  // hover / pressed surface
          editor: '#0F0F0D',  // code & input wells
        },
        border: {
          DEFAULT: '#2C2B27',
          strong: '#3D3C36',
          hover: '#25241F',   // used as a hover *fill*
        },
        text: {
          main: '#ECE9E1',
          muted: '#9C998E',
          faint: '#6B6960',
        },
        accent: {
          DEFAULT: '#EBB13D',
          hover: '#F5C25C',
          ink: '#1A1405',     // text on top of accent fills
        },
        success: '#7BC47F',
        warning: '#E8894A',
        error: '#E5655B',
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
