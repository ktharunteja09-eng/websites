import React from 'react';
import { Head } from 'vite-react-ssg';
import siteMetadata from '../../metadata.json';
import { SITE_URL } from '../data/config';

interface SEOProps {
  title?: string;
  description?: string;
  path?: string;
  ogImage?: string;
  ogType?: string;
  keywords?: string[];
  preloadImage?: string;
  preloadImageSrcSet?: string;
  preloadImageSizes?: string;
  jsonLd?: Record<string, unknown> | Array<Record<string, unknown>>;
  noindex?: boolean;
}

export const SEO: React.FC<SEOProps> = ({
  title,
  description,
  path = '/',
  ogImage,
  ogType = 'website',
  keywords,
  preloadImage,
  preloadImageSrcSet,
  preloadImageSizes,
  jsonLd,
  noindex = false,
}) => {
  const routesMeta = (siteMetadata as unknown as {
    routes?: Record<string, { title?: string; description?: string; canonical?: string; ogType?: string; keywords?: string[] }>;
  }).routes || {};
  const normalizedLookupPath =
    path === '/' ? '/' : `/${path.replace(/^\/+|\/+$/g, '')}`;
  const routeConfig = routesMeta[normalizedLookupPath] || routesMeta[path] || {};

  const finalTitle = title || routeConfig.title || siteMetadata.name;
  const finalDescription = description || routeConfig.description || siteMetadata.description;

  // Canonical rule:
  // Cloudflare Pages serves nested vite-react-ssg directory outputs (<route>/index.html) with 200 OK at trailing-slash URLs.
  // Root '/' -> 'https://vaibhavgrand.in/' and all public subpages -> 'https://vaibhavgrand.in/<route>/'
  const ensureTrailingSlashUrl = (url: string): string => {
    const cleaned = url.replace(/\/+$/, '');
    return `${cleaned}/`;
  };

  let canonicalUrl = routeConfig.canonical;
  if (canonicalUrl) {
    canonicalUrl = ensureTrailingSlashUrl(
      canonicalUrl
        .replace(/^https?:\/\/vaibhavgrand\.(com|in)/, SITE_URL)
        .replace(/^https?:\/\/vaibhav-grand\.vercel\.app/, SITE_URL)
    );
  } else {
    const cleanPath = path.replace(/^\/+/, '').replace(/\/+$/, '');
    canonicalUrl = cleanPath ? `${SITE_URL}/${cleanPath}/` : `${SITE_URL}/`;
  }

  // Ensure og:image and twitter:image are absolute URLs on SITE_URL
  const toAbsoluteUrl = (imgUrl?: string): string => {
    if (!imgUrl) {
      return `${SITE_URL}/assets/images/vaibhav-grand-thumbnail-1200x630.png`;
    }
    if (imgUrl.startsWith('http://') || imgUrl.startsWith('https://')) {
      return imgUrl
        .replace(/^https?:\/\/vaibhavgrand\.(com|in)/, SITE_URL)
        .replace(/^https?:\/\/vaibhav-grand\.vercel\.app/, SITE_URL);
    }
    const clean = imgUrl.startsWith('/') ? imgUrl : `/${imgUrl}`;
    return `${SITE_URL}${clean}`;
  };

  const finalOgImage = toAbsoluteUrl(ogImage || siteMetadata.defaultOgImage);
  const finalOgType = ogType || routeConfig.ogType || 'website';
  const finalKeywords = keywords || routeConfig.keywords || [];

  return (
    <Head>
      {/* Primary Meta */}
      <title>{finalTitle}</title>
      <meta name="title" content={finalTitle} />
      <meta name="description" content={finalDescription} />
      <link rel="canonical" href={canonicalUrl} />
      {noindex && <meta name="robots" content="noindex, nofollow" />}
      {finalKeywords.length > 0 && (
        <meta name="keywords" content={finalKeywords.join(', ')} />
      )}

      {/* Open Graph / Facebook */}
      <meta property="og:type" content={finalOgType} />
      <meta property="og:url" content={canonicalUrl} />
      <meta property="og:title" content={finalTitle} />
      <meta property="og:description" content={finalDescription} />
      <meta property="og:image" content={finalOgImage} />
      <meta property="og:site_name" content={siteMetadata.name} />

      {/* Twitter Cards */}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:url" content={canonicalUrl} />
      <meta name="twitter:title" content={finalTitle} />
      <meta name="twitter:description" content={finalDescription} />
      <meta name="twitter:image" content={finalOgImage} />

      {/* LCP Image Preload */}
      {preloadImage && (
        <link
          rel="preload"
          as="image"
          href={preloadImage}
          {...(preloadImageSrcSet ? { imageSrcSet: preloadImageSrcSet } : {})}
          {...(preloadImageSizes ? { imageSizes: preloadImageSizes } : {})}
          fetchPriority="high"
        />
      )}

      {/* JSON-LD Structured Data */}
      {jsonLd && (
        <script type="application/ld+json">
          {JSON.stringify(jsonLd)}
        </script>
      )}
    </Head>
  );
};
