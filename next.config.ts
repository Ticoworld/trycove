import type {NextConfig} from 'next';
import {PHASE_DEVELOPMENT_SERVER} from 'next/constants';

export default function config(phase: string): NextConfig {
  return {
    // Vercel's Next builder reads the conventional output directory. Keep the
    // separate local production directory used by the existing scripts.
    distDir: phase === PHASE_DEVELOPMENT_SERVER
      ? (process.env.TRYCOVE_DEV_DIST_DIR || '.next')
      : process.env.VERCEL
        ? '.next'
        : '.next-production',
    serverExternalPackages: ['@electric-sql/pglite', 'pg'],
    async headers() {
      return [{source: '/fiber/:path*', headers: [
        {key: 'Cross-Origin-Opener-Policy', value: 'same-origin'},
        {key: 'Cross-Origin-Embedder-Policy', value: 'require-corp'},
        {key: 'Cross-Origin-Resource-Policy', value: 'cross-origin'},
      ]}];
    },
  };
}
