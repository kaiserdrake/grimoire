'use client';

import Link from 'next/link';
import { Box, Button } from '@chakra-ui/react';
import { FiCompass } from 'react-icons/fi';
import Navbar from '@/components/Navbar';
import EmptyState from '@/components/EmptyState';

export default function NotFound() {
  return (
    <>
      <Navbar />
      <Box maxW="420px" mx="auto" mt={{ base: 8, md: 16 }} px={4}>
        <Box borderWidth="1px" borderStyle="solid" borderColor="var(--color-border-subtle)"
          borderRadius="var(--radius-md)" bg="var(--color-bg-surface)">
          <EmptyState icon={<FiCompass size={22} />} title="Page not found" description="404"
            action={<Button size="sm" variant="primary" as={Link} href="/" textDecoration="none">Back to Home</Button>} />
        </Box>
      </Box>
    </>
  );
}
