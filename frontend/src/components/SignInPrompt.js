import { Spinner, Text } from '@chakra-ui/react';
import { useAuth } from '@/context/AuthContext';

export default function SignInPrompt({ children }) {
  const { loading } = useAuth();
  return loading
    ? <Spinner color="var(--color-accent)" />
    : <Text color="var(--color-text-muted)">{children}</Text>;
}
