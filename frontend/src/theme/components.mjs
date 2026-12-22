// Pure Chakra UI v2 component theme definitions for Grimoire.
// Kept in a dependency-free .mjs module so unit tests can validate variants
// and modal chrome invariants directly with `node --test`.

export const BUTTON_VARIANT_NAMES = ['primary', 'secondary', 'ghost', 'danger'];

export function buildChakraComponents() {
  const secondaryStyle = {
    bg: 'var(--color-bg-surface)',
    color: 'var(--color-text-primary)',
    border: '1px solid var(--color-border)',
    _hover: {
      bg: 'var(--color-bg-hover)',
      borderColor: 'var(--color-border)',
      _disabled: {
        bg: 'var(--color-bg-surface)',
      },
    },
    _active: {
      bg: 'var(--color-bg-subtle)',
    },
  };

  return {
    Heading: {
      baseStyle: {
        fontFamily: 'var(--font-display)',
        color: 'var(--color-text-primary)',
      },
    },
    Button: {
      baseStyle: {
        borderRadius: 'var(--radius-sm)',
        fontWeight: 600,
        transitionProperty: 'background-color, border-color, color, opacity, box-shadow',
        transitionDuration: '140ms',
        _focusVisible: {
          outline: '2px solid var(--color-accent)',
          outlineOffset: '2px',
          boxShadow: 'none',
        },
        _disabled: {
          opacity: 0.45,
          cursor: 'not-allowed',
        },
      },
      variants: {
        primary: {
          bg: 'var(--color-accent)',
          color: 'var(--color-accent-text)',
          border: '1px solid transparent',
          _hover: {
            bg: 'var(--color-accent-hover)',
            _disabled: {
              bg: 'var(--color-accent)',
            },
          },
          _active: {
            bg: 'var(--color-accent-hover)',
          },
        },
        secondary: secondaryStyle,
        ghost: {
          bg: 'transparent',
          color: 'var(--color-text-secondary)',
          border: '1px solid transparent',
          boxShadow: 'none',
          _hover: {
            bg: 'var(--color-bg-hover)',
            color: 'var(--color-text-primary)',
            _disabled: {
              bg: 'transparent',
            },
          },
          _active: {
            bg: 'var(--color-bg-subtle)',
          },
        },
        danger: {
          bg: 'var(--color-danger)',
          color: 'var(--color-text-inverse)',
          border: '1px solid transparent',
          _hover: {
            opacity: 0.9,
            _disabled: {
              opacity: 0.45,
            },
          },
          _active: {
            opacity: 0.85,
          },
        },
        // Backwards-compatible aliases for Chakra's built-in solid/outline names
        solid: {
          bg: 'var(--color-bg-subtle)',
          color: 'var(--color-text-primary)',
          border: '1px solid var(--color-border)',
          _hover: {
            bg: 'var(--color-bg-hover)',
            _disabled: {
              bg: 'var(--color-bg-subtle)',
            },
          },
        },
        outline: secondaryStyle,
      },
    },
    Input: {
      defaultProps: { focusBorderColor: 'var(--color-accent)' },
      variants: {
        outline: {
          field: {
            bg: 'var(--color-bg-surface)',
            borderColor: 'var(--color-border)',
            color: 'var(--color-text-primary)',
            borderRadius: 'var(--radius-sm)',
            _placeholder: { color: 'var(--color-text-muted)' },
            _hover: { borderColor: 'var(--color-border)' },
            _focus: { borderColor: 'var(--color-accent)', boxShadow: '0 0 0 1px var(--color-accent)' },
          },
        },
      },
    },
    Select: {
      defaultProps: { focusBorderColor: 'var(--color-accent)' },
      variants: {
        outline: {
          field: {
            bg: 'var(--color-bg-surface)',
            borderColor: 'var(--color-border)',
            color: 'var(--color-text-primary)',
            borderRadius: 'var(--radius-sm)',
            _focus: { borderColor: 'var(--color-accent)', boxShadow: '0 0 0 1px var(--color-accent)' },
          },
        },
      },
    },
    Textarea: {
      defaultProps: { focusBorderColor: 'var(--color-accent)' },
      variants: {
        outline: {
          bg: 'var(--color-bg-surface)',
          borderColor: 'var(--color-border)',
          color: 'var(--color-text-primary)',
          borderRadius: 'var(--radius-sm)',
          _placeholder: { color: 'var(--color-text-muted)' },
          _focus: { borderColor: 'var(--color-accent)', boxShadow: '0 0 0 1px var(--color-accent)' },
        },
      },
    },
    Modal: {
      baseStyle: {
        overlay: {
          bg: 'rgba(14, 17, 23, 0.56)',
          backdropFilter: 'blur(4px)',
        },
        dialog: {
          bg: 'var(--color-bg-surface)',
          color: 'var(--color-text-primary)',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-lg)',
          boxShadow: 'var(--shadow-lg)',
        },
        header: {
          fontFamily: 'var(--font-display)',
          color: 'var(--color-text-primary)',
          borderBottom: '1px solid var(--color-border-subtle)',
          fontWeight: 700,
        },
        body: {
          overflowY: 'auto',
          overscrollBehavior: 'contain',
        },
        footer: {
          borderTop: '1px solid var(--color-border-subtle)',
        },
        closeButton: {
          border: 'none',
          boxShadow: 'none',
          bg: 'transparent',
          w: '28px',
          h: '28px',
          minW: '28px',
          fontSize: '13px',
          top: '12px',
          right: '12px',
          borderRadius: 'var(--radius-sm)',
          color: 'var(--color-text-muted)',
          _hover: {
            bg: 'var(--color-bg-hover)',
            color: 'var(--color-text-primary)',
          },
          _focusVisible: {
            outline: '2px solid var(--color-accent)',
            outlineOffset: '2px',
            boxShadow: 'none',
          },
        },
      },
    },
    Menu: {
      baseStyle: {
        list: {
          bg: 'var(--color-bg-surface)',
          borderColor: 'var(--color-border)',
          borderRadius: 'var(--radius-md)',
          boxShadow: 'var(--shadow-md)',
        },
        item: {
          bg: 'transparent',
          color: 'var(--color-text-primary)',
          _hover: { bg: 'var(--color-bg-hover)' },
          _focus: { bg: 'var(--color-bg-hover)' },
        },
      },
    },
    Popover: {
      baseStyle: {
        content: {
          bg: 'var(--color-bg-surface)',
          borderColor: 'var(--color-border)',
          color: 'var(--color-text-primary)',
          borderRadius: 'var(--radius-md)',
          boxShadow: 'var(--shadow-md)',
        },
      },
    },
    Tooltip: {
      baseStyle: {
        bg: 'var(--color-bg-surface)',
        color: 'var(--color-text-primary)',
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-sm)',
        boxShadow: 'var(--shadow-md)',
        fontWeight: 500,
        fontSize: 'xs',
      },
    },
    Badge: {
      baseStyle: {
        borderRadius: 'var(--radius-xs)',
        fontWeight: 600,
      },
    },
    Table: {
      baseStyle: {
        th: {
          color: 'var(--color-text-muted)',
          borderColor: 'var(--color-border-subtle)',
        },
        td: {
          borderColor: 'var(--color-border-subtle)',
        },
      },
    },
  };
}
