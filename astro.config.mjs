import { defineConfig } from 'astro/config';
import react from '@astrojs/react';
import node from '@astrojs/node';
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

export default defineConfig({
  output: 'server',
  adapter: node({
    mode: 'standalone',
  }),
  security: {
    checkOrigin: false,
  },
  integrations: [react(), emailSchedulerIntegration()],
  vite: {
    plugins: [tailwindcss()],
  },
});
