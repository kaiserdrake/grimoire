'use client';

import { Box, HStack, Input, Tab, TabList, TabPanel, TabPanels, Tabs, Text, VStack } from '@chakra-ui/react';
import { FiCamera, FiImage, FiLink, FiUpload } from 'react-icons/fi';
import CameraCapture from '@/components/CameraCapture';
import Loading from '@/components/Loading';

export const IMAGE_TAB = { existing: 0, upload: 1, url: 2, camera: 3 };

const TABS = [['Existing', FiImage], ['Upload', FiUpload], ['From URL', FiLink], ['Camera', FiCamera]];

const inputStyle = { background: 'var(--color-bg-subtle)', borderColor: 'var(--color-border)', color: 'var(--color-text-primary)' };

// The four ways of choosing an image, shared by the note and map image modals.
// `items` is null while the existing images load. The caller owns every value.
export default function ImagePickerTabs({
  tab, onTabChange, items, apiBase, selectedId, onPick, emptyText,
  inputId, file, onFile, url, onUrl, cameraActive,
}) {
  return (
    <Tabs index={tab} onChange={onTabChange} size="sm" variant="unstyled">
      <TabList mb={3} flexWrap="wrap">
        {TABS.map(([label, Icon]) => (
          <Tab key={label} fontSize="xs" color="var(--color-text-muted)" bg="transparent" borderRadius="md"
            _selected={{ bg: 'var(--color-accent-subtle)', color: 'var(--color-accent)', fontWeight: 600 }}
            _hover={{ color: 'var(--color-text-primary)' }}>
            <HStack spacing={1}><Icon size={11} /><span>{label}</span></HStack>
          </Tab>
        ))}
      </TabList>
      <TabPanels>
        <TabPanel p={0}>
          {items === null ? (
            <Loading compact py={4} />
          ) : items.length === 0 ? (
            <Box py={6} textAlign="center">
              <Text fontSize="sm" color="var(--color-text-muted)" fontStyle="italic">{emptyText}</Text>
              <Text fontSize="xs" mt={1} color="var(--color-text-muted)">
                Use the Upload or From URL tab to add one.
              </Text>
            </Box>
          ) : (
            <Box className="image-pick-grid">
              {items.map((att) => {
                const name = att.original_name || att.filename;
                return (
                  <button key={att.id} type="button" className="image-pick"
                    aria-pressed={selectedId === undefined ? undefined : selectedId === att.id}
                    onClick={() => onPick(att)}>
                    <span className="image-pick-thumb">
                      <img loading="lazy" decoding="async" src={`${apiBase}${att.url}`} alt="" />
                    </span>
                    <span className="image-pick-name">{name}</span>
                  </button>
                );
              })}
            </Box>
          )}
        </TabPanel>

        <TabPanel p={0}>
          <Box as="label" htmlFor={inputId}
            display="flex" flexDirection="column" alignItems="center" justifyContent="center"
            py={6} cursor="pointer" bg="var(--color-bg-subtle)" color="var(--color-text-muted)"
            borderWidth="2px" borderStyle="dashed" borderColor="var(--color-border)" borderRadius="var(--radius-md)">
            <FiUpload size={22} style={{ marginBottom: '0.4rem' }} />
            <Text fontSize="sm">{file ? file.name : 'Click to select an image'}</Text>
            <Text fontSize="xs" mt={0.5}>PNG, JPG, WebP, GIF</Text>
            <input id={inputId} type="file" accept="image/png,image/jpeg,image/webp,image/gif"
              style={{ display: 'none' }} onChange={(e) => onFile(e.target.files[0] || null)} />
          </Box>
        </TabPanel>

        <TabPanel p={0}>
          <VStack spacing={2} align="stretch">
            <Input value={url} onChange={(e) => onUrl(e.target.value)} aria-label="Image URL"
              placeholder="https://example.com/image.png" size="sm" style={inputStyle} />
            <Text fontSize="xs" color="var(--color-text-muted)">
              Image will be downloaded and hosted locally.
            </Text>
          </VStack>
        </TabPanel>

        <TabPanel p={0}>
          {cameraActive && tab === IMAGE_TAB.camera && <CameraCapture active onCapture={onFile} />}
        </TabPanel>
      </TabPanels>
    </Tabs>
  );
}
