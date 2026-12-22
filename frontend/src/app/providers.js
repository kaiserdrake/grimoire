'use client';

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

export function Providers({ children }) {
  return (
    <ChakraProvider theme={chakraTheme} resetCSS={false}>
      <ThemeProvider>
        <AuthProvider>
          <LastVisitedProvider>
            <FocusProvider>
              <TabStateProvider>
                {children}
              </TabStateProvider>
            </FocusProvider>
          </LastVisitedProvider>
        </AuthProvider>
      </ThemeProvider>
    </ChakraProvider>
  );
}
