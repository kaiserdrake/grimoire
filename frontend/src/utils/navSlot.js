'use client';

import { useSyncExternalStore } from 'react';

// A spot in the navbar that a page's side panel can put its button into, so the
// panel's state stays with the page that owns it.
let node = null;
const listeners = new Set();

export const setNavSlot = (next) => {
  node = next;
  listeners.forEach((listener) => listener());
};

const subscribe = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useNavSlot = () => useSyncExternalStore(subscribe, () => node, () => null);
