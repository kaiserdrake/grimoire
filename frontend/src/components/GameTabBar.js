'use client';

import { useRouter, usePathname } from 'next/navigation';
import { Tooltip } from '@chakra-ui/react';
import { FiFileText, FiMap, FiActivity, FiSettings, FiSliders } from 'react-icons/fi';

// hasPlaythroughs: true = enabled, false = Notes/Maps grayed out, undefined/null = still loading (show enabled)
export default function GameTabBar({ gameId, ptId, hasPlaythroughs = true }) {
  const router   = useRouter();
  const pathname = usePathname();

  const activeTab = pathname.endsWith('/playthrough') ? 'playthrough'
    : pathname.endsWith('/map')      ? 'map'
    : pathname.endsWith('/builds')   ? 'builds'
    : pathname.endsWith('/settings') ? 'settings'
    : 'notes';

  const tabs = [
    { key: 'playthrough', label: 'Playthrough', icon: FiActivity, href: `/game/${gameId}/${ptId}/playthrough`, disabled: false },
    { key: 'notes',       label: 'Notes',       icon: FiFileText, href: `/game/${gameId}/${ptId}/notes`,       disabled: !hasPlaythroughs },
    { key: 'map',         label: 'Maps',         icon: FiMap,      href: `/game/${gameId}/${ptId}/map`,         disabled: !hasPlaythroughs },
    // Builds belong to the game, so they don't need a playthrough.
    { key: 'builds',      label: 'Builds',      icon: FiSliders,  href: `/game/${gameId}/${ptId}/builds`,      disabled: false },
    { key: 'settings',    label: 'Settings',    icon: FiSettings, href: `/game/${gameId}/${ptId}/settings`,    disabled: !hasPlaythroughs },
  ];

  return (
    <div className="game-tab-bar" role="tablist" aria-label="Game sections">
      {tabs.map(tab => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.key;
        const btn = (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            aria-current={isActive ? 'page' : undefined}
            className={`game-tab-btn${isActive ? ' active' : ''}${tab.disabled ? ' disabled' : ''}`}
            onClick={() => !tab.disabled && router.push(tab.href)}
            disabled={tab.disabled}
          >
            <Icon size={13} />
            {tab.label}
          </button>
        );
        const wrapClass = tab.key === 'settings' ? 'game-tab-right' : undefined;
        return tab.disabled ? (
          <Tooltip key={tab.key} label="Add a playthrough first" hasArrow placement="bottom" openDelay={200}>
            <span className={wrapClass}>{btn}</span>
          </Tooltip>
        ) : (
          <span key={tab.key} className={wrapClass}>{btn}</span>
        );
      })}
    </div>
  );
}
