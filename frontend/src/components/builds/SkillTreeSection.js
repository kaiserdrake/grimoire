'use client';

// A skill tree: nodes with ranks, joined by arrows (a prerequisite) or plain
// lines, drawn as cards or as spheres. A node is defined here or by the build
// data note. Over the point cap or a missing prerequisite only warns. The tree
// scrolls sideways in its box and up and down with the page, so a swipe is never
// trapped; with a mouse it can also be dragged.
//   canPlay    ranks can be changed and nodes dragged (on touch, after "Arrange",
//              so that swiping still scrolls)
//   canDefine  nodes and links can be added, changed and removed

import { useEffect, useId, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Button, HStack, IconButton, Select, Tooltip } from '@chakra-ui/react';
import {
  FiAlertTriangle, FiCheck, FiCircle, FiEdit2, FiExternalLink, FiLink, FiMinus, FiMove, FiPlus,
  FiPlusCircle, FiSquare, FiX, FiZoomIn, FiZoomOut,
} from 'react-icons/fi';
import HoldToDelete from '@/components/HoldToDelete';
import BuildField from '@/components/builds/BuildField';
import FillPicker, { fillName, fillStyle } from '@/components/builds/FillPicker';
import LinkEditor from '@/components/builds/LinkEditor';
import ModList from '@/components/builds/ModList';
import NotePicker from '@/components/builds/NotePicker';
import { problemText } from '@/components/builds/problemText';
import { useMediaQuery } from '@/components/builds/useBuild';
import {
  LIMITS, MISSING, NODE_SIZE, ORB, addLink, addNoteSkills, addRank, linkEnds, linkKindOf, moveNode, nameKey, orbEnds,
  parseValue, removeNode, renameNode, resolveNode, saveNode, sectionsOfType, setNodeFill, spentPoints, unmetRequirements, updateSection,
} from '@/utils/buildCalc.mjs';

const NodeModal = dynamic(() => import('@/components/builds/NodeModal'), { ssr: false });

const ZOOMS = [0.35, 0.5, 0.65, 0.8, 1];
const DEFAULT_ZOOM = 0.8;
const ARROWS = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] };
const parseCap = (text) => {
  const n = String(text).trim() === '' ? 0 : parseValue(text);
  return Number.isInteger(n) && n >= 0 && n <= LIMITS.pointCap ? n : null;
};

