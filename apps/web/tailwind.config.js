/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#070606',
        charcoal: '#0d0c0b',
        walnut: {
          950: '#160e09',
          900: '#21150e',
          800: '#2e1d14',
          700: '#42291b',
          600: '#5a3824',
        },
        gold: {
          100: '#fbf1cf',
          200: '#f1dc96',
          300: '#e6c565',
          400: '#d4af37',
          500: '#b89228',
          600: '#8f6f1d',
        },
        sideA: {
          glow: '#6e97c4',
          border: 'rgba(110, 151, 196, 0.45)',
          tint: 'rgba(34, 53, 74, 0.42)',
        },
        sideB: {
          glow: '#c26a6f',
          border: 'rgba(194, 106, 111, 0.45)',
          tint: 'rgba(74, 34, 38, 0.42)',
        },
      },
      fontFamily: {
        serif: ['"Cinzel"', '"Cormorant Garamond"', 'Georgia', 'serif'],
        italicSerif: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['"Inter"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      boxShadow: {
        goldGlow: '0 0 28px rgba(212, 175, 55, 0.22), inset 0 1px 0 rgba(241, 220, 150, 0.3)',
        glassPanel: '0 18px 48px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.08)',
        sideAGlow: '0 0 32px rgba(110, 151, 196, 0.16), inset 0 1px 0 rgba(168, 200, 232, 0.22)',
        sideBGlow: '0 0 32px rgba(194, 106, 111, 0.16), inset 0 1px 0 rgba(232, 168, 172, 0.22)',
      },
    },
  },
  plugins: [],
};
