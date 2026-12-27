'use client';

import { Box } from '@chakra-ui/react';
import { TAG_CONFIG, TAG_STYLE } from '@/constants/tags';
import { PT_STATUS_LABELS } from '@/constants/playthroughs';
import { cardStatus } from '@/utils/libraryView.mjs';
import { coverSrc, fallbackToGenericCover } from '@/utils/cover';

export default function GameCardView({ game, onClick }) {
  const tagCfg = game.tag ? TAG_CONFIG[game.tag] : null;
  const status = cardStatus(game);
  const statusLabel = PT_STATUS_LABELS[status] ?? TAG_CONFIG[status]?.label;
  const statusStyle = TAG_STYLE[status];

  return (
    <Box
      className="game-card"
      onClick={onClick}
      role="button"
      tabIndex={0}
      aria-label={statusLabel ? `${game.title}, ${statusLabel}` : game.title}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onClick?.(); }}
    >
      {/* Cover image */}
      <div
        className="game-card-cover"
        style={tagCfg ? {
          boxShadow: `0 0 0 1.5px color-mix(in srgb, ${tagCfg.color} 55%, transparent), 0 2px 8px color-mix(in srgb, ${tagCfg.color} 22%, transparent)`,
        } : undefined}
      >
        <img
          loading="lazy" decoding="async"
          src={coverSrc(game.cover_url)}
          alt={game.title}
          onError={fallbackToGenericCover}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />

        {statusLabel && (
          <span className="game-card-status"
            style={{ background: statusStyle.bg, color: statusStyle.color, borderColor: statusStyle.color }}>
            {statusLabel}
          </span>
        )}

        <div className="game-card-caption">
          <span>{game.title}</span>
        </div>
      </div>
    </Box>
  );
}
