import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

const rootDir = __dirname;
const protocolPath = path.resolve(rootDir, '../../packages/protocol/src');
const corePath = path.resolve(rootDir, '../../packages/core/src');

export default defineConfig({
  main: {
    entry: 'src/main/index.ts',
    resolve: {
      alias: {
        '@forge/protocol': protocolPath,
        '@forge/core': corePath,
      },
    },
    build: {
      outDir: path.join(rootDir, 'dist/main'),
      rollupOptions: {
        external: ['node-pty'],
      },
    },
  },
  preload: {
    input: {
      index: path.join(rootDir, 'src/preload/index.ts'),
    },
    resolve: {
      alias: {
        '@forge/protocol': protocolPath,
        '@forge/core': corePath,
      },
    },
    build: {
      outDir: path.join(rootDir, 'dist/preload'),
    },
  },
  renderer: {
    root: path.join(rootDir, 'src/renderer'),
    publicDir: path.resolve(rootDir, '../../resources'),
    plugins: [react()],
    resolve: {
      alias: {
        '@forge/protocol': protocolPath,
        '@forge/core': corePath,
      },
    },
    build: {
      outDir: path.join(rootDir, 'dist/renderer'),
      emptyOutDir: true,
    },
  },
});
