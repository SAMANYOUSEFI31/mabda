import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'path';
import {defineConfig} from 'vite';
import {commitOf} from './scripts/buildInfo.ts';
import {BUILD_FILE} from './server/buildInfo.ts';

const BUILT_AT = new Date().toISOString();
// which build a session ran on (a Clarity tag, docs/current/operations/test-data.md §Clarity): the build's UTC minute, so sessions before and after
// a change can be told apart and sorted
const BUILD = `b${BUILT_AT.slice(2, 16).replace(/[-T:]/g, '')}`;

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), {
      name: 'mabda-build-info', // for the owner: which commit the live server runs (server/buildInfo.ts)
      apply: 'build',
      writeBundle(o) { fs.writeFileSync(path.join(o.dir ?? 'dist', BUILD_FILE), JSON.stringify({ commit: commitOf(__dirname), builtAt: BUILT_AT })); },
    }],
    define: { 'import.meta.env.VITE_MABDA_BUILD': JSON.stringify(BUILD) },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
