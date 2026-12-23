import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset URLs so the build works both locally and under
  // https://<user>.github.io/horizon/ (GitHub Pages project site).
  base: './',
  server: {
    port: 5173,
    host: true,
    watch: {
      ignored: [
        '**/.oil-ui/**',
        '**/docs/**',
        '**/dist/**',
        '**/*.tmp',
        '**/*.tmpdir/**',
        '**/.*.tmpdir/**',
      ],
    },
  },
});
