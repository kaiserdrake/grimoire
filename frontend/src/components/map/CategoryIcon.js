'use client';

// ── Pin type icon (React, no Leaflet) ─────────────────────────────────────────
// <CategoryIcon> props:
//   color    pin colour id (PIN_COLORS), e.g. 'red'. Default 'blue'.
//   icon     built-in icon id (PIN_TYPES), e.g. 'treasure'. Default 'location'.
//            An 'att:<id>' icon is never drawn as a built-in: it uses iconSrc, or the
//            location pin when iconSrc is missing, unsafe or fails to load.
//   iconSrc  string | null. Vetted absolute URL of an image icon (a category's `icon_src`).
//            Used only when isSafeIconSrc(iconSrc) passes; drawn as a round image inside a
//            ring in the pin colour.
//   size     px, default 32.

import { useState } from 'react';
import { PinIcon } from '@/constants/pins';
import { isSafeIconSrc } from '@/utils/mapCategories.mjs';

export default function CategoryIcon({ color = 'blue', icon = 'location', iconSrc = null, size = 32 }) {
  const [failedSrc, setFailedSrc] = useState(null);
  const useImage = isSafeIconSrc(iconSrc) && failedSrc !== iconSrc;
  if (useImage) {
    return (
      <div
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          background: `var(--color-pin-${color})`,
          padding: 2,
          boxSizing: 'border-box',
          flexShrink: 0,
        }}
      >
        <img
          src={iconSrc}
          alt=""
          width={size - 4}
          height={size - 4}
          referrerPolicy="no-referrer"
          draggable={false}
          loading="lazy"
          onError={() => setFailedSrc(iconSrc)}
          style={{ width: '100%', height: '100%', objectFit: 'contain', borderRadius: '50%', display: 'block' }}
        />
      </div>
    );
  }
  const builtIn = typeof icon === 'string' && icon.startsWith('att:') ? 'location' : icon;
  return <PinIcon color={color} icon={builtIn} size={size} />;
}
