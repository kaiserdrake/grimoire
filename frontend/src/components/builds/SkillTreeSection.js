'use client';

// A skill tree: nodes with ranks, joined by arrows (a prerequisite) or plain
// lines, drawn as cards or as spheres. A node is a fixed skill, defined here or by
// the build data note, or a slot. A selected slot has the rank buttons and nothing
// else: "+" on an empty one opens the note's skills, and "−" down to none empties
// it again. Over the point cap or a missing prerequisite only warns.
// The tree is shown through a window that is never scrolled: its canvas is moved
// by dragging (on touch, sideways swipes; every way after "Move"), so that
// vertical swipes scroll the page. A node dragged towards an edge takes the view
// along, and past the left or top edge the canvas grows that way (placeNode).
// Links are selected on their line, by pointer or keyboard.
//   canPlay    ranks and slot picks can be changed and nodes dragged (on touch, after "Move")
//   canDefine  nodes and links can be added, changed and removed

import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import dynamic from 'next/dynamic';
import {
  AlertDialog, AlertDialogBody, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogOverlay,
  Button, HStack, IconButton, Select, Tooltip,
} from '@chakra-ui/react';
import {
  FiAlertTriangle, FiCheck, FiCircle, FiCrosshair, FiEdit2, FiExternalLink, FiLink, FiMinus, FiMove, FiPlus,
  FiPlusCircle, FiPlusSquare, FiRepeat, FiSquare, FiX, FiZoomIn, FiZoomOut,
} from 'react-icons/fi';
import HoldToDelete from '@/components/HoldToDelete';
import BuildField from '@/components/builds/BuildField';
import { useCreateBuildNote } from '@/components/builds/BuildNoteBar';
import FillPicker, { fillName, fillStyle } from '@/components/builds/FillPicker';
import LinkEditor from '@/components/builds/LinkEditor';
import ModList from '@/components/builds/ModList';
import NotePicker from '@/components/builds/NotePicker';
import SlotPicker from '@/components/builds/SlotPicker';
import { problemText } from '@/components/builds/problemText';
import { useMediaQuery } from '@/components/builds/useBuild';
import {
  LIMITS, MISSING, NODE_SIZE, NO_FILL, ORB, addLink, addNoteSkills, addRank, addSkillSlot, dragSpot, linkEnds, linkKindOf,
  nameKey, nodeFill, noteListsAs, orbEnds, parseValue, placeNode, removeLink, removeNode, renameNode, resolveNode, saveNode,
  sectionsOfType, setNodeFill, setSlot, setSlotSkill, skillChoices, skillLine, skillName, spentPoints, unmetRequirements, updateSection,
} from '@/utils/buildCalc.mjs';
import { chipStats, recentKey } from '@/utils/catalogSearch.mjs';

const NodeModal = dynamic(() => import('@/components/builds/NodeModal'), { ssr: false });
const NoteFormatModal = dynamic(() => import('@/components/builds/NoteFormatModal'), { ssr: false });

const ZOOMS = [0.35, 0.5, 0.65, 0.8, 1];
const DEFAULT_ZOOM = 0.8;
const PAD = 16; // above and left of the tree, for the rings and halos of nodes at 0
const FOOT = 40 - PAD; // below it: a sphere's label can be taller than its node
const HEAD = 56; // above a tree of spheres that can be linked, for the connector
const KEEP = 48; // how much of the tree a drag always leaves in the window
const EDGE = 24; // from the window's edge, where a dragged node takes the view along
const PAN = 7; // by at most this many px a frame
// `grow` is what moving nodes added to the window's height, in px.
const HOME = { zoom: DEFAULT_ZOOM, x: 0, y: 0, grow: 0 };
const ARROWS = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] };
const parseCap = (text) => {
  const n = String(text).trim() === '' ? 0 : parseValue(text);
  return Number.isInteger(n) && n >= 0 && n <= LIMITS.pointCap ? n : null;
};

// How much the page shrinks the element (an embed is drawn small with CSS zoom).
// Pointer positions and getBoundingClientRect are in screen pixels; the view, and
// sizes read from the element, are in its own.
const scaleOf = (el) => (el?.offsetWidth ? Math.round((el.getBoundingClientRect().width / el.offsetWidth) * 100) / 100 : 1);

