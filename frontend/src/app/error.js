'use client';

import { Component } from 'react';
import Link from 'next/link';
import { Box, Button, HStack } from '@chakra-ui/react';
import { FiAlertTriangle } from 'react-icons/fi';
import Navbar from '@/components/Navbar';
import EmptyState from '@/components/EmptyState';

// If the navbar is what broke, drop it rather than lose the error page too.
class Optional extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

export default function ErrorPage({ reset }) {
  return (
    <>
      <Optional><Navbar /></Optional>
      <Box maxW="420px" mx="auto" mt={{ base: 8, md: 16 }} px={4}>
        <Box borderWidth="1px" borderStyle="solid" borderColor="var(--color-border-subtle)"
          borderRadius="var(--radius-md)" bg="var(--color-bg-surface)">
          <EmptyState icon={<FiAlertTriangle size={22} />} title="Something went wrong"
            action={(
              <HStack spacing={2} justify="center">
                <Button size="sm" variant="primary" onClick={reset}>Try again</Button>
                <Button size="sm" variant="ghost" as={Link} href="/" textDecoration="none">Back to Home</Button>
              </HStack>
            )} />
        </Box>
      </Box>
    </>
  );
}
