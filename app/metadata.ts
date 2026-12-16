import type { Metadata } from 'next';

export function publicPageMetadata(title: string, description: string, path?: string): Metadata {
  return {
    title,
    description,
    ...(path && {alternates: {canonical: path}, twitter: {card: 'summary_large_image', title, description, images: ['/opengraph-image']}}),
    openGraph: {
      type: 'website',
      siteName: 'Trycove',
      title,
      description,
      url: path,
      images: [{
        url: '/opengraph-image',
        width: 1200,
        height: 630,
        alt: 'Trycove — CKB products, connections and guided trials',
      }],
    },
  };
}
