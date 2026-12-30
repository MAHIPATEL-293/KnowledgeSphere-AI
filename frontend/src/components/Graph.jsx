import cytoscape from 'cytoscape'
import { useEffect, useRef } from 'react'
import { Button } from './ui.jsx'

export const NODE_STYLE = {
  document: { color: '#5b7cf0', shape: 'round-rectangle', size: 46 },
  topic: { color: '#f0a44b', shape: 'hexagon', size: 30 },
  chunk: { color: '#2fb5a3', shape: 'ellipse', size: 18 },
}
export const EDGE_COLOR = {
  DOCUMENT_CONTAINS_CHUNK: '#dadde5',
  CHUNK_CONTAINS_TOPIC: '#fcd34d',
  CHUNK_SIMILAR_TO_CHUNK: '#14b8a6',
  DOCUMENT_RELATED_TO_DOCUMENT: '#5b7cf0',
  TOPIC_RELATED_TO_TOPIC: '#f97316',
}

const STYLE = [
  { selector: 'node', style: { label: 'data(short)', 'font-size': 9, color: '#4b5262', 'text-outline-color': '#ffffff', 'text-outline-width': 2, 'text-valign': 'bottom', 'text-margin-y': 3 } },
  ...Object.entries(NODE_STYLE).map(([type, s]) => ({ selector: `node[type="${type}"]`, style: { 'background-color': s.color, shape: s.shape, width: s.size, height: s.size } })),
  { selector: 'node[type="chunk"]', style: { label: '' } },
  { selector: 'edge', style: { width: 1.2, 'curve-style': 'bezier', opacity: 0.75 } },
  ...Object.entries(EDGE_COLOR).map(([type, color]) => ({ selector: `edge[type="${type}"]`, style: { 'line-color': color } })),
  { selector: 'edge[type="DOCUMENT_RELATED_TO_DOCUMENT"]', style: { width: 4 } },
  { selector: '.faded', style: { opacity: 0.08 } },
  { selector: '.match', style: { 'border-width': 4, 'border-color': '#e11d48', label: 'data(short)' } },
]

/** nodes/edges come straight from the API. focus = node id whose neighbourhood is highlighted. */
export default function Graph({ nodes, edges, focus, search = '', onNode, onEdge, height = 560 }) {
  const box = useRef(null)
  const cy = useRef(null)
  const handlers = useRef({})
  handlers.current = { onNode, onEdge }

  useEffect(() => {
    const ids = new Set(nodes.map((n) => n.id))
    const graph = cytoscape({
      container: box.current,
      style: STYLE,
      elements: [
        ...nodes.map((n) => ({ data: { ...n, short: n.label.length > 24 ? `${n.label.slice(0, 23)}…` : n.label } })),
        ...edges.filter((e) => ids.has(e.source) && ids.has(e.target)).map((e) => ({ data: { ...e } })),
      ],
      layout: { name: 'cose', animate: false, padding: 30, nodeRepulsion: 9000, idealEdgeLength: 80 },
      minZoom: 0.1,
      maxZoom: 3,
    })
    graph.on('tap', 'node', (ev) => handlers.current.onNode?.(ev.target.data()))
    graph.on('tap', 'edge', (ev) => handlers.current.onEdge?.(ev.target.data()))
    graph.on('tap', (ev) => ev.target === graph && handlers.current.onNode?.(null))
    cy.current = graph
    return () => graph.destroy()
  }, [nodes, edges])

  useEffect(() => {
    const graph = cy.current
    graph.elements().removeClass('faded match')
    const term = search.trim().toLowerCase()
    if (term) {
      const found = graph.nodes().filter((n) => n.data('label').toLowerCase().includes(term))
      graph.elements().not(found).addClass('faded')
      found.addClass('match')
      if (found.length) graph.fit(found, 100)
    } else if (focus) {
      const node = graph.getElementById(focus)
      if (node.length) {
        graph.elements().not(node.closedNeighborhood()).addClass('faded')
        node.addClass('match')
      }
    }
  }, [focus, search, nodes, edges])

  const zoom = (factor) => cy.current.zoom({ level: cy.current.zoom() * factor, renderedPosition: { x: box.current.clientWidth / 2, y: box.current.clientHeight / 2 } })

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white bg-[radial-gradient(#e8eaef_1px,transparent_1px)] bg-[length:22px_22px]">
      <div ref={box} style={{ height }} />
      <div className="absolute top-2 right-2 flex gap-1">
        <Button onClick={() => zoom(1.3)} aria-label="Zoom in">+</Button>
        <Button onClick={() => zoom(1 / 1.3)} aria-label="Zoom out">−</Button>
        <Button onClick={() => cy.current.fit(undefined, 30)}>Fit</Button>
      </div>
    </div>
  )
}
