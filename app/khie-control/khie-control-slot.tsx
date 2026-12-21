'use client';
import dynamic from 'next/dynamic';

const Provider = dynamic(() => import('./khie-control').then(module => module.KhieControl), {
  ssr: false,
  loading: () => <p>Starting the Khie provider…</p>,
});

export function KhieControlSlot() {
  return <Provider />;
}
