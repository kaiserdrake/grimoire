'use client';

import Link from 'next/link';
import { Heading, Text, VStack } from '@chakra-ui/react';

export default function NotFound() {
  return (
    <VStack minH="60vh" justify="center" spacing={5} px={4} textAlign="center">
      <Text color="var(--color-text-muted)">404</Text>
      <Heading size="lg" color="var(--color-text-primary)">Page not found</Heading>
      <Link href="/" style={{ color: 'var(--color-accent)' }}>Back to Home</Link>
    </VStack>
  );
}
