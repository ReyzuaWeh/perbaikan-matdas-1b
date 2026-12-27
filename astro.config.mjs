import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import node from '@astrojs/node';
import vercel from '@astrojs/vercel';
import tailwindcss from '@tailwindcss/vite';

function emailSchedulerIntegration() {
  return {
    name: 'pendataan-email-scheduler',
    hooks: {
      'astro:server:start': ({ address }) => {
        if (!address || typeof address.port !== 'number') return;
        const host =
          address.address === '::'
            ? '[::1]'
            : address.address === '0.0.0.0' || !address.address
            ? '127.0.0.1'
            : address.family === 'IPv6' || address.address.includes(':')
            ? `[${address.address}]`
            : address.address;
        const timer = setTimeout(() => {
          fetch(`http://${host}:${address.port}/api/email/schedule`).catch(() => {});
        }, 200);
        timer.unref?.();
      },
    },
  };
}

const useNodeAdapter = process.env.ASTRO_ADAPTER === 'node';

export default defineConfig({
  output: 'server',
  adapter: useNodeAdapter
    ? node({
        mode: 'standalone',
      })
    : vercel(),
  security: {
    checkOrigin: false,
  },
  integrations: [
    react(),
    ...(process.env.VERCEL ? [] : [emailSchedulerIntegration()]),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
