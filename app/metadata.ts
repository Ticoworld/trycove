import type { Metadata } from 'next';

export function publicPageMetadata(title: string, description: string): Metadata {
  return {
    title,
    description,
    openGraph: {
      type: 'website',
      siteName: 'Trycove',
      title,
      description,
      images: [{
        url: '/opengraph-image',
        width: 1200,
        height: 630,
        alt: 'Trycove — CKB products, connections and guided trials',
      }],
    },
  };
}
