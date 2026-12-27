'use client';

import { useState, useEffect, useRef } from 'react';
import {
  Modal, ModalOverlay, ModalContent, ModalHeader, ModalCloseButton,
  ModalBody, ModalFooter, Button, VStack, HStack, Text, Avatar,
  FormControl, FormLabel, Input, InputGroup, InputRightElement,
  IconButton, useToast, Badge, Box, Flex, Tabs, TabList, Tab, TabPanels, TabPanel,
} from '@chakra-ui/react';
import { FiSun, FiMoon, FiEye, FiEyeOff, FiPlus, FiAlertTriangle, FiCheck, FiX } from 'react-icons/fi';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import ShareLinkControls from '@/components/ShareLinkControls';
import { api } from '@/utils/api';
import ApiTokensSection from '@/components/ApiTokensSection';
import ConfirmButton from '@/components/ConfirmButton';

import { DEFAULT_PLATFORMS } from '@/constants/platforms';

const TABS = ['General', 'Integrations', 'Security'];
const tabStyle = {
  fontSize: 'sm', fontWeight: 600, bg: 'transparent', color: 'var(--color-text-muted)',
  border: 'none', borderBottom: '2px solid transparent', mb: '-1px',
  _selected: { color: 'var(--color-accent)', borderBottomColor: 'var(--color-accent)' },
  _active: { bg: 'var(--color-bg-hover)' },
};

