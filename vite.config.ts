import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

const REFERENCED_AISTUDIO_ASSETS = new Set([
  'cert_base_a2_apollo_v3.jpg',
  'cert_base_citizenship_v12.jpg',
  'cert_base_b2_chief_mountains_v5.jpg',
  'cert_base_c1_expanded.jpg',
  'cert_base_b1_independence_lincoln_v9.jpg',
  'cert_paper_texture.png',
  'cert_header_title_white.png',
  'cert_header_title.png',
  'cert_header_tagline_white.png',
  'cert_header_tagline.png',
  'image_71a5cf72.png',
  'image_8be911d1.png',
]);

function copyReferencedPublicAssets(): Plugin {
  return {
    name: 'copy-referenced-public-assets',
    closeBundle() {
      const publicDir = path.resolve(rootDir, 'public');
      const outDir = path.resolve(rootDir, 'dist');
      if (!fs.existsSync(publicDir) || !fs.existsSync(outDir)) return;

      const copyFileSafe = (src: string, dest: string) => {
        if (!fs.existsSync(src)) return;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
      };

      // Root fallback icon
      copyFileSafe(
        path.join(publicDir, 'voyager_robot.png'),
        path.join(outDir, 'voyager_robot.png')
      );

      // Official CEFR & Citizenship seals
      const sealsDir = path.join(publicDir, 'assets', 'seals');
      if (fs.existsSync(sealsDir)) {
        for (const file of fs.readdirSync(sealsDir)) {
          const srcFile = path.join(sealsDir, file);
          if (fs.statSync(srcFile).isFile()) {
            copyFileSafe(srcFile, path.join(outDir, 'assets', 'seals', file));
          }
        }
      }

      // Copy only actively referenced assets from public/assets/aistudio
      const aistudioDir = path.join(publicDir, 'assets', 'aistudio');
      if (fs.existsSync(aistudioDir)) {
        for (const file of REFERENCED_AISTUDIO_ASSETS) {
          copyFileSafe(
            path.join(aistudioDir, file),
            path.join(outDir, 'assets', 'aistudio', file)
          );
        }
      }
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), copyReferencedPublicAssets()],
    define: {
      'process.env.GOOGLE_MAPS_PLATFORM_KEY': JSON.stringify(process.env.GOOGLE_MAPS_PLATFORM_KEY || '')
    },
    resolve: {
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      copyPublicDir: false,
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks: {
            'vendor-react': ['react', 'react-dom'],
            'vendor-firebase': ['firebase/app', 'firebase/auth', 'firebase/firestore'],
            'vendor-editor': ['@tiptap/react', '@tiptap/starter-kit', '@tiptap/extension-link', '@tiptap/extension-underline'],
            'vendor-icons': ['lucide-react'],
          },
        },
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'lucide-react',
        'firebase/app',
        'firebase/auth',
        'firebase/firestore',
        '@tiptap/react',
        '@tiptap/starter-kit',
        '@tiptap/extension-link',
        '@tiptap/extension-underline',
      ],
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
