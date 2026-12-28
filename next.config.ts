import type {NextConfig} from 'next';
import {PHASE_DEVELOPMENT_SERVER} from 'next/constants';

export default function config(phase: string): NextConfig {
  return {
    allowedDevOrigins: process.env.TRYCOVE_ROOM_PREVIEW_HOST ? [process.env.TRYCOVE_ROOM_PREVIEW_HOST] : undefined,
    // Vercel's Next builder reads the conventional output directory. Keep the
    // separate local production directory used by the existing scripts.
    distDir: phase === PHASE_DEVELOPMENT_SERVER
      ? (process.env.TRYCOVE_DEV_DIST_DIR || '.next')
      : process.env.VERCEL
        ? '.next'
        : (process.env.TRYCOVE_ROOM_PREVIEW_HOST ? '.next-phase1-production' : '.next-production'),
    serverExternalPackages: ['@electric-sql/pglite', 'pg'],
    async headers() {
      const fiberHeaders = [
        {key: 'Cross-Origin-Opener-Policy', value: 'same-origin'},
        {key: 'Cross-Origin-Embedder-Policy', value: 'require-corp'},
      ];
      return [
        {source: '/trials/rooms/:packId/sessions/:sessionId', headers: [
          {key: 'Content-Security-Policy', value: "frame-ancestors 'none'"},
          {key: 'X-Frame-Options', value: 'DENY'},
        ]},
        {source: '/fiber/:path*', headers: [...fiberHeaders, {key: 'Cross-Origin-Resource-Policy', value: 'cross-origin'}]},
        {source: '/trials/rooms/:packId/sessions/:sessionId/fiber', headers: [...fiberHeaders, {key: 'Cross-Origin-Resource-Policy', value: 'same-origin'}]},
      ];
    },
  };
}
