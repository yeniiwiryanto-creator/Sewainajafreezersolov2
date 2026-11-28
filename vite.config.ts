import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), '');
  const sanitizeMapsKey = (raw?: string): string => {
    const cleaned = (raw || '').trim().replace(/^['"]+|['"]+$/g, '').trim();
    if (!cleaned || cleaned.length < 20) return '';
    if (/^(MY_|YOUR_|REPLACE_|CHANGE_ME|PLACEHOLDER)/i.test(cleaned)) return '';
    return cleaned;
  };
  const mapsApiKey =
    sanitizeMapsKey(env.VITE_GOOGLE_MAPS_API_KEY) ||
    sanitizeMapsKey(env.GOOGLE_MAPS_BROWSER_API_KEY) ||
    sanitizeMapsKey(env.GOOGLE_MAPS_API_KEY) ||
    sanitizeMapsKey(env.GOOGLE_MAPS_PLATFORM_API_KEY) ||
    sanitizeMapsKey(env.GMP_API_KEY) ||
    sanitizeMapsKey(env.GMAPS_API_KEY) ||
    sanitizeMapsKey(env.MAPS_API_KEY) ||
    sanitizeMapsKey(env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY) ||
    '';
  return {
    define: {
      'import.meta.env.VITE_GOOGLE_MAPS_API_KEY': JSON.stringify(mapsApiKey),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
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
