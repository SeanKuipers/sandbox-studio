/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        studio: {
          bg: '#0c0d12',
          surface: '#14161f',
          elevated: '#1c1f2b',
          border: '#272b3b',
          accent: '#8b7cf6',
          'accent-soft': '#6c5ce7',
          warm: '#f5a97f',
          mint: '#7ee0b8',
        },
      },
    },
  },
  plugins: [],
};