export default function SettingsModal({ isOpen, onClose }) {
  const { user } = useAuth();
  const { theme, setLight, setDark } = useTheme();
  const toast = useToast();


  // ── Password state ────────────────────────────────────────────────────────
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword,     setNewPassword]     = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent,     setShowCurrent]     = useState(false);
  const [showNew,         setShowNew]         = useState(false);
  const [pwLoading,       setPwLoading]       = useState(false);

  const passwordsMatch   = newPassword === confirmPassword;
  const newPasswordValid = newPassword.length >= 8;
  const canSubmit = currentPassword && newPassword && confirmPassword && passwordsMatch && newPasswordValid;

  // ── Platform list state ───────────────────────────────────────────────────
  const [platforms,    setPlatforms]    = useState(DEFAULT_PLATFORMS);
  const [newPlatform,  setNewPlatform]  = useState('');
  const savedPlatforms = useRef(DEFAULT_PLATFORMS); // what the server last accepted
  const saveChain      = useRef(Promise.resolve());
  const pendingSaves   = useRef(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmForget, setConfirmForget] = useState(false);

  // ── IGDB state ────────────────────────────────────────────────────────────
  const [igdbClientId,     setIgdbClientId]     = useState('');
  const [igdbClientSecret, setIgdbClientSecret] = useState('');
  const [igdbClientIdSet,  setIgdbClientIdSet]  = useState(false); // true = value exists on server
  const [igdbSecretSet,    setIgdbSecretSet]     = useState(false);
  const [igdbSaved,        setIgdbSaved]        = useState(false);
  const [igdbLoading,      setIgdbLoading]      = useState(false);
  const [showClientId,     setShowClientId]     = useState(false);
  const [showSecret,       setShowSecret]       = useState(false);

  // Load saved platforms on open
  useEffect(() => {
    if (!isOpen) return;
    api.settings.get('platforms').then((val) => {
      if (Array.isArray(val) && val.length > 0) { savedPlatforms.current = val; setPlatforms(val); }
    }).catch(() => {});
    api.igdb.getCredentials().then((creds) => {
      setIgdbClientIdSet(!!creds.igdb_client_id);
      setIgdbSecretSet(!!creds.igdb_client_secret);
      setIgdbClientId('');
      setIgdbClientSecret('');
    }).catch(() => {});
  }, [isOpen]);

  // The list updates at once. Saves run one after another, and once they settle the
  // list shows what the server has, so a failed save rolls back.
  const savePlatforms = (updated) => {
    setPlatforms(updated);
    setConfirmReset(false);
    pendingSaves.current += 1;
    let ok = true;
    saveChain.current = saveChain.current.then(async () => {
      try {
        await api.settings.set('platforms', updated);
        savedPlatforms.current = updated;
      } catch (err) {
        ok = false;
        toast({ title: 'Error saving platforms', description: err.message, status: 'error', duration: 3000 });
      } finally {
        pendingSaves.current -= 1;
        if (!pendingSaves.current) setPlatforms(savedPlatforms.current);
      }
    });
    return saveChain.current.then(() => ok);
  };

  const handleAddPlatform = async () => {
    const trimmed = newPlatform.trim();
    if (!trimmed) return;
    if (platforms.includes(trimmed)) {
      toast({ title: 'Platform already exists', status: 'warning', duration: 2000 });
      return;
    }
    setNewPlatform('');
    // Give the typed name back if it could not be saved.
    if (!await savePlatforms([...platforms, trimmed])) setNewPlatform((typed) => typed || trimmed);
  };

  const handleRemovePlatform = (name) => savePlatforms(platforms.filter((p) => p !== name));

  const isDefaultList = platforms.length === DEFAULT_PLATFORMS.length
    && platforms.every((p, i) => p === DEFAULT_PLATFORMS[i]);
  const handleResetPlatforms = () => {
    if (!confirmReset) { setConfirmReset(true); return; }
    savePlatforms(DEFAULT_PLATFORMS);
  };

  // ── Password submit ───────────────────────────────────────────────────────
  const handleChangePassword = async () => {
    if (!canSubmit) return;
    setPwLoading(true);
    try {
      await api.users.changePassword(user.id, { currentPassword, newPassword });
      toast({ title: 'Password updated', status: 'success', duration: 3000 });
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
    } catch (err) {
      toast({ title: 'Error', description: err.message, status: 'error', duration: 4000 });
    } finally {
      setPwLoading(false);
    }
  };

  // The server replaces both values on every save and clears the one left out, so
  // saving needs the pair; removing them is its own action.
  const canSaveIgdb = !!igdbClientId.trim() && !!igdbClientSecret.trim();
  const halfFilled = !canSaveIgdb && !!(igdbClientId.trim() || igdbClientSecret.trim());

  const handleForgetIgdb = async () => {
    if (!confirmForget) { setConfirmForget(true); return; }
    setConfirmForget(false);
    try {
      await api.igdb.setCredentials({});
      setIgdbClientIdSet(false);
      setIgdbSecretSet(false);
      toast({ title: 'IGDB credentials removed', status: 'success', duration: 2500 });
    } catch (err) {
      toast({ title: 'Error removing credentials', description: err.message, status: 'error', duration: 3000 });
    }
  };

  const handleSaveIgdbCredentials = async () => {
    if (!canSaveIgdb) return;
    setIgdbLoading(true);
    try {
      await api.igdb.setCredentials({
        igdb_client_id: igdbClientId.trim(),
        igdb_client_secret: igdbClientSecret.trim(),
      });
      setIgdbClientIdSet(true);
      setIgdbSecretSet(true);
      setIgdbClientId('');
      setIgdbClientSecret('');
      setIgdbSaved(true);
      setTimeout(() => setIgdbSaved(false), 2500);
      toast({ title: 'IGDB credentials saved', status: 'success', duration: 2500 });
    } catch (err) {
      toast({ title: 'Error saving credentials', description: err.message, status: 'error', duration: 3000 });
    } finally {
      setIgdbLoading(false);
    }
  };

  const handleClose = () => {
    setCurrentPassword(''); setNewPassword(''); setConfirmPassword('');
    setIgdbClientId('');
    setIgdbClientSecret('');
    setIgdbClientIdSet(false);
    setIgdbSecretSet(false);
    setIgdbSaved(false);
    setShowClientId(false);
    setShowSecret(false);
    setConfirmReset(false);
    setConfirmForget(false);
    onClose();
  };

  const contentRef = useRef(null);

  return (
    <Modal isOpen={isOpen} onClose={handleClose} size="md" isCentered scrollBehavior="inside"
      initialFocusRef={contentRef} returnFocusOnClose={false}>
      <ModalOverlay />
      <ModalContent ref={contentRef} tabIndex={-1} _focus={{ outline: 'none' }} className="settings-tight" maxH="90vh">
        <ModalHeader>
          Settings
        </ModalHeader>
        <ModalCloseButton />
        <ModalBody pt={0} pb={5} overflowY="auto">
          <Tabs>
            <TabList borderBottom="1px solid var(--color-border)">
              {TABS.map((label) => <Tab key={label} {...tabStyle}>{label}</Tab>)}
            </TabList>
            {/* Not lazy: a freshly created API token must survive a tab switch. */}
            <TabPanels>
              <TabPanel px={0} pb={0} pt={4}>
                <VStack spacing={5} align="stretch">
                {/* ── Account ── */}
                <div className="settings-section">
                  <p className="settings-label">Account</p>
                  <HStack spacing={3}>
                    <Avatar size="md" name={user?.name} bg="var(--color-accent)" color="var(--color-accent-text)" />
                    <VStack align="start" spacing={0.5} flex={1}>
                      <HStack>
                        <Text fontWeight="600" fontSize="sm" color="var(--color-text-primary)">{user?.name}</Text>

                        <Badge fontSize="0.65rem" style={{
                          background: user?.role === 'Admin' ? 'var(--color-accent-subtle)' : 'var(--color-bg-hover)',
                          color: user?.role === 'Admin' ? 'var(--color-accent)' : 'var(--color-text-muted)',
                        }}>
                          {user?.role}
                        </Badge>
                      </HStack>
                      <Text fontSize="xs" color="var(--color-text-muted)">{user?.email}</Text>
                      <Text fontSize="xs" color="var(--color-text-muted)">
                        Member since {user?.created_at ? new Date(user.created_at).toLocaleDateString() : '—'}
                      </Text>
                    </VStack>
                  </HStack>
                </div>

                {/* ── Appearance ── */}
                <div className="settings-section">
                  <p className="settings-label">Appearance</p>
                  <div className="theme-toggle-row">
                    <Text fontSize="sm" color="var(--color-text-secondary)">Color theme</Text>
                    <div className="theme-options">
                      <button className={`theme-option-btn ${theme === 'light' ? 'active' : ''}`} onClick={setLight}>
                        <FiSun size={13} /> Light
                      </button>
                      <button className={`theme-option-btn ${theme === 'dark' ? 'active' : ''}`} onClick={setDark}>
                        <FiMoon size={13} /> Dark
                      </button>
                    </div>
                  </div>
                </div>

                {/* ── Platform List ── */}
                <div className="settings-section">
                  <p className="settings-label">Platform List</p>
                  <Text fontSize="xs" color="var(--color-text-muted)" mb={3}>
                    Platforms shown when adding a playthrough.
                  </Text>

                  {/* Existing platforms */}
                  <Flex as="ul" wrap="wrap" gap={1.5} mb={3} p={0} m={0} sx={{ listStyle: 'none' }}>
                    {platforms.map((name) => (
                      <HStack as="li" key={name} spacing={0.5} pl={2.5} pr={0.5} borderRadius="full"
                        bg="var(--color-bg-page)" borderWidth="1px" borderStyle="solid" borderColor="var(--color-border-subtle)">
                        <Text fontSize="xs" color="var(--color-text-primary)">{name}</Text>
                        <IconButton
                          size="xs" variant="ghost" borderRadius="full" minW="24px" h="24px"
                          aria-label={`Remove ${name}`} icon={<FiX size={12} />}
                          color="var(--color-text-muted)" _hover={{ color: 'var(--color-danger)' }}
                          sx={{ '@media (pointer: coarse)': { minWidth: '32px', height: '32px' } }}
                          onClick={() => handleRemovePlatform(name)}
                        />
                      </HStack>
                    ))}
                  </Flex>

                  {/* Add new platform */}
                  <HStack mb={3}>
                    <Input
                      size="sm" placeholder="Add platform…"
                      value={newPlatform}
                      onChange={(e) => setNewPlatform(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') handleAddPlatform(); }}
                      bg="var(--color-bg-page)" borderColor="var(--color-border)"
                      _focus={{ borderColor: 'var(--color-accent)', boxShadow: '0 0 0 1px var(--color-accent)' }}
                    />
                    <IconButton
                      size="sm" variant="primary" aria-label="Add platform" icon={<FiPlus size={15} />}
                      onClick={handleAddPlatform}
                    />
                  </HStack>

                  {!isDefaultList && (
                    <ConfirmButton armed={confirmReset} label="Reset to defaults" confirmLabel="Replace your list?"
                      icon="Reset to defaults" px={2} onClick={handleResetPlatforms} onDisarm={() => setConfirmReset(false)} />
                  )}
                </div>
                </VStack>
              </TabPanel>
              <TabPanel px={0} pb={0} pt={4}>
                <VStack spacing={5} align="stretch">
                {/* ── IGDB Integration ── */}
                <div className="settings-section">
                  <p className="settings-label">IGDB Integration</p>
                  {(!igdbClientIdSet || !igdbSecretSet) && (
                    <Box mb={3} px={3} py={2} borderRadius="md"
                      bg="var(--color-warning-subtle)" borderWidth="1px" borderColor="var(--color-warning)"
                    >
                      <HStack spacing={2} align="flex-start" color="var(--color-warning)">
                        <Box flexShrink={0} mt="2px"><FiAlertTriangle size={14} /></Box>
                        <Text fontSize="xs" fontWeight="500" m={0}>
                          IGDB credentials not set — game search will not work until both are provided.
                        </Text>
                      </HStack>
                    </Box>
                  )}
                  <Text fontSize="xs" color="var(--color-text-muted)" mb={3}>
                    Required for searching games when adding to your library.{' '}
                    <a href="https://dev.twitch.tv/console" target="_blank" rel="noopener noreferrer"
                      style={{ color: 'var(--color-accent)', textDecoration: 'underline' }}>
                      Get your credentials from the Twitch Developer Console.
                    </a>
                  </Text>
                  <VStack spacing={2} align="stretch">
                    <InputGroup size="sm">
                      <Input
                        type={showClientId ? 'text' : 'password'}
                        placeholder={igdbClientIdSet ? '••••••••••••••••' : 'Client ID'}
                        value={igdbClientId}
                        onChange={(e) => setIgdbClientId(e.target.value)}
                        bg="var(--color-bg-page)" borderColor="var(--color-border)"
                        _focus={{ borderColor: 'var(--color-accent)', boxShadow: '0 0 0 1px var(--color-accent)' }}
                        fontFamily="mono"
                      />
                      {igdbClientId && (
                      <InputRightElement>
                        <IconButton size="xs" variant="ghost" aria-label="Toggle client ID visibility"
                          icon={showClientId ? <FiEyeOff size={13} /> : <FiEye size={13} />}
                          onClick={() => setShowClientId(!showClientId)} />
                      </InputRightElement>
                      )}
                    </InputGroup>
                    <InputGroup size="sm">
                      <Input
                        type={showSecret ? 'text' : 'password'}
                        placeholder={igdbSecretSet ? '••••••••••••••••' : 'Client Secret'}
                        value={igdbClientSecret}
                        onChange={(e) => setIgdbClientSecret(e.target.value)}
                        bg="var(--color-bg-page)" borderColor="var(--color-border)"
                        _focus={{ borderColor: 'var(--color-accent)', boxShadow: '0 0 0 1px var(--color-accent)' }}
                        fontFamily="mono"
                      />
                      {igdbClientSecret && (
                      <InputRightElement>
                        <IconButton size="xs" variant="ghost" aria-label="Toggle secret visibility"
                          icon={showSecret ? <FiEyeOff size={13} /> : <FiEye size={13} />}
                          onClick={() => setShowSecret(!showSecret)} />
                      </InputRightElement>
                      )}
                    </InputGroup>
                    {halfFilled && (
                      <Text fontSize="xs" color="var(--color-text-muted)">
                        Enter both values — saving replaces the pair.
                      </Text>
                    )}
                    <Flex justify="space-between" align="center" gap={2} wrap="wrap">
                      <Button size="sm" variant="primary" isLoading={igdbLoading}
                        leftIcon={igdbSaved ? <FiCheck size={14} /> : undefined}
                        onClick={handleSaveIgdbCredentials}
                        isDisabled={!canSaveIgdb && !igdbSaved}
                      >
                        {igdbSaved ? 'Saved' : 'Save Credentials'}
                      </Button>
                      {(igdbClientIdSet || igdbSecretSet) && (
                        <ConfirmButton armed={confirmForget} label="Remove saved credentials" confirmLabel="Remove both?"
                          icon="Remove saved" px={2} onClick={handleForgetIgdb} onDisarm={() => setConfirmForget(false)} />
                      )}
                    </Flex>
                  </VStack>
                </div>

                {/* ── API Tokens ── */}
                <ApiTokensSection isOpen={isOpen} />

                <div className="settings-section">
                  <p className="settings-label">Focus README</p>
                  <Text fontSize="xs" mb={2}>Anyone with this link can read the README of whichever game you put in focus.</Text>
                  {isOpen && <ShareLinkControls key={user?.id} />}
                </div>
                </VStack>
              </TabPanel>
              <TabPanel px={0} pb={0} pt={4}>
                <VStack spacing={5} align="stretch">
                {/* ── Change Password ── */}
                <div className="settings-section">
                  <p className="settings-label">Change Password</p>
                  <VStack spacing={3}>
                    <FormControl>
                      <FormLabel fontSize="xs" color="var(--color-text-secondary)" mb={1}>Current password</FormLabel>
                      <InputGroup size="sm">
                        <Input
                          type={showCurrent ? 'text' : 'password'}
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          bg="var(--color-bg-page)" borderColor="var(--color-border)"
                          _focus={{ borderColor: 'var(--color-accent)', boxShadow: '0 0 0 1px var(--color-accent)' }}
                        />
                        <InputRightElement>
                          <IconButton size="xs" variant="ghost" aria-label="Toggle current password visibility"
                            icon={showCurrent ? <FiEyeOff size={13} /> : <FiEye size={13} />}
                            onClick={() => setShowCurrent(!showCurrent)} />
                        </InputRightElement>
                      </InputGroup>
                    </FormControl>

                    <FormControl>
                      <FormLabel fontSize="xs" color="var(--color-text-secondary)" mb={1}>
                        New password <Text as="span" color="var(--color-text-muted)">(min. 8 characters)</Text>
                      </FormLabel>
                      <InputGroup size="sm">
                        <Input
                          type={showNew ? 'text' : 'password'}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          bg="var(--color-bg-page)"
                          borderColor={newPassword && !newPasswordValid ? 'var(--color-danger)' : 'var(--color-border)'}
                          _focus={{ borderColor: 'var(--color-accent)', boxShadow: '0 0 0 1px var(--color-accent)' }}
                        />
                        <InputRightElement>
                          <IconButton size="xs" variant="ghost" aria-label="Toggle new password visibility"
                            icon={showNew ? <FiEyeOff size={13} /> : <FiEye size={13} />}
                            onClick={() => setShowNew(!showNew)} />

                        </InputRightElement>

                      </InputGroup>
                    </FormControl>

                    <FormControl>
                      <FormLabel fontSize="xs" color="var(--color-text-secondary)" mb={1}>Confirm new password</FormLabel>

                      <Input
                        size="sm" type="password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        bg="var(--color-bg-page)"
                        borderColor={confirmPassword && !passwordsMatch ? 'var(--color-danger)' : 'var(--color-border)'}
                        _focus={{ borderColor: 'var(--color-accent)', boxShadow: '0 0 0 1px var(--color-accent)' }}
                      />
                      {confirmPassword && !passwordsMatch && (
                        <Text fontSize="xs" color="var(--color-danger)" mt={1}>Passwords do not match</Text>
                      )}
                    </FormControl>

                    <Button size="sm" width="full" variant="primary"
                      onClick={handleChangePassword} isLoading={pwLoading} isDisabled={!canSubmit}>

                      Update Password
                    </Button>
                  </VStack>
                </div>
                </VStack>
              </TabPanel>
            </TabPanels>
          </Tabs>
        </ModalBody>
        <ModalFooter>
          <Button size="sm" variant="ghost" onClick={handleClose}>Close</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