// The window's frame, and what of the page can be seen around it.
function inView(frame) {
  let scroller = frame.parentElement;
  while (scroller && !(scroller.scrollHeight > scroller.clientHeight && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) {
    scroller = scroller.parentElement;
  }
  const box = scroller?.getBoundingClientRect();
  return {
    scroller: scroller ?? document.scrollingElement,
    box: frame.getBoundingClientRect(),
    ceiling: Math.max(box?.top ?? 0, 0),
    floor: Math.min(box?.bottom ?? window.innerHeight, window.innerHeight),
  };
}

// A slot reads from the data note only, so a definition made on the build goes.
function ConfirmSlot({ node, listed, onConfirm, onCancel }) {
  const cancelRef = useRef(null);
  return (
    <AlertDialog isOpen onClose={onCancel} leastDestructiveRef={cancelRef} isCentered>
      <AlertDialogOverlay />
      <AlertDialogContent mx={3}>
        <AlertDialogHeader fontSize="sm">Make {node.name} a skill slot?</AlertDialogHeader>
        <AlertDialogBody fontSize="sm">
          <p>
            Slots take their skill from the data note only, so the definition of {node.name} on this build is removed
            {listed ? ' and the note’s version is used. Its ranks stay.' : ' and the slot starts empty, without ranks.'}
          </p>
          <p>To keep this definition, {listed ? 'change its line' : 'add this line'} under “# Skills” in the data note:</p>
          <code className="build-slot-line">{skillLine(node)}</code>
        </AlertDialogBody>
        <AlertDialogFooter gap={2}>
          <Button size="sm" variant="ghost" ref={cancelRef} onClick={onCancel}>Cancel</Button>
          <Button size="sm" variant="danger" onClick={onConfirm}>Make slot</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default function SkillTreeSection({
  gameId, ptId, section, data, note, totals, saves = 0, canPlay, canDefine, onChange, notesApi, openLibrary,
}) {
  const [selectedId, setSelectedId] = useState(null);
  const [linkId, setLinkId] = useState(null); // the selected link
  const [chain, setChain] = useState(null); // connecting: { from: the node the next one is linked to }
  const [view, setView] = useState(HOME); // zoom, and how far the tree has been moved
  const { zoom } = view;
  const [picking, setPicking] = useState(null); // the slot whose dropdown is open
  const [confirming, setConfirming] = useState(null); // the node about to become a slot
  const [help, setHelp] = useState(false); // the data note's format
  const openerRef = useRef(null); // the "+" that opened the dropdown
  const [editing, setEditing] = useState(null); // { node, parentId }
  const [moveOn, setMoveOn] = useState(false); // touch: drags move, instead of scrolling the page
  const connecting = canDefine && chain !== null;
  const [dragged, setDragged] = useState(null); // { id, x, y } while dragging a node
  const [draft, setDraft] = useState(null); // { from, x, y } while dragging a new link
  const touch = useMediaQuery('(pointer: coarse)');
  const moving = touch && moveOn;
  const frameRef = useRef(null);
  const canvasRef = useRef(null);
  const dragging = useRef(false); // a drag ends in a click that must not select
  const onWheel = useRef(null);
  const panelRef = useRef(null);
  const linkPanelRef = useRef(null);
  // Section ids repeat between builds, and one note can embed several.
  const arrowId = `arrow-${useId().replace(/:/g, '')}`;
  const stop = useRef(null);
  useEffect(() => () => stop.current?.(), []);
  // The tree re-centers when it first has a width and after each save, never
  // while a pointer holds it. `fitDue` is one still to be done.
  const fitDue = useRef(false);
  const fitSaves = useRef(null); // the `saves` last seen
  const pointerDown = useRef(false);
  const [, setRefit] = useState(0); // renders again for a due one
  // Nothing half done survives a lock.
  useEffect(() => {
    if (!canPlay || !canDefine) {
      stop.current?.();
      setDragged(null);
      setDraft(null);
    }
    if (!canPlay) { setPicking(null); setHelp(false); }
    if (!canDefine) {
      setEditing(null);
      setConfirming(null);
      setChain(null);
      setLinkId(null);
    }
  }, [canPlay, canDefine]);
  // Move the tree until the element is inside the window. With `grow`, what that
  // pushes down stays in the window too.
  const reveal = (el, grow = false) => {
    const frame = frameRef.current;
    if (!frame || !el) return;
    const f = frame.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const shift = (start, end, min, max) => (start < min ? min - start : end > max ? Math.max(max - end, min - start) : 0);
    const s = scaleOf(frame);
    const dx = shift(r.left, r.right, f.left + 8, f.right - 8) / s;
    const dy = shift(r.top, r.bottom, f.top + 8, f.bottom - 8) / s;
    if (dx || dy) setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy, grow: grow && dy > 0 ? v.grow + dy : v.grow }));
  };
  // Bring the selected skill into the window, and scroll the page towards its
  // panel below the tree, as far as the skill stays on screen.
  useEffect(() => {
    const node = selectedId && canvasRef.current?.querySelector(`[data-node="${selectedId}"]`);
    if (!node) return undefined;
    reveal(node);
    const next = requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      let scroller = panel.parentElement;
      while (scroller && !(scroller.scrollHeight > scroller.clientHeight && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) {
        scroller = scroller.parentElement;
      }
      if (!scroller) return;
      const box = scroller.getBoundingClientRect();
      const by = Math.min(panel.getBoundingClientRect().top + 96 - Math.min(box.bottom, window.innerHeight),
        node.getBoundingClientRect().top - Math.max(box.top, 0) - 8);
      if (by > 0) scroller.scrollTop += by;
    });
    return () => cancelAnimationFrame(next);
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps
  // A new skill may be placed beyond the window's edge.
  const counted = useRef(section.nodes.length);
  useEffect(() => {
    const { length } = section.nodes;
    if (length > counted.current) reveal(canvasRef.current?.querySelector(`[data-node="${section.nodes[length - 1].id}"]`));
    counted.current = length;
  }, [section.nodes.length]); // eslint-disable-line react-hooks/exhaustive-deps
  // Sideways wheel and trackpad moves; the up and down wheel stays with the page.
  // A tree that was hidden is centered once it shows.
  const hasNodes = section.nodes.length > 0;
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return undefined;
    const wheel = (e) => onWheel.current(e);
    frame.addEventListener('wheel', wheel, { passive: false });
    const shown = new ResizeObserver(() => {
      if (fitDue.current && frame.clientWidth) setRefit((n) => n + 1);
    });
    shown.observe(frame);
    return () => { frame.removeEventListener('wheel', wheel); shown.disconnect(); };
  }, [hasNodes]);

  const { noteId } = data;
  const nodes = dragged ? section.nodes.map((n) => (n.id === dragged.id ? { ...n, ...dragged } : n)) : section.nodes;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const defs = new Map(nodes.map((n) => [n.id, resolveNode(noteId, n, note)]));
  const noteState = !noteId ? 'none' : note?.catalog ? 'ok'
    : note?.status === 'missing' || note?.status === 'error' ? note.status : 'loading';
  const maker = useCreateBuildNote({ gameId, ptId: ptId ?? notesApi?.ptId?.(), data, onChange, notesApi });
  const spheres = section.style === 'spheres';
  // Room for the connector bubble: over a sphere, over the right edge of a card.
  const padTop = canDefine && spheres ? HEAD : PAD;
  const padEnd = canDefine && !spheres ? 2 * PAD : PAD;
  const handles = canDefine && !connecting && (!touch || moving);
  // Its centre, from the node's corner.
  const handleAt = spheres ? { x: ORB.x, y: touch ? -28 : -20 } : { x: NODE_SIZE.w, y: touch ? 16 : 21 };
  const from = connecting ? byId.get(chain.from) : undefined;
  const selected = connecting ? undefined : byId.get(selectedId);
  const def = selected && defs.get(selected.id);
  const link = canDefine ? section.links.find((l) => l.id === linkId) : undefined;
  const spent = spentPoints(section);
  const over = section.pointCap > 0 && spent > section.pointCap;
  const width = nodes.reduce((max, n) => Math.max(max, n.x + NODE_SIZE.w), 0) + padEnd;
  const heightOf = (list) => Math.max(canDefine ? 240 - PAD : 0, list.reduce((max, n) => Math.max(max, n.y + NODE_SIZE.h), 0) + FOOT);
  const height = heightOf(nodes);
  // Where the canvas's corner sits in the window, and how tall the window is.
  const origin = { x: PAD * zoom + view.x, y: padTop * zoom + view.y };
  const content = (height + padTop) * zoom;
  const frameHeight = Math.max(Math.min(content, 120), content + view.grow);
  const zoomIn = ZOOMS.find((z) => z > zoom + 0.001);
  const zoomOut = [...ZOOMS].reverse().find((z) => z < zoom - 0.001);
  const zoomTo = (next) => setView((v) => ({
    zoom: next, x: (v.x * next) / v.zoom, y: (v.y * next) / v.zoom, grow: (v.grow * next) / v.zoom,
  }));
  // The box around every node, with its margins.
  const bounds = () => {
    const xs = nodes.map((n) => n.x);
    const ys = nodes.map((n) => n.y);
    return {
      x0: Math.min(...xs) - PAD, y0: Math.min(...ys) - padTop,
      x1: Math.max(...xs) + NODE_SIZE.w + padEnd, y1: Math.max(...ys) + NODE_SIZE.h + FOOT,
    };
  };
  // A move that keeps some of the tree in sight; where it started is always allowed.
  const limit = (x, y, z) => {
    const b = bounds();
    const within = (value, from, to, size, pad) => Math.min(
      Math.max(0, size - KEEP - (from + pad) * z), Math.max(Math.min(0, KEEP - (to + pad) * z), value));
    return {
      x: within(x, b.x0, b.x1, frameRef.current.clientWidth, PAD),
      y: within(y, b.y0, b.y1, (height + padTop) * z + view.grow, padTop),
    };
  };
  // The view of the whole tree, centred: zoomed out as far as that takes.
  const fitted = () => {
    const b = bounds();
    const w = b.x1 - b.x0;
    const h = b.y1 - b.y0;
    const frameWidth = frameRef.current.clientWidth;
    const next = Math.min(DEFAULT_ZOOM, frameWidth / w, Math.max(200, window.innerHeight * 0.7) / scaleOf(frameRef.current) / h);
    return {
      ...HOME,
      zoom: next,
      x: (frameWidth - w * next) / 2 - (b.x0 + PAD) * next,
      y: Math.max(0, ((height + padTop) - h) * next / 2) - (b.y0 + padTop) * next,
    };
  };
  const recenter = () => {
    setPicking(null);
    setView(fitted());
    requestAnimationFrame(() => frameRef.current?.scrollIntoView({ block: 'nearest' }));
  };
  // Unlike the button, this leaves the page, the focus and what is open alone.
  useLayoutEffect(() => {
    if (fitSaves.current !== saves) {
      fitSaves.current = saves;
      fitDue.current = true;
    }
    if (!fitDue.current || pointerDown.current || !frameRef.current?.clientWidth) return;
    fitDue.current = false;
    setView(fitted());
  });
  onWheel.current = (e) => {
    const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
    if (!dx || (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(dx))) return;
    const { x } = limit(view.x - dx / scaleOf(frameRef.current), view.y, zoom);
    if (x === view.x) return;
    e.preventDefault();
    setPicking(null);
    setView((v) => ({ ...v, x }));
  };
  const rank = (node, delta) => onChange((d) => addRank(d, section.id, node.id, delta, defs.get(node.id).max));
  const top = (node) => Math.min(defs.get(node.id).max ?? node.rank, LIMITS.maxRank);

  // What a slot holds for now doesn't stop the skill being added as a fixed one.
  const inBuild = new Set(sectionsOfType(data, 'skills').flatMap((s) => s.nodes)
    .filter((n) => !n.slot).map((n) => nameKey(n.name)));
  const spare = [...note?.catalog?.skills.values() ?? []].map((s) => s.name).filter((name) => !inBuild.has(nameKey(name)));

  // The skills the build has, in any tree.
  const inUse = () => new Set(sectionsOfType(data, 'skills').flatMap((s) => s.nodes)
    .filter((n) => n.name).map((n) => nameKey(n.name)));

  // While connecting, each tap links to the one before; tapping it again ends the chain.
  const select = (node) => {
    setLinkId(null);
    if (!connecting) {
      setSelectedId(node.id);
      setPicking(null);
    } else if (from?.id === node.id) setChain({ from: null });
    else {
      if (from) onChange((d) => addLink(d, section.id, from.id, node.id));
      setChain({ from: node.id });
    }
  };

  // The dropdown of an empty slot, from its "+" on the tree or in the panel.
  const openPicker = (node, button) => {
    openerRef.current = button;
    setLinkId(null);
    setSelectedId(node.id);
    setPicking((id) => (id === node.id ? null : node.id));
  };

  // The first button still working, for when the one with the focus turns off.
  const refocus = (button, root) => requestAnimationFrame(() => {
    const next = button?.isConnected && !button.disabled ? button : root?.querySelector('[data-step]:not(:disabled)');
    next?.focus({ preventScroll: true });
  });

  const closePicker = (focus) => {
    if (focus) refocus(openerRef.current, openerRef.current?.closest('[data-node], .build-node-panel'));
    setPicking(null);
  };

  const toggleSlot = (node) => {
    // A definition the note doesn't have in the same words would be lost.
    if (!node.slot && node.max !== null && !noteListsAs(note?.catalog, node)) setConfirming(node);
    else onChange((d) => setSlot(d, section.id, node.id, !node.slot, note?.catalog));
  };

  const toggleConnect = () => {
    setChain(connecting ? null : { from: selectedId });
    setSelectedId(null);
    setPicking(null);
    setLinkId(null);
  };

  // Follow one pointer until it lifts. onEnd gets the release after a real
  // drag, else null. `done` runs however it ends.
  const track = (e, onMove, onEnd, done) => {
    stop.current?.();
    const { pointerId, clientX, clientY } = e;
    let moved = false;
    const move = (ev) => {
      if (ev.pointerId !== pointerId) return;
      if (!ev.buttons) { end(ev); return; } // the release was missed
      const dx = ev.clientX - clientX;
      const dy = ev.clientY - clientY;
      // A finger wobbles more than a mouse does.
      if (!moved && Math.hypot(dx, dy) < (ev.pointerType === 'touch' ? 10 : 5)) return;
      moved = true;
      dragging.current = true;
      onMove(ev, dx, dy);
    };
    const end = (ev) => {
      if (ev.pointerId !== pointerId) return;
      stop.current?.();
      onEnd(moved && ev.type === 'pointerup' ? ev : null);
    };
    const escape = (ev) => {
      if (ev.key !== 'Escape' || !moved) return;
      ev.preventDefault();
      ev.stopPropagation(); // not also the modal around it
      stop.current?.();
      onEnd(null);
    };
    pointerDown.current = true;
    stop.current = () => {
      pointerDown.current = false;
      if (fitDue.current) setRefit((n) => n + 1);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('keydown', escape, true);
      done?.();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keydown', escape, true);
  };

  const draggable = (e) => canPlay && !connecting && (e.pointerType === 'mouse' || moving);

  // The view after the nodes shifted by `shift` to make room: everything stays
  // where it is on screen, and the window keeps its height (`tall`).
  const held = (v, tall, moved, shift) => ({
    ...v,
    x: v.x - shift.x * v.zoom,
    y: v.y - shift.y * v.zoom,
    grow: tall - (heightOf(moved.sections.find((s) => s.id === section.id).nodes) + padTop) * v.zoom,
  });

  const startDrag = (node) => (e) => {
    // A second finger is not a second drag.
    if (!draggable(e) || !e.isPrimary || e.button > 0 || e.target.closest('.build-node-step')) return;
    const frame = frameRef.current;
    const before = view; // put back if the drag is cancelled
    const v = { ...view };
    const start = { x: e.clientX, y: e.clientY };
    const low = dragSpot(section.nodes, node.id, -Infinity, -Infinity);
    // A point of the window, on the canvas.
    const scale = scaleOf(frame);
    const onCanvas = (p) => {
      const box = frame.getBoundingClientRect();
      return { x: ((p.x - box.left) / scale - v.x) / zoom - PAD, y: ((p.y - box.top) / scale - v.y) / zoom - padTop };
    };
    const grabbed = onCanvas(start);
    const grab = { x: grabbed.x - node.x, y: grabbed.y - node.y };
    let point = start;
    let last;
    let timer = 0;
    const wanted = () => {
      const at = onCanvas(point);
      return { x: at.x - grab.x, y: at.y - grab.y };
    };
    const place = () => {
      const at = wanted();
      last = {
        id: node.id,
        x: Math.min(LIMITS.position, Math.max(low.x, at.x)),
        y: Math.min(LIMITS.position, Math.max(low.y, at.y)),
      };
      setDragged(last);
    };
    // Near an edge the view goes along, towards where the drag is heading, for as
    // long as the node can still go that way.
    const autoPan = () => {
      const { scroller, box, ceiling, floor } = inView(frame);
      const at = wanted();
      const dx = point.x - start.x;
      const dy = point.y - start.y;
      const near = (depth) => Math.ceil(PAN * Math.min(1, Math.max(0, depth / EDGE)));
      const left = dx < -4 && at.x > low.x ? near(Math.max(box.left, 0) + EDGE - point.x) : 0;
      const right = dx > 4 && at.x < LIMITS.position ? near(point.x - Math.min(box.right, window.innerWidth) + EDGE) : 0;
      const up = dy < -4 && at.y > low.y ? near(Math.max(box.top, ceiling) + EDGE - point.y) : 0;
      // Downwards the window grows with the tree, so only the page has to follow.
      const down = dy > 4 && at.y < LIMITS.position && box.bottom > floor - EDGE ? near(point.y - floor + EDGE) : 0;
      if (!(left || right || up || down)) return;
      v.x += left - right;
      if (down) scroller.scrollTop += down;
      if (up) {
        // The page first while the window's top is above it; then the tree comes
        // down, and the window grows by as much.
        if (box.top < ceiling - 1) scroller.scrollTop -= up;
        else {
          v.y += up;
          v.grow += up;
        }
      }
      setView({ ...v });
      place();
    };
    const loop = () => {
      timer = requestAnimationFrame(loop);
      autoPan();
    };
    track(e, (ev) => {
      point = { x: ev.clientX, y: ev.clientY };
      setPicking(null);
      place();
      if (!timer) timer = requestAnimationFrame(loop);
    }, (ev) => {
      if (!ev) {
        setDragged(null);
        setView(before);
        return;
      }
      const { data: moved, shift } = placeNode(data, section.id, node.id, last.x, last.y);
      const tall = (heightOf(section.nodes.map((n) => (n.id === node.id ? { ...n, ...last } : n))) + padTop) * zoom + v.grow;
      // In one render, or the shifted tree would be seen for a moment unmoved.
      flushSync(() => {
        setDragged(null);
        setView(held(v, tall, moved, shift));
        onChange((d) => placeNode(d, section.id, node.id, last.x, last.y).data);
      });
    }, () => cancelAnimationFrame(timer));
  };

  const startLink = (node) => (e) => {
    if (!canDefine || !e.isPrimary || e.button > 0) return;
    e.preventDefault();
    const shown = zoom * scaleOf(frameRef.current);
    const point = (ev) => {
      const box = canvasRef.current.getBoundingClientRect();
      return { x: (ev.clientX - box.left) / shown, y: (ev.clientY - box.top) / shown };
    };
    track(e, (ev) => setDraft({ from: node.id, ...point(ev) }), (ev) => {
      setDraft(null);
      const target = ev && document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-node]');
      if (target && canvasRef.current?.contains(target)) {
        onChange((d) => addLink(d, section.id, node.id, target.dataset.node));
      }
    });
  };

  // Drag the tree itself. A finger that hasn't turned "Move" on only moves it
  // sideways: up and down swipes are the page's (touch-action: pan-y).
  const startPan = (e) => {
    if (!e.isPrimary || e.button > 0 || e.target.closest('.build-handle, .build-node-step')) return;
    if (e.target.closest('[data-node]') && draggable(e)) return; // that drags the node
    const mouse = e.pointerType === 'mouse';
    if (mouse && !e.target.closest('[data-node], .build-link-hit')) e.preventDefault(); // no text selection
    const sideways = !mouse && !moving;
    const { x, y } = view;
    const scale = scaleOf(frameRef.current);
    track(e, (ev, dx, dy) => {
      setPicking(null);
      const next = limit(x + dx / scale, sideways ? y : y + dy / scale, zoom);
      setView((v) => ({ ...v, ...next }));
    }, () => {});
  };

  const nudge = (node) => (e) => {
    const step = ARROWS[e.key];
    if (!step || !canPlay) return;
    e.preventDefault();
    const x = node.x + step[0];
    const y = node.y + step[1];
    const { data: moved, shift } = placeNode(data, section.id, node.id, x, y);
    if (moved === data) return;
    const el = e.currentTarget.closest('[data-node]');
    flushSync(() => {
      if (shift.x || shift.y) setView((v) => held(v, frameHeight, moved, shift));
      onChange((d) => placeNode(d, section.id, node.id, x, y).data);
    });
    reveal(el, true);
    requestAnimationFrame(() => el.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  };

  // A link line by keyboard: Enter or Space opens it below, Delete removes it.
  const linkKeys = (l) => (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      flushSync(() => { setLinkId(l.id); setSelectedId(null); });
      linkPanelRef.current?.querySelector('select')?.focus();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      const at = section.links.indexOf(l);
      flushSync(() => onChange((d) => removeLink(d, section.id, l.id)));
      const lines = canvasRef.current?.querySelectorAll('[data-link]');
      (lines?.[Math.min(at, lines.length - 1)] ?? canvasRef.current?.querySelector('[data-node] button'))?.focus();
    }
  };
  const closeLink = () => {
    const line = canvasRef.current?.querySelector(`[data-link="${linkId}"]`);
    flushSync(() => setLinkId(null));
    line?.focus();
  };

  const problemOf = (node) => (MISSING.includes(defs.get(node.id).status) ? 'Missing from the data note'
    : node.rank > 0 && unmetRequirements(section, node).length > 0 ? 'Missing prerequisite' : null);
  const marked = connecting ? from?.id : selectedId;

  const fillOf = (node) => nodeFill(node, defs.get(node.id));
  const titleOf = (node) => (fillOf(node) ? `${skillName(node)} (${fillName(fillOf(node))})` : skillName(node));
  const emptySlot = (node) => node.slot && !node.name;
  const slotClass = (node) => (emptySlot(node) ? ' empty-slot' : '');
  const rankText = (node) => `${node.rank}/${defs.get(node.id).max ?? (emptySlot(node) ? '–' : '?')}`;
  // What "−" and "+" do. On a slot, "+" first picks a skill and "−" last removes it.
  const less = (node) => {
    const clears = node.slot && node.name && node.rank <= 1;
    const label = clears ? `Clear ${node.name}` : `Remove a rank from ${skillName(node)}`;
    return { 'data-step': 'less', 'aria-label': label, title: label, off: emptySlot(node) || (!clears && node.rank <= 0) };
  };
  const more = (node) => {
    if (emptySlot(node)) {
      const label = 'Choose a skill for this slot';
      return { 'data-step': 'more', 'aria-label': label, title: label, 'aria-haspopup': 'menu', 'aria-expanded': picking === node.id, off: false };
    }
    const label = `Add a rank to ${skillName(node)}`;
    return { 'data-step': 'more', 'aria-label': label, title: label, off: node.rank >= top(node) };
  };
  const step = (node, delta, button) => {
    if (delta > 0 && emptySlot(node)) { openPicker(node, button); return; }
    const root = button.closest('[data-node], .build-node-panel');
    rank(node, delta);
    refocus(button, root);
  };
  const stepButton = (node, delta, className, size) => {
    const { off, ...props } = delta < 0 ? less(node) : more(node);
    const Icon = delta < 0 ? FiMinus : FiPlus;
    return (
      <button type="button" className={className} {...props} disabled={off}
        onClick={(e) => step(node, delta, e.currentTarget)}><Icon size={size} aria-hidden="true" /></button>
    );
  };

  const card = (node) => {
    const problem = problemOf(node);
    // A slot keeps its buttons until it is selected.
    const steps = canPlay && (!node.slot || (!connecting && node.id === selectedId));
    const fill = fillOf(node);
    return (
      <div key={node.id} data-node={node.id}
        style={{ left: node.x, top: node.y, width: NODE_SIZE.w, height: NODE_SIZE.h, ...fillStyle(fill) }}
        className={`build-node${node.rank > 0 ? ' on' : ''}${fill ? ' filled' : ''}${node.id === marked ? ' selected' : ''}${problem ? ' unmet' : ''}${moving && canPlay ? ' arranging' : ''}${slotClass(node)}${handles ? ' linkable' : ''}`}
        onPointerDown={startDrag(node)}>
        <button type="button" className="build-node-name" aria-pressed={node.id === marked}
          title={titleOf(node)} onClick={() => select(node)} onKeyDown={nudge(node)}>
          {problem && <FiAlertTriangle size={12} aria-label={problem} />}
          <span>{skillName(node)}</span>
        </button>
        <div className="build-node-rank">
          {steps && stepButton(node, -1, 'build-node-step', 14)}
          <span className="tabular-nums" onClick={node.slot ? () => select(node) : undefined}>{rankText(node)}</span>
          {steps && stepButton(node, 1, 'build-node-step', 14)}
        </div>
      </div>
    );
  };

  // The selected sphere has rank buttons beside it; the panel below has them too.
  const orb = (node) => {
    const { max } = defs.get(node.id);
    const problem = problemOf(node);
    const fill = fillOf(node);
    return (
      <div key={node.id} data-node={node.id}
        style={{ left: node.x, top: node.y, width: NODE_SIZE.w, height: NODE_SIZE.h, ...fillStyle(fill) }}
        className={`build-orb-node${node.rank > 0 ? ' on' : ''}${node.id === marked ? ' selected' : ''}${problem ? ' unmet' : ''}${moving && canPlay ? ' arranging' : ''}${slotClass(node)}`}
        onPointerDown={startDrag(node)}>
        <button type="button" className={`build-orb${fill ? ' filled' : ''}`} aria-pressed={node.id === marked}
          aria-label={`${node.slot && node.name ? 'Skill slot: ' : ''}${titleOf(node)}, rank ${node.rank} of ${max ?? '?'}${problem ? `, ${problem}` : ''}`}
          title={titleOf(node)} onClick={() => select(node)} onKeyDown={nudge(node)}>
          {problem && <span className="build-orb-flag"><FiAlertTriangle size={12} aria-hidden="true" /></span>}
        </button>
        {canPlay && !connecting && node.id === selectedId && (
          <>
            {stepButton(node, -1, 'build-node-step build-orb-step less', 16)}
            {stepButton(node, 1, 'build-node-step build-orb-step more', 16)}
          </>
        )}
        <span className="build-orb-label" aria-hidden="true" onClick={() => select(node)}>
          <span className="build-orb-name">{skillName(node)}</span>
          <span className="build-orb-rank tabular-nums">{rankText(node)}</span>
        </span>
      </div>
    );
  };

  const warnings = nodes.flatMap((n) => {
    const { status, max } = defs.get(n.id);
    const name = skillName(n);
    const unmet = n.rank > 0 ? unmetRequirements(section, n) : [];
    return [
      MISSING.includes(status) && (n.slot && status === 'entry-missing'
        ? `“${name}” is not a skill in the data note, so it isn’t counted.`
        : problemText(status, name, '“# Skills”')),
      unmet.length > 0 && `${name} needs ${unmet.map(skillName).join(', ')}.`,
      max !== null && n.rank > max && `${name} has ${n.rank} ranks; its maximum is ${n.slot ? `${max}, so only ${max} count` : `now ${max}`}.`,
    ].filter(Boolean).map((text, i) => ({ key: `${n.id}-${i}`, text }));
  });

  return (
    <div className="build-pane"
      onKeyDown={(e) => { if (connecting && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setChain(null); } }}>
      <div className="build-row build-wrap">
        <span className={`build-points tabular-nums${over ? ' over' : ''}`}>
          Points {spent}{section.pointCap > 0 ? ` / ${section.pointCap}` : ''}
        </span>
        {canDefine && (
          <label className="build-cap">
            <span className="build-muted">Cap</span>
            <BuildField label="Point cap (0 for none)" value={section.pointCap} parse={parseCap} inputMode="numeric"
              onCommit={(pointCap) => onChange((d) => updateSection(d, section.id, { pointCap }))} />
          </label>
        )}
        <span className="build-push build-row">
          {touch && nodes.length > 0 && (
            <Tooltip label={canPlay ? 'Move tree and skills' : 'Move tree'} hasArrow placement="top" openDelay={300}>
              <IconButton size="xs" variant={moving ? 'primary' : 'secondary'} aria-pressed={moving}
                icon={<FiMove size={12} />} aria-label={canPlay ? 'Move tree and skills' : 'Move tree'}
                title={canPlay ? 'Move tree and skills' : 'Move tree'}
                onClick={() => setMoveOn((v) => !v)} />
            </Tooltip>
          )}
          {nodes.length > 0 && (
            <div className="map-zoom-controls">
              <Tooltip label="Zoom out" hasArrow placement="top" openDelay={300}>
                <button type="button" className="map-zoom-btn" aria-label="Zoom out" title="Zoom out"
                  disabled={!zoomOut} onClick={() => zoomTo(zoomOut)}>
                  <FiZoomOut size={13} />
                </button>
              </Tooltip>
              <span className="map-zoom-level tabular-nums">{Math.round(zoom * 100)}%</span>
              <Tooltip label="Zoom in" hasArrow placement="top" openDelay={300}>
                <button type="button" className="map-zoom-btn" aria-label="Zoom in" title="Zoom in"
                  disabled={!zoomIn} onClick={() => zoomTo(zoomIn)}>
                  <FiZoomIn size={13} />
                </button>
              </Tooltip>
            </div>
          )}
          {nodes.length > 0 && (
            <Tooltip label="Re-center" hasArrow placement="top" openDelay={300}>
              <IconButton size="xs" variant="secondary" icon={<FiCrosshair size={13} />}
                aria-label="Re-center" title="Re-center" onClick={recenter} />
            </Tooltip>
          )}
          {canDefine && (
            <Tooltip label="Add skill" hasArrow placement="top" openDelay={300}>
              <IconButton size="xs" variant="secondary" icon={<FiPlus size={13} />}
                aria-label="Add skill" title="Add skill"
                isDisabled={nodes.length >= LIMITS.nodes}
                onClick={() => setEditing({ node: { name: '', max: 1, mods: [] } })} />
            </Tooltip>
          )}
          {canDefine && (
            <Tooltip label="Add skill slot" hasArrow placement="top" openDelay={300}>
              <IconButton size="xs" variant="secondary" icon={<FiPlusSquare size={13} />}
                aria-label="Add skill slot" title="Add skill slot"
                isDisabled={nodes.length >= LIMITS.nodes}
                onClick={() => onChange((d) => addSkillSlot(d, section.id))} />
            </Tooltip>
          )}
        </span>
      </div>
      {canDefine && (
        <div className="build-row build-wrap">
          <HStack spacing={0} className="notes-mode-switch" role="group" aria-label="Tree style"
            style={{ border: '1px solid var(--color-border)' }}>
            <Tooltip label="Cards style" hasArrow placement="top" openDelay={300}>
              <IconButton size="xs" icon={<FiSquare size={12} />}
                aria-label="Cards style" title="Cards style" aria-pressed={!spheres}
                className={!spheres ? 'active' : undefined}
                onClick={() => onChange((d) => updateSection(d, section.id, { style: undefined }))} />
            </Tooltip>
            <Tooltip label="Spheres style" hasArrow placement="top" openDelay={300}>
              <IconButton size="xs" icon={<FiCircle size={12} />}
                aria-label="Spheres style" title="Spheres style" aria-pressed={spheres}
                className={spheres ? 'active' : undefined}
                onClick={() => onChange((d) => updateSection(d, section.id, { style: 'spheres' }))} />
            </Tooltip>
          </HStack>
          <label className="build-cap">
            <span className="build-muted">Links</span>
            <Select size="xs" w="auto" className="build-field build-picker" value={linkKindOf(section)}
              onChange={(e) => onChange((d) => updateSection(d, section.id, { linkKind: e.target.value }))}>
              <option value="line">Line</option>
              <option value="arrow">Arrow</option>
            </Select>
          </label>
          <Tooltip label={connecting ? 'Done connecting' : 'Connect skills'} hasArrow placement="top" openDelay={300}>
            <IconButton size="xs" variant={connecting ? 'primary' : 'secondary'} aria-pressed={connecting}
              icon={<FiLink size={12} />} aria-label={connecting ? 'Done connecting' : 'Connect skills'}
              title={connecting ? 'Done connecting' : 'Connect skills'}
              isDisabled={nodes.length < 2} onClick={toggleConnect} />
          </Tooltip>
        </div>
      )}
      {canDefine && (
        <NotePicker what="Skills" names={spare}
          onAdd={(names) => onChange((d) => addNoteSkills(d, section.id, names))} />
      )}
      {connecting && (
        <div className="build-row build-hint" role="status">
          <span>
            {from ? `Tap the skill to link after “${skillName(from)}”. Tap “${skillName(from)}” again to start a new chain.`
              : 'Tap the first skill to connect.'}
          </span>
          <Tooltip label="Done connecting" hasArrow placement="top" openDelay={300}>
            <IconButton size="xs" variant="ghost" icon={<FiCheck size={13} />}
              aria-label="Done connecting" title="Done connecting" onClick={() => setChain(null)} />
          </Tooltip>
        </div>
      )}

      {nodes.length === 0 ? <div className="build-empty">No skills yet.</div> : (
        <div ref={frameRef} className={`build-tree${moving ? ' moving' : ''}`}
          style={{ height: frameHeight, backgroundPosition: `${origin.x}px ${origin.y}px`, backgroundSize: `${20 * zoom}px ${20 * zoom}px` }}
          onPointerDownCapture={() => { dragging.current = false; }}
          onPointerDown={startPan}
          onClickCapture={(e) => {
            // e.detail is 0 for a click from the keyboard.
            if (dragging.current && e.detail) { e.preventDefault(); e.stopPropagation(); }
            dragging.current = false;
          }}
          onFocus={(e) => {
            if (e.target.matches(':focus-visible')) reveal(e.target.closest('[data-node], [data-link]'));
          }}
          // Where "overflow: clip" is unknown, focus could still scroll it.
          onScroll={(e) => { e.currentTarget.scrollLeft = 0; e.currentTarget.scrollTop = 0; }}>
            <div ref={canvasRef} className="build-tree-canvas"
              style={{ width, height, transform: `translate(${origin.x}px, ${origin.y}px) scale(${zoom})` }}>
              <svg width={width} height={height} aria-hidden={canDefine && !connecting ? undefined : true}>
                <defs>
                  <marker id={arrowId} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9"
                    markerHeight="9" markerUnits="userSpaceOnUse" orient="auto">
                    <path d="M0 0L10 5L0 10z" className="build-arrow" />
                  </marker>
                </defs>
                {section.links.map((l) => {
                  const a = byId.get(l.from);
                  const b = byId.get(l.to);
                  const ends = spheres ? orbEnds(a, b, l.kind === 'arrow') : linkEnds(a, b);
                  const on = a.rank > 0 && (l.kind === 'arrow' || b.rank > 0);
                  return (
                    <g key={l.id}>
                      <line {...ends} className={`build-link${on ? ' on' : ''}${l.id === link?.id ? ' selected' : ''}`}
                        markerEnd={l.kind === 'arrow' ? `url(#${arrowId})` : undefined} />
                      {canDefine && !connecting && (
                        <line {...ends} className="build-link-hit" data-link={l.id} tabIndex={0} role="button"
                          aria-label={`Link between ${skillName(a)} and ${skillName(b)}`} aria-pressed={l.id === link?.id}
                          onClick={() => { setLinkId(l.id); setSelectedId(null); }} onKeyDown={linkKeys(l)} />
                      )}
                    </g>
                  );
                })}
                {draft && byId.has(draft.from) && (
                  <line className="build-link draft" x2={draft.x} y2={draft.y}
                    x1={byId.get(draft.from).x + handleAt.x}
                    y1={byId.get(draft.from).y + (spheres ? ORB.y : handleAt.y)} />
                )}
              </svg>
              {nodes.map(spheres ? orb : card)}
              {handles
                // Spheres show the handle of the selected one only, to stay uncluttered.
                && nodes.filter((n) => !spheres || n.id === selectedId).map((node) => (
                  // For the pointer only: "Connect" does the same job.
                  <span key={node.id} className="build-handle" data-handle={node.id} aria-hidden="true"
                    title="Drag onto another skill to link them" onPointerDown={startLink(node)}
                    style={{ left: node.x + handleAt.x, top: node.y + handleAt.y }}>
                    <FiLink size={16} />
                  </span>
                ))}
            </div>
        </div>
      )}
      {picking && canPlay && !connecting && byId.has(picking) && emptySlot(byId.get(picking)) && (
        <SlotPicker key={picking} choices={skillChoices(note)} stats={totals.stats}
          groups={[...note?.catalog?.groups.values() ?? []]} filterStats={chipStats(totals.stats, note?.catalog?.attributes)}
          used={inUse()} recent={noteId ? recentKey(gameId, noteId, 'skills') : null}
          noteState={noteState} noteTitle={note?.title}
          anchor={() => canvasRef.current?.querySelector(`[data-node="${picking}"]`)}
          opener={() => openerRef.current}
          onCreateNote={maker.create} creating={maker.busy}
          onEditSkills={() => { setPicking(null); openLibrary({ kind: 'skills' }, openerRef.current); }}
          onCreateSkill={(name, group) => { setPicking(null); openLibrary({ kind: 'skills', name, group }, openerRef.current); }}
          onHelp={() => { setPicking(null); setHelp(true); }}
          onOpenNote={notesApi && noteState === 'ok'
            ? () => { setPicking(null); notesApi.open(noteId, note.ptId); } : undefined}
          onPick={(name) => {
            onChange((d) => setSlotSkill(d, section.id, picking, name));
            closePicker(true);
          }}
          onClose={closePicker} />
      )}
      {help && canPlay && <NoteFormatModal finalFocusRef={openerRef} onClose={() => setHelp(false)} />}

      {over && (
        <div className="build-warning">
          <FiAlertTriangle size={12} aria-hidden="true" />{spent - section.pointCap} over the point cap.
        </div>
      )}
      {warnings.map((w) => (
        <div key={w.key} className="build-warning"><FiAlertTriangle size={12} aria-hidden="true" />{w.text}</div>
      ))}

      {link && (
        <div ref={linkPanelRef} className="build-node-panel"
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeLink(); } }}>
          <div className="build-row">
            <span className="build-item-name">Link</span>
            <Tooltip label="Close" hasArrow placement="top" openDelay={300}>
              <IconButton size="xs" variant="ghost" className="build-push" icon={<FiX size={13} />}
                aria-label="Close link" title="Close" onClick={closeLink} />
            </Tooltip>
          </div>
          <LinkEditor section={section} link={link} onChange={onChange} />
        </div>
      )}

      {selected && (
        <div ref={panelRef} className="build-node-panel">
          <div className="build-row">
            <span className="build-item-name">{skillName(selected)}</span>
            {selected.slot && <span className="build-muted">Skill slot</span>}
            <Tooltip label="Close" hasArrow placement="top" openDelay={300}>
              <IconButton size="xs" variant="ghost" className="build-push" icon={<FiX size={13} />}
                aria-label="Close skill" title="Close" onClick={() => { setSelectedId(null); setPicking(null); }} />
            </Tooltip>
          </div>
          <div className="build-row build-wrap">
            {canPlay && (
              <>
                {[-1, 1].map((delta) => {
                  const { off, title, ...props } = delta < 0 ? less(selected) : more(selected);
                  return (
                    <Fragment key={delta}>
                      {delta > 0 && <span className="tabular-nums build-points">{rankText(selected)}</span>}
                      <Tooltip label={title} hasArrow placement="top" openDelay={300}>
                        <IconButton size="xs" variant="secondary" {...props} title={title} isDisabled={off}
                          icon={delta < 0 ? <FiMinus size={13} /> : <FiPlus size={13} />}
                          onClick={(e) => step(selected, delta, e.currentTarget)} />
                      </Tooltip>
                    </Fragment>
                  );
                })}
              </>
            )}
            {canDefine && (
              <>
                {def.status === 'manual' && !selected.slot && (
                  <Tooltip label="Edit skill" hasArrow placement="top" openDelay={300}>
                    <IconButton size="xs" variant="secondary" icon={<FiEdit2 size={12} />}
                      aria-label="Edit skill" title="Edit skill"
                      onClick={() => setEditing({ node: selected })} />
                  </Tooltip>
                )}
                <Tooltip label="Add linked next skill" hasArrow placement="top" openDelay={300}>
                  <IconButton size="xs" variant="secondary" icon={<FiPlusCircle size={13} />}
                    aria-label="Add next skill" title="Add linked next skill"
                    isDisabled={nodes.length >= LIMITS.nodes}
                    onClick={() => setEditing({ node: { name: '', max: 1, mods: [] }, parentId: selected.id })} />
                </Tooltip>
                <Tooltip hasArrow placement="top" openDelay={300}
                  label={!selected.slot ? 'Make this a skill slot' : selected.name ? 'Make this a fixed skill' : 'Pick a skill to make it fixed'}>
                  <IconButton size="xs" variant={selected.slot ? 'primary' : 'secondary'} aria-pressed={!!selected.slot}
                    icon={<FiRepeat size={12} />} aria-label="Skill slot"
                    title={!selected.slot ? 'Make this a skill slot' : selected.name ? 'Make this a fixed skill' : 'Pick a skill to make it fixed'}
                    isDisabled={emptySlot(selected) || (!selected.slot && selected.max !== null && noteState === 'loading')}
                    onClick={() => toggleSlot(selected)} />
                </Tooltip>
                <HoldToDelete onDelete={() => onChange((d) => removeNode(d, section.id, selected.id))} />
              </>
            )}
            {def.status === 'note' && canPlay && notesApi && (
              <Tooltip label="Open data note" hasArrow placement="top" openDelay={300}>
                <IconButton size="xs" variant="ghost" icon={<FiExternalLink size={12} />}
                  aria-label="Open data note" title="Open data note"
                  onClick={() => notesApi.open(noteId, note.ptId)} />
              </Tooltip>
            )}
          </div>
          {canDefine && !selected.slot && MISSING.includes(def.status) && (
            <>
              <NotePicker what="Skills" names={spare}
                onAdd={(names) => onChange((d) => (names.length === 1
                  ? renameNode(d, section.id, selected.id, names[0]) : addNoteSkills(d, section.id, names)))} />
              <Button size="xs" variant="secondary" alignSelf="flex-start"
                onClick={() => setEditing({ node: { ...selected, max: Math.max(1, selected.rank), mods: [] } })}>
                Define on this build
              </Button>
            </>
          )}
          {def.status !== 'empty' && (
            <div className="build-mods">
              <span className="build-muted">Per rank:</span>
              {def.mods.length || def.effects.length ? <ModList mods={def.mods} effects={def.effects} stats={totals.stats} />
                : <span className="build-muted">no modifiers</span>}
            </div>
          )}
          {def.notes && <div className="build-notes">{def.notes}</div>}
          {def.unknownFill && (
            <div className="build-muted">Unknown colour “{def.unknownFill}” in the data note, so it is ignored.</div>
          )}
          {/* The note's skills take their colour from the Library; a build's own
              choice for one can only be dropped. */}
          {canDefine && (def.status === 'manual' || def.status === 'empty' ? (
            <FillPicker value={selected.fill ?? ''} fallback={def.fill}
              onChange={(fill) => onChange((d) => setNodeFill(d, section.id, selected.id, fill))} />
          ) : selected.fill && (
            <div className="build-row build-wrap">
              {selected.fill !== NO_FILL && (
                <span className="build-swatch build-book-dot" style={fillStyle(selected.fill)} aria-hidden="true" />
              )}
              <span className="build-muted">{selected.fill === NO_FILL ? 'No colour' : fillName(selected.fill)} on this build</span>
              <Button size="xs" variant="secondary" onClick={(e) => {
                const panel = e.currentTarget.closest('.build-node-panel');
                onChange((d) => setNodeFill(d, section.id, selected.id, ''));
                requestAnimationFrame(() => panel?.querySelector('button')?.focus({ preventScroll: true }));
              }}>
                Use the Library colour
              </Button>
            </div>
          ))}
          {!canDefine && section.links.filter((l) => l.from === selected.id || l.to === selected.id).map((l) => (
            <div key={l.id} className="build-muted">
              {skillName(byId.get(l.from))} {l.kind === 'arrow' ? '→' : '—'} {skillName(byId.get(l.to))}
            </div>
          ))}
        </div>
      )}

      {confirming && canDefine && (
        <ConfirmSlot node={confirming} listed={Boolean(note?.catalog?.skills.has(nameKey(confirming.name)))}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            onChange((d) => setSlot(d, section.id, confirming.id, true, note?.catalog));
            setConfirming(null);
          }} />
      )}

      {editing && canDefine && (
        <NodeModal node={editing.node} stats={totals.stats} onClose={() => setEditing(null)}
          onSave={(node) => {
            onChange((d) => saveNode(d, section.id, node, editing.parentId));
            setEditing(null);
          }} />
      )}
    </div>
  );
}
