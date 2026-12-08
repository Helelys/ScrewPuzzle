/**
 * Preview art of the Nail Sort card.
 *
 * It is an SVG drawn with the very palette of the game (`game/constants`): the two dynamic boxes
 * at the top, two plates with reachable screws and the six holes of the tray. Nail Sort is the
 * only owner of this drawing - the catalog just places the element it gets back, so a future game
 * brings its own art and nothing here has to change.
 */

/** Colours of the piece, mirroring `SCREW_COLORS` / `COLOR_TINTS` of the game. */
const ART = `
<svg viewBox="0 0 320 200" role="img" aria-label="Prévia do jogo: caixas coloridas, placas com pregos e a bandeja de seis buracos">
  <defs>
    <linearGradient id="ns-plate-a" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#245040" />
      <stop offset="1" stop-color="#16362a" />
    </linearGradient>
    <linearGradient id="ns-plate-b" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#572635" />
      <stop offset="1" stop-color="#3a1a25" />
    </linearGradient>
  </defs>

  <!-- Row of boxes: one yellow with two screws, one blue with two screws. -->
  <g>
    <rect x="48" y="10" width="104" height="42" rx="12" fill="#4b3a19" stroke="#f5b942" stroke-width="2" />
    <rect x="62" y="20" width="22" height="22" rx="6" fill="#111a30" stroke="#33406e" stroke-width="1.5" />
    <rect x="90" y="20" width="22" height="22" rx="6" fill="#111a30" stroke="#33406e" stroke-width="1.5" />
    <rect x="118" y="20" width="22" height="22" rx="6" fill="#111a30" stroke="#33406e" stroke-width="1.5" />
    <circle cx="73" cy="31" r="7.5" fill="#f5b942" stroke="#8a5b0d" stroke-width="2" />
    <line x1="68" y1="31" x2="78" y2="31" stroke="#3a2708" stroke-width="2" stroke-linecap="round" />
    <circle cx="101" cy="31" r="7.5" fill="#f5b942" stroke="#8a5b0d" stroke-width="2" />
    <line x1="96" y1="31" x2="106" y2="31" stroke="#3a2708" stroke-width="2" stroke-linecap="round" />
  </g>
  <g>
    <rect x="168" y="10" width="104" height="42" rx="12" fill="#1d3357" stroke="#3b82f6" stroke-width="2" />
    <rect x="182" y="20" width="22" height="22" rx="6" fill="#111a30" stroke="#33406e" stroke-width="1.5" />
    <rect x="210" y="20" width="22" height="22" rx="6" fill="#111a30" stroke="#33406e" stroke-width="1.5" />
    <rect x="238" y="20" width="22" height="22" rx="6" fill="#111a30" stroke="#33406e" stroke-width="1.5" />
    <circle cx="193" cy="31" r="7.5" fill="#3b82f6" stroke="#1e3a8a" stroke-width="2" />
    <line x1="188" y1="31" x2="198" y2="31" stroke="#0c1c46" stroke-width="2" stroke-linecap="round" />
    <circle cx="221" cy="31" r="7.5" fill="#3b82f6" stroke="#1e3a8a" stroke-width="2" />
    <line x1="216" y1="31" x2="226" y2="31" stroke="#0c1c46" stroke-width="2" stroke-linecap="round" />
  </g>

  <!-- Two plates hanging from their screws, the way the board looks mid-level. -->
  <g>
    <rect x="44" y="82" width="112" height="64" rx="16" fill="url(#ns-plate-a)" stroke="#22c55e" stroke-width="2.5" />
    <circle cx="66" cy="114" r="8.5" fill="#22c55e" stroke="#14532d" stroke-width="2" />
    <line x1="60" y1="114" x2="72" y2="114" stroke="#0a2b19" stroke-width="2.2" stroke-linecap="round" />
    <circle cx="94" cy="114" r="8.5" fill="#22c55e" stroke="#14532d" stroke-width="2" />
    <line x1="88" y1="114" x2="100" y2="114" stroke="#0a2b19" stroke-width="2.2" stroke-linecap="round" />
    <circle cx="122" cy="114" r="8.5" fill="#4b5563" stroke="#232b3f" stroke-width="2" />
    <line x1="116" y1="114" x2="128" y2="114" stroke="#141a2e" stroke-width="2.2" stroke-linecap="round" />
  </g>
  <g>
    <rect x="168" y="96" width="126" height="64" rx="16" fill="url(#ns-plate-b)" stroke="#ef4444" stroke-width="2.5" />
    <circle cx="196" cy="128" r="8.5" fill="#ef4444" stroke="#7f1d1d" stroke-width="2" />
    <line x1="190" y1="128" x2="202" y2="128" stroke="#3f0d0d" stroke-width="2.2" stroke-linecap="round" />
    <circle cx="231" cy="128" r="8.5" fill="#ef4444" stroke="#7f1d1d" stroke-width="2" />
    <line x1="225" y1="128" x2="237" y2="128" stroke="#3f0d0d" stroke-width="2.2" stroke-linecap="round" />
    <circle cx="266" cy="128" r="8.5" fill="#ef4444" stroke="#7f1d1d" stroke-width="2" />
    <line x1="260" y1="128" x2="272" y2="128" stroke="#3f0d0d" stroke-width="2.2" stroke-linecap="round" />
  </g>

  <!-- The tray: six holes, two of them already holding a screw. -->
  <rect x="40" y="170" width="240" height="24" rx="12" fill="#1a2238" stroke="#3d4a7a" stroke-width="2" />
  <circle cx="60" cy="182" r="6.5" fill="#070b14" stroke="#2b3559" stroke-width="1.5" />
  <circle cx="100" cy="182" r="6.5" fill="#070b14" stroke="#2b3559" stroke-width="1.5" />
  <circle cx="140" cy="182" r="6.5" fill="#070b14" stroke="#2b3559" stroke-width="1.5" />
  <circle cx="180" cy="182" r="6.5" fill="#070b14" stroke="#2b3559" stroke-width="1.5" />
  <circle cx="220" cy="182" r="6.5" fill="#070b14" stroke="#2b3559" stroke-width="1.5" />
  <circle cx="260" cy="182" r="6.5" fill="#070b14" stroke="#2b3559" stroke-width="1.5" />
  <circle cx="100" cy="182" r="5" fill="#f5b942" />
  <circle cx="180" cy="182" r="5" fill="#3b82f6" />
</svg>
`

/** Builds the preview element of the Nail Sort card. */
export function nailSortPreview (): HTMLElement {
  const art = document.createElement('div')
  art.className = 'preview preview--nail-sort'
  art.innerHTML = ART

  return art
}
