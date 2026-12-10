/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        /* --- Spec B tokens, mirrored from index.css --- */
        bg: 'var(--bg)',
        ink: 'var(--ink)',
        green: 'var(--green)',
        lavender: 'var(--lavender)',
        shadow: 'var(--shadow)',
        muted: 'var(--muted)',
        danger: 'var(--danger)',
        warn: 'var(--warn)',
        'green-tint': 'var(--green-tint)',
        'lavender-tint': 'var(--lavender-tint)',
        'danger-tint': 'var(--danger-tint)',
        'warn-tint': 'var(--warn-tint)',
        sunken: 'var(--surface-sunken)',

        /* --- Legacy aliases (same palette, kept for compatibility) --- */
        ground: 'var(--ground)',
        surface: 'var(--surface)',
        border: 'var(--border)',
        divider: 'var(--divider)',
        'chip-neutral': 'var(--chip-neutral)',
        'text-2': 'var(--text-2)',
        primary: {
          DEFAULT: 'var(--primary)',
          deep: 'var(--primary-deep)',
          hover: 'var(--primary-hover)',
        },
        'nav-pill': {
          bg: 'var(--nav-pill-bg)',
          text: 'var(--nav-pill-text)',
        },
        hl: {
          fill: 'var(--hl-fill)',
          border: 'var(--hl-border)',
          'label-bg': 'var(--hl-label-bg)',
          arc: 'var(--hl-arc)',
        },
        blocking: {
          bg: 'var(--blocking-bg)',
          text: 'var(--blocking-text)',
          border: 'var(--blocking-border)',
        },
        warning: {
          bg: 'var(--warning-bg)',
          text: 'var(--warning-text)',
          border: 'var(--warning-border)',
        },
        ok: {
          bg: 'var(--ok-bg)',
          text: 'var(--ok-text)',
          border: 'var(--ok-border)',
        },
        demo: {
          'chip-bg': 'var(--demo-chip-bg)',
          'chip-text': 'var(--demo-chip-text)',
        },
        disabled: {
          bg: 'var(--disabled-bg)',
          text: 'var(--disabled-text)',
        },
        'on-primary-deep': {
          title: 'var(--on-primary-deep-title)',
          body: 'var(--on-primary-deep-body)',
        },
        'ring-track': 'var(--ring-track)',
        'photo-paper': 'var(--photo-paper)',
        'photo-ink': 'var(--photo-ink)',
        'photo-rule': 'var(--photo-rule)',
      },
      fontFamily: {
        sans: [
          'Poppins',
          'Inter',
          'Noto Sans Devanagari',
          'system-ui',
          'sans-serif',
        ],
        hindi: ['Noto Sans Devanagari', 'Poppins', 'Inter', 'sans-serif'],
      },
      borderRadius: {
        card: 'var(--radius-card)',
        pill: 'var(--radius-pill)',
        row: 'var(--radius-row)',
      },
      boxShadow: {
        /* Solid offset shadows only — no blur, ever */
        solid: 'var(--shadow-card)',
        'solid-sm': 'var(--shadow-sm)',
        'solid-hover': 'var(--shadow-hover)',
        'solid-press': 'var(--shadow-press)',
      },
      fontSize: {
        /* Spec B type scale */
        'page-title': ['30px', { lineHeight: '36px', fontWeight: '700', letterSpacing: '-0.02em' }],
        'section-title': ['24px', { lineHeight: '31px', fontWeight: '700', letterSpacing: '-0.02em' }],
        'stat-xl': ['48px', { lineHeight: '52px', fontWeight: '700', letterSpacing: '-0.03em' }],
        'stat-lg': ['36px', { lineHeight: '40px', fontWeight: '700', letterSpacing: '-0.03em' }],
        body: ['15px', { lineHeight: '22px' }],
        secondary: ['13px', { lineHeight: '18px' }],
        label: ['12px', { lineHeight: '16px' }],
      },
      spacing: {
        /* Spec B: generous rhythm */
        section: '36px',
        gutter: '22px',
      },
      screens: {
        /* Spec F breakpoints made explicit */
        sm: '375px',
        md: '768px',
        lg: '1024px',
        xl: '1280px',
      },
    },
  },
  plugins: [],
}
