'use client';

import { useState, useRef } from 'react';
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalCloseButton,
  ModalBody, ModalFooter, FormControl, FormLabel, Input, Button,
  VStack, Text, useToast, InputGroup, InputRightElement, IconButton,
} from '@chakra-ui/react';
import { FiEye, FiEyeOff } from 'react-icons/fi';
import { useAuth } from '@/context/AuthContext';

export default function LoginModal({ isOpen, onClose }) {
  const { login } = useAuth();
  const toast = useToast();
  const [usernameOrEmail, setUsernameOrEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const [error, setError] = useState('');
  const nameRef = useRef(null);

  // Errors stay in the form; reopening starts clean.
  const close = () => { setError(''); onClose(); };
  const edit = (set) => (e) => { setError(''); set(e.target.value); };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isLoading) return;
    if (!usernameOrEmail || !password) {
      setError('Please fill in both fields.');
      return;
    }
    setError('');
    setIsLoading(true);
    const result = await login(usernameOrEmail, password);
    setIsLoading(false);
    if (result.success) {
      toast({ title: 'Welcome back!', status: 'success', duration: 2000 });
      setUsernameOrEmail('');
      setPassword('');
      onClose();
    } else {
      setError(result.message || 'Login failed.');
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={close} isCentered returnFocusOnClose={false} initialFocusRef={nameRef}>
      <ModalOverlay />
      <ModalContent as="form" onSubmit={handleSubmit}>
        <ModalHeader>
          Sign in to Grimoire
        </ModalHeader>
        <ModalCloseButton />
        <ModalBody py={6}>
          <VStack spacing={4}>
            <FormControl>
              <FormLabel fontSize="sm" color="var(--color-text-secondary)">Username or Email</FormLabel>
              <Input
                ref={nameRef}
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoFocus
                value={usernameOrEmail}
                onChange={edit(setUsernameOrEmail)}
                placeholder="Enter username or email"
                bg="var(--color-bg-subtle)"
                borderColor="var(--color-border)"
                _focus={{ borderColor: 'var(--color-accent)', boxShadow: '0 0 0 1px var(--color-accent)' }}
              />
            </FormControl>
            <FormControl>
              <FormLabel fontSize="sm" color="var(--color-text-secondary)">Password</FormLabel>
              <InputGroup>
                <Input
                  type={showPassword ? 'text' : 'password'}
                  name="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={edit(setPassword)}
                  placeholder="Enter password"
                  bg="var(--color-bg-subtle)"
                  borderColor="var(--color-border)"
                  _focus={{ borderColor: 'var(--color-accent)', boxShadow: '0 0 0 1px var(--color-accent)' }}
                />
                <InputRightElement>
                  <IconButton
                    size="sm"
                    variant="ghost"
                    icon={showPassword ? <FiEyeOff size={15} /> : <FiEye size={15} />}
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label="Toggle password visibility"
                  />
                </InputRightElement>
              </InputGroup>
            </FormControl>
            {error && (
              <Text role="alert" fontSize="sm" color="var(--color-danger)" alignSelf="stretch" m={0}>{error}</Text>
            )}
          </VStack>
        </ModalBody>
        <ModalFooter gap={2}>
          <Button variant="ghost" onClick={close} size="sm">Cancel</Button>
          <Button
            type="submit"
            variant="primary"
            isLoading={isLoading}
            size="sm"
          >
            Sign In
          </Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
