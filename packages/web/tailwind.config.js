/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        'accent-primary': '#7c6cf6',
        'surface-primary': '#0c0a18',
        'surface-secondary': '#141126',
        'txt-primary': '#f4f4f8',
        'txt-secondary': '#b4b2cc',
        'txt-tertiary': '#8a87a6',
        'interactive-hover': 'rgba(255, 255, 255, 0.08)',
      },
    },
  },
  plugins: [],
};
