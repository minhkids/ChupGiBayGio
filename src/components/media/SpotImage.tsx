import { useState } from 'react';
import { SPOT_IMAGE_PLACEHOLDER, spotImageSrc } from '../../utils/spotMedia';

interface SpotImageProps {
  src: string | null | undefined;
  alt: string;
  width: number;
  className?: string;
}

function SpotImageInner({ src, alt, width, className }: SpotImageProps & { src: string }) {
  const sized = spotImageSrc(src, width);
  const [current, setCurrent] = useState(sized);
  return (
    <img
      src={current}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={className}
      onError={() => setCurrent(previous => (previous !== src && src ? src : SPOT_IMAGE_PLACEHOLDER))}
    />
  );
}

/** Shows a resized cover, then the original, then a placeholder if both fail. */
export function SpotImage({ src, alt, width, className }: SpotImageProps) {
  const original = src || SPOT_IMAGE_PLACEHOLDER;
  return <SpotImageInner key={`${original}:${width}`} src={original} alt={alt} width={width} className={className} />;
}
