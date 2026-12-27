import { Button, useDisclosure } from '@chakra-ui/react';
import { useAuth } from '@/context/AuthContext';
import EmptyState from '@/components/EmptyState';
import Loading from '@/components/Loading';
import LoginModal from '@/components/LoginModal';

export default function SignInPrompt({ children }) {
  const { loading } = useAuth();
  const { isOpen, onOpen, onClose } = useDisclosure();
  if (loading) return <Loading compact />;
  return (
    <>
      <EmptyState title={children}
        action={<Button size="sm" variant="primary" onClick={onOpen}>Sign in</Button>} />
      <LoginModal isOpen={isOpen} onClose={onClose} />
    </>
  );
}
