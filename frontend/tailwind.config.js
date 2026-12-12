/** Design tokens: warm "paper" surfaces, deep ink text and a vermilion accent. */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: { DEFAULT: '#faf6ef', dark: '#f1ebdf' },
        ink: { DEFAULT: '#17142b', soft: '#4a4766', faint: '#66637f' },
        accent: { DEFAULT: '#d03a1f', dark: '#c23518', soft: '#fde9e4' },
        night: '#17142b',
      },
      fontFamily: {
        display: ['"Iowan Old Style"', '"Palatino Linotype"', 'Palatino', 'Georgia', 'serif'],
        sans: ['ui-sans-serif', 'system-ui', '"Segoe UI"', 'Roboto', 'sans-serif'],
      },
      boxShadow: { ticket: '0 1px 0 rgba(23,20,43,.06), 0 10px 30px -12px rgba(23,20,43,.25)' },
    },
  },
  plugins: [],
};
