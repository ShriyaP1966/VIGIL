/** @type {import('tailwindcss').Config} */

// Every colour is a CSS variable (an RGB triplet defined in src/index.css for :root = light and .dark = dark),
// so opacity modifiers such as bg-accent-primary/10 keep working in both themes.
const v = (name) => `rgb(var(--vg-${name}) / <alpha-value>)`;

export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        bg: {
          main: v('bg-main'),
          sidebar: v('bg-sidebar'),
          card: v('bg-card'),
          elevated: v('bg-elevated'),
        },
        border: {
          subtle: v('border-subtle'),
          strong: v('border-strong'),
          focus: v('border-focus'),
        },
        accent: {
          primary: v('accent-primary'),
          secondary: v('accent-secondary'),
        },
        risk: {
          low: v('risk-low'),
          elevated: v('risk-elevated'),
          high: v('risk-high'),
          critical: v('risk-critical'),
        },
        text: {
          primary: v('text-primary'),
          secondary: v('text-secondary'),
          muted: v('text-muted'),
        },
        link: {
          observed: v('link-observed'),
          candidate: v('link-candidate'),
          disputed: v('link-disputed'),
          verified: v('link-verified'),
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
}
