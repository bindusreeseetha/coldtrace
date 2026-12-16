/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        navy: {
          primary: '#10243A',
          deep: '#0B1220',
          secondary: '#16324F',
        },
      },
    },
  },
  plugins: [],
};
