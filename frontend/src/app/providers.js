'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { ChakraProvider, extendTheme } from '@chakra-ui/react';
import { AuthProvider } from '@/context/AuthContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { LastVisitedProvider } from '@/context/LastVisitedContext';
import { TabStateProvider } from '@/context/TabStateContext';
import { FocusProvider } from '@/context/FocusContext';
import { buildChakraTokens } from '@/theme/tokens.mjs';
import { buildChakraComponents } from '@/theme/components.mjs';

const chakraTokens = buildChakraTokens();

const chakraTheme = extendTheme({
  config: {
    initialColorMode: 'system',
    useSystemColorMode: false,
  },
  ...chakraTokens,
  styles: {
    global: {
      body: {
        bg: 'var(--color-bg-page)',
        color: 'var(--color-text-primary)',
        fontFamily: 'var(--font-sans)',
      },
    },
  },
  components: buildChakraComponents(),
});

// Clear non-keyboard focus left behind on route changes so tooltips on
// newly-mounted controls never pop up without hover or deliberate Tab focus.
function RouteFocusReset() {
  const pathname = usePathname();
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const el = document.activeElement;
      if (!(el instanceof HTMLElement) || el === document.body) return;
      if (el.matches('input, textarea, select, [contenteditable="true"], :focus-visible')) return;
      el.blur();
    });
    return () => cancelAnimationFrame(id);
  }, [pathname]);
  return null;
}

export function Providers({ children }) {
  return (
    <ChakraProvider theme={chakraTheme} resetCSS={false}>
      <ThemeProvider>
        <AuthProvider>
          <LastVisitedProvider>
            <FocusProvider>
              <TabStateProvider>
                <RouteFocusReset />
                {children}
              </TabStateProvider>
            </FocusProvider>
          </LastVisitedProvider>
        </AuthProvider>
      </ThemeProvider>
    </ChakraProvider>
  );
}