export default function SkillTreeSection({ section, data, note, totals, canPlay, canDefine, onChange, notesApi }) {
  const [selectedId, setSelectedId] = useState(null);
  const [linkId, setLinkId] = useState(null); // the selected link
  const [chain, setChain] = useState(null); // connecting: { from: the node the next one is linked to }
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [editing, setEditing] = useState(null); // { node, parentId }
  const [arrangeOn, setArranging] = useState(false);
  const arranging = canPlay && arrangeOn; // "touch-action: none" must not outlive the button
  const connecting = canDefine && chain !== null;
  const [dragged, setDragged] = useState(null); // { id, x, y } while dragging a node
  const [draft, setDraft] = useState(null); // { from, x, y } while dragging a new link
  const touch = useMediaQuery('(pointer: coarse)');
  const canvasRef = useRef(null);
  const panelRef = useRef(null);
  // Section ids repeat between builds, and one note can embed several.
  const arrowId = `arrow-${useId().replace(/:/g, '')}`;
  const stop = useRef(null);
  useEffect(() => () => stop.current?.(), []);
  // Nothing half done survives a lock.
  useEffect(() => {
    if (!canPlay || !canDefine) {
      stop.current?.();
      setDragged(null);
      setDraft(null);
    }
    if (!canPlay) setArranging(false);
    if (!canDefine) {
      setEditing(null);
      setChain(null);
      setLinkId(null);
    }
  }, [canPlay, canDefine]);
  // The skill panel sticks to the bottom of the screen; keep the skill above it.
  useEffect(() => {
    const panel = panelRef.current;
    const node = selectedId && canvasRef.current?.querySelector(`[data-node="${selectedId}"]`);
    if (!panel || !node) return;
    if (node.getBoundingClientRect().bottom + 16 <= panel.getBoundingClientRect().top) return;
    node.style.scrollMarginBottom = `${panel.offsetHeight + 24}px`;
    node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [selectedId]);

  const { noteId } = data;
  const nodes = dragged ? section.nodes.map((n) => (n.id === dragged.id ? { ...n, ...dragged } : n)) : section.nodes;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const defs = new Map(nodes.map((n) => [n.id, resolveNode(noteId, n, note)]));
  const spheres = section.style === 'spheres';
  const from = connecting ? byId.get(chain.from) : undefined;
  const selected = connecting ? undefined : byId.get(selectedId);
  const def = selected && defs.get(selected.id);
  const link = canDefine ? section.links.find((l) => l.id === linkId) : undefined;
  const spent = spentPoints(section);
  const over = section.pointCap > 0 && spent > section.pointCap;
  const width = nodes.reduce((max, n) => Math.max(max, n.x + NODE_SIZE.w), 0) + 40;
  const height = Math.max(canDefine ? 240 : 0, nodes.reduce((max, n) => Math.max(max, n.y + NODE_SIZE.h), 0) + 40);
  const rank = (node, delta) => onChange((d) => addRank(d, section.id, node.id, delta, defs.get(node.id).max));
  const top = (node) => Math.min(defs.get(node.id).max ?? node.rank, LIMITS.maxRank);

  const inBuild = new Set(sectionsOfType(data, 'skills').flatMap((s) => s.nodes).map((n) => nameKey(n.name)));
  const spare = [...note?.catalog?.skills.values() ?? []].map((s) => s.name).filter((name) => !inBuild.has(nameKey(name)));

  // While connecting, each tap links to the one before; tapping it again ends the chain.
  const select = (node) => {
    setLinkId(null);
    if (!connecting) setSelectedId(node.id);
    else if (from?.id === node.id) setChain({ from: null });
    else {
      if (from) onChange((d) => addLink(d, section.id, from.id, node.id));
      setChain({ from: node.id });
    }
  };

  const toggleConnect = () => {
    setChain(connecting ? null : { from: selectedId });
    setSelectedId(null);
    setLinkId(null);
  };

  // Follow one pointer until it lifts. onEnd gets the release after a real
  // drag, else null.
  const track = (e, onMove, onEnd) => {
    stop.current?.();
    const { pointerId, clientX, clientY } = e;
    let moved = false;
    const move = (ev) => {
      if (ev.pointerId !== pointerId) return;
      if (!ev.buttons) { end(ev); return; } // the release was missed
      const dx = ev.clientX - clientX;
      const dy = ev.clientY - clientY;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      moved = true;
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
    stop.current = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('keydown', escape, true);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keydown', escape, true);
  };

  const startDrag = (node) => (e) => {
    // A second finger is not a second drag.
    if (!canPlay || connecting || !e.isPrimary || e.button > 0 || e.target.closest('.build-node-step')) return;
    if (e.pointerType !== 'mouse' && !arranging) return;
    const at = (dx, dy) => ({ id: node.id, x: Math.max(0, node.x + dx / zoom), y: Math.max(0, node.y + dy / zoom) });
    let last;
    track(e, (ev, dx, dy) => { last = at(dx, dy); setDragged(last); }, (ev) => {
      setDragged(null);
      if (ev) onChange((d) => moveNode(d, section.id, node.id, last.x, last.y));
    });
  };

  const startLink = (node) => (e) => {
    if (!canDefine || !e.isPrimary || e.button > 0) return;
    e.preventDefault();
    const point = (ev) => {
      const box = canvasRef.current.getBoundingClientRect();
      return { x: (ev.clientX - box.left) / zoom, y: (ev.clientY - box.top) / zoom };
    };
    track(e, (ev) => setDraft({ from: node.id, ...point(ev) }), (ev) => {
      setDraft(null);
      const target = ev && document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-node]');
      if (target && canvasRef.current?.contains(target)) {
        onChange((d) => addLink(d, section.id, node.id, target.dataset.node));
      }
    });
  };

  // Mouse only: touch already pans by swiping.
  const startPan = (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('[data-node], .build-handle, .build-link-hit')) return;
    e.preventDefault();
    const tree = e.currentTarget.parentElement;
    let page = tree.parentElement;
    while (page && !(page.scrollHeight > page.clientHeight && /auto|scroll/.test(getComputedStyle(page).overflowY))) {
      page = page.parentElement;
    }
    const scroller = page ?? document.scrollingElement;
    let { clientX: x, clientY: y } = e;
    track(e, (ev) => {
      tree.scrollLeft -= ev.clientX - x;
      scroller.scrollTop -= ev.clientY - y;
      x = ev.clientX;
      y = ev.clientY;
    }, () => {});
  };

  const nudge = (node) => (e) => {
    const step = ARROWS[e.key];
    if (!step || !canPlay) return;
    e.preventDefault();
    onChange((d) => moveNode(d, section.id, node.id, node.x + step[0], node.y + step[1]));
  };

  const problemOf = (node) => (MISSING.includes(defs.get(node.id).status) ? 'Missing from the data note'
    : node.rank > 0 && unmetRequirements(section, node).length > 0 ? 'Missing prerequisite' : null);
  const marked = connecting ? from?.id : selectedId;

  const titleOf = (node) => (node.fill ? `${node.name} (${fillName(node.fill)})` : node.name);

  const card = (node) => {
    const { max } = defs.get(node.id);
    const problem = problemOf(node);
    return (
      <div key={node.id} data-node={node.id}
        style={{ left: node.x, top: node.y, width: NODE_SIZE.w, height: NODE_SIZE.h, ...fillStyle(node.fill) }}
        className={`build-node${node.rank > 0 ? ' on' : ''}${node.fill ? ' filled' : ''}${node.id === marked ? ' selected' : ''}${problem ? ' unmet' : ''}${arranging ? ' arranging' : ''}`}
        onPointerDown={startDrag(node)}>
        <button type="button" className="build-node-name" aria-pressed={node.id === marked}
          title={titleOf(node)} onClick={() => select(node)} onKeyDown={nudge(node)}>
          {problem && <FiAlertTriangle size={12} aria-label={problem} />}
          <span>{node.name}</span>
        </button>
        <div className="build-node-rank">
          {canPlay && (
            <button type="button" className="build-node-step" aria-label={`Remove a rank from ${node.name}`}
              disabled={node.rank <= 0} onClick={() => rank(node, -1)}><FiMinus size={14} /></button>
          )}
          <span className="tabular-nums">{node.rank}/{max ?? '?'}</span>
          {canPlay && (
            <button type="button" className="build-node-step" aria-label={`Add a rank to ${node.name}`}
              disabled={node.rank >= top(node)} onClick={() => rank(node, 1)}><FiPlus size={14} /></button>
          )}
        </div>
      </div>
    );
  };

  // Ranks are changed in the panel that opens on tapping a sphere.
  const orb = (node) => {
    const { max } = defs.get(node.id);
    const problem = problemOf(node);
    return (
      <div key={node.id} data-node={node.id}
        style={{ left: node.x, top: node.y, width: NODE_SIZE.w, height: NODE_SIZE.h, ...fillStyle(node.fill) }}
        className={`build-orb-node${node.rank > 0 ? ' on' : ''}${node.id === marked ? ' selected' : ''}${problem ? ' unmet' : ''}${arranging ? ' arranging' : ''}`}
        onPointerDown={startDrag(node)}>
        <button type="button" className={`build-orb${node.fill ? ' filled' : ''}`} aria-pressed={node.id === marked}
          aria-label={`${titleOf(node)}, rank ${node.rank} of ${max ?? '?'}${problem ? `, ${problem}` : ''}`}
          title={titleOf(node)} onClick={() => select(node)} onKeyDown={nudge(node)}>
          {problem && <span className="build-orb-flag"><FiAlertTriangle size={12} aria-hidden="true" /></span>}
        </button>
        <span className="build-orb-label" aria-hidden="true" onClick={() => select(node)}>
          <span className="build-orb-name">{node.name}</span>
          <span className="build-orb-rank tabular-nums">{node.rank}/{max ?? '?'}</span>
        </span>
      </div>
    );
  };

  const warnings = nodes.flatMap((n) => {
    const { status, max } = defs.get(n.id);
    const unmet = n.rank > 0 ? unmetRequirements(section, n) : [];
    return [
      MISSING.includes(status) && problemText(status, n.name, '“# Skills”'),
      unmet.length > 0 && `${n.name} needs ${unmet.map((r) => r.name).join(', ')}.`,
      max !== null && n.rank > max && `${n.name} has ${n.rank} ranks; its maximum is now ${max}.`,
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
          {canPlay && touch && nodes.length > 0 && (
            <Tooltip label={arranging ? 'Stop arranging' : 'Arrange nodes'} hasArrow placement="top" openDelay={300}>
              <IconButton size="xs" variant={arranging ? 'primary' : 'secondary'} aria-pressed={arranging}
                icon={<FiMove size={12} />} aria-label={arranging ? 'Stop arranging' : 'Arrange nodes'}
                title={arranging ? 'Stop arranging' : 'Arrange nodes'}
                onClick={() => setArranging((v) => !v)} />
            </Tooltip>
          )}
          {nodes.length > 0 && (
            <div className="map-zoom-controls">
              <Tooltip label="Zoom out" hasArrow placement="top" openDelay={300}>
                <button type="button" className="map-zoom-btn" aria-label="Zoom out" title="Zoom out"
                  disabled={zoom === ZOOMS[0]} onClick={() => setZoom(ZOOMS[ZOOMS.indexOf(zoom) - 1])}>
                  <FiZoomOut size={13} />
                </button>
              </Tooltip>
              <span className="map-zoom-level tabular-nums">{Math.round(zoom * 100)}%</span>
              <Tooltip label="Zoom in" hasArrow placement="top" openDelay={300}>
                <button type="button" className="map-zoom-btn" aria-label="Zoom in" title="Zoom in"
                  disabled={zoom === 1} onClick={() => setZoom(ZOOMS[ZOOMS.indexOf(zoom) + 1])}>
                  <FiZoomIn size={13} />
                </button>
              </Tooltip>
            </div>
          )}
          {canDefine && (
            <Tooltip label="Add skill" hasArrow placement="top" openDelay={300}>
              <IconButton size="xs" variant="secondary" icon={<FiPlus size={13} />}
                aria-label="Add skill" title="Add skill"
                isDisabled={nodes.length >= LIMITS.nodes}
                onClick={() => setEditing({ node: { name: '', max: 1, mods: [] } })} />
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
            {from ? `Tap the skill to link after “${from.name}”. Tap “${from.name}” again to start a new chain.`
              : 'Tap the first skill to connect.'}
          </span>
          <Tooltip label="Done connecting" hasArrow placement="top" openDelay={300}>
            <IconButton size="xs" variant="ghost" icon={<FiCheck size={13} />}
              aria-label="Done connecting" title="Done connecting" onClick={() => setChain(null)} />
          </Tooltip>
        </div>
      )}

      {nodes.length === 0 ? <div className="build-empty">No skills yet.</div> : (
        <div className="build-tree">
          <div className="build-tree-zoom" onPointerDown={startPan}
            style={zoom < 1 ? { width: width * zoom, minWidth: '100%', height: height * zoom, overflow: 'hidden' } : undefined}>
            <div ref={canvasRef} className="build-tree-canvas"
              style={{ width, height, ...(zoom < 1 ? { minWidth: `${100 / zoom}%`, transform: `scale(${zoom})`, transformOrigin: '0 0' } : {}) }}>
              <svg width="100%" height={height} aria-hidden="true">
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
                        <line {...ends} className="build-link-hit" data-link={l.id}
                          onClick={() => { setLinkId(l.id); setSelectedId(null); }} />
                      )}
                    </g>
                  );
                })}
                {draft && byId.has(draft.from) && (
                  <line className="build-link draft" x2={draft.x} y2={draft.y}
                    x1={byId.get(draft.from).x + (spheres ? ORB.x : NODE_SIZE.w)}
                    y1={byId.get(draft.from).y + (spheres ? ORB.y : 21)} />
                )}
              </svg>
              {nodes.map(spheres ? orb : card)}
              {canDefine && !connecting && (!touch || arranging)
                // Spheres show the handle of the selected one only, to stay uncluttered.
                && nodes.filter((n) => !spheres || n.id === selectedId).map((node) => (
                  // For the pointer only: "Connect" does the same job.
                  <span key={node.id} className="build-handle" data-handle={node.id} aria-hidden="true"
                    title="Drag onto another skill to link them" onPointerDown={startLink(node)}
                    style={spheres ? { left: node.x + ORB.x + ORB.size / 2 + 2, top: node.y + ORB.y - 9 }
                      : { left: node.x + NODE_SIZE.w - 9, top: node.y + 12 }} />
                ))}
            </div>
          </div>
        </div>
      )}

      {over && (
        <div className="build-warning">
          <FiAlertTriangle size={12} aria-hidden="true" />{spent - section.pointCap} over the point cap.
        </div>
      )}
      {warnings.map((w) => (
        <div key={w.key} className="build-warning"><FiAlertTriangle size={12} aria-hidden="true" />{w.text}</div>
      ))}

      {link && (
        <div className="build-node-panel">
          <div className="build-row">
            <span className="build-item-name">Link</span>
            <Tooltip label="Close" hasArrow placement="top" openDelay={300}>
              <IconButton size="xs" variant="ghost" className="build-push" icon={<FiX size={13} />}
                aria-label="Close link" title="Close" onClick={() => setLinkId(null)} />
            </Tooltip>
          </div>
          <LinkEditor section={section} link={link} onChange={onChange} />
        </div>
      )}

      {selected && (
        <div ref={panelRef} className="build-node-panel">
          <div className="build-row">
            <span className="build-item-name">{selected.name}</span>
            <Tooltip label="Close" hasArrow placement="top" openDelay={300}>
              <IconButton size="xs" variant="ghost" className="build-push" icon={<FiX size={13} />}
                aria-label="Close skill" title="Close" onClick={() => setSelectedId(null)} />
            </Tooltip>
          </div>
          <div className="build-row build-wrap">
            {canPlay && (
              <>
                <Tooltip label="Remove a rank" hasArrow placement="top" openDelay={300}>
                  <IconButton size="xs" variant="secondary" icon={<FiMinus size={13} />}
                    aria-label="Remove a rank" title="Remove a rank"
                    isDisabled={selected.rank <= 0} onClick={() => rank(selected, -1)} />
                </Tooltip>
                <span className="tabular-nums build-points">{selected.rank}/{def.max ?? '?'}</span>
                <Tooltip label="Add a rank" hasArrow placement="top" openDelay={300}>
                  <IconButton size="xs" variant="secondary" icon={<FiPlus size={13} />}
                    aria-label="Add a rank" title="Add a rank"
                    isDisabled={selected.rank >= top(selected)} onClick={() => rank(selected, 1)} />
                </Tooltip>
              </>
            )}
            {canDefine && (
              <>
                {def.status === 'manual' && (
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
          {canDefine && MISSING.includes(def.status) && (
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
          <div className="build-mods">
            <span className="build-muted">Per rank:</span>
            {def.mods.length || def.effects.length ? <ModList mods={def.mods} effects={def.effects} stats={totals.stats} />
              : <span className="build-muted">no modifiers</span>}
          </div>
          {def.notes && <div className="build-notes">{def.notes}</div>}
          {canDefine && (
            <FillPicker value={selected.fill ?? ''}
              onChange={(fill) => onChange((d) => setNodeFill(d, section.id, selected.id, fill))} />
          )}
          {section.links.filter((l) => l.from === selected.id || l.to === selected.id).map((l) => (
            canDefine ? <LinkEditor key={l.id} section={section} link={l} onChange={onChange} /> : (
              <div key={l.id} className="build-muted">
                {byId.get(l.from).name} {l.kind === 'arrow' ? '→' : '—'} {byId.get(l.to).name}
              </div>
            )
          ))}
        </div>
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
