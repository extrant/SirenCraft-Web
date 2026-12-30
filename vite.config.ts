import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

// 相对路径：放在域名根目录或 /SirenCraft-Web/ 下都能用
export default defineConfig({ base: './', plugins: [preact()], build: { target: 'es2022', chunkSizeWarningLimit: 800 }, worker: { format: 'es' }, server: { port: 5178, strictPort: true } });
