'use client';

import Link from 'next/link';
import { Button, Heading, VStack } from '@chakra-ui/react';

export default function ErrorPage({ reset }) {
  return (
    <VStack minH="60vh" justify="center" spacing={5} px={4} textAlign="center">
      <Heading size="lg" color="var(--color-text-primary)">Something went wrong</Heading>
      <Button onClick={reset}>Try again</Button>
      <Link href="/" style={{ color: 'var(--color-accent)' }}>Back to Home</Link>
    </VStack>
  );
}
