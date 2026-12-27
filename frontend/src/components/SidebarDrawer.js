'use client';

import { useRef } from 'react';
import { Drawer, DrawerCloseButton, DrawerContent, DrawerOverlay } from '@chakra-ui/react';

// Phones: the Notes and Maps file browser slides in from the left.
export default function SidebarDrawer({ isOpen, onClose, title, children }) {
  const contentRef = useRef(null);
  return (
    <Drawer isOpen={isOpen} placement="left" onClose={onClose}
      initialFocusRef={contentRef} returnFocusOnClose={false}>
      <DrawerOverlay />
      <DrawerContent ref={contentRef} tabIndex={-1} _focus={{ outline: 'none' }}
        aria-label={title} className="sidebar-drawer">
        <div className="sidebar-drawer-head">
          <span>{title}</span>
          <DrawerCloseButton position="static" />
        </div>
        {children}
      </DrawerContent>
    </Drawer>
  );
}
