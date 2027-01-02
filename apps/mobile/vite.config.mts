import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  optimizeDeps: { exclude: ['react-native-safe-area-context'] },
  resolve: {
    alias: [
      { find: /^react-native$/, replacement: 'react-native-web' },
      { find: /^lucide-react-native$/, replacement: 'lucide-react' },
    ],
    extensions: [
      '.web.tsx',
      '.web.ts',
      '.web.js',
      '.tsx',
      '.ts',
      '.jsx',
      '.js',
      '.mjs',
      '.json',
    ],
    dedupe: ['react', 'react-dom'],
  },
  define: { __DEV__: JSON.stringify(process.env.NODE_ENV !== 'production') },
})
