import { isPlayable } from '../games/registry'
import type { GameDefinition } from '../games/types'
import { gameHash } from './router'

/**
 * The main menu: the brand, the "Jogos" section and one card per registered game.
 *
 * It renders whatever the registry hands in and knows nothing about any game - no name, no rule,
 * no colour of Nail Sort is written here. The card only asks the definition for its preview art
 * and builds the link from its id, which is what makes a second game a `registry` entry instead of
 * a rewrite of this file.
 */

/** Fixed texts of the screen, kept together so it speaks with one voice. */
const COPY = {
  brand: 'Screw',
  brandAccent: 'Puzzle',
  tagline: 'Uma coleção de jogos de puzzle. Escolha um e comece a resolver.',
  section: 'Jogos',
  available: 'Disponível',
  comingSoon: 'Em breve',
  play: 'Jogar',
  empty: 'Nenhum jogo disponível por enquanto.',
  footer: 'Mais jogos chegam em breve.'
} as const

/** The wordmark: a hex nut with a slot, in the same gold the game uses for its highlights. */
const LOGO_SVG = `
<svg viewBox="0 0 32 32" aria-hidden="true">
  <path d="M16 3.2 27.2 9.6v12.8L16 28.8 4.8 22.4V9.6z" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" />
  <circle cx="16" cy="16" r="5.4" fill="none" stroke="currentColor" stroke-width="2.2" />
  <path d="M10.6 16h10.8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />
</svg>
`

/** Draws the menu inside `container`, replacing whatever was there. */
export function renderMenu (container: HTMLElement, games: readonly GameDefinition[]): void {
  const menu = document.createElement('div')
  menu.className = 'menu'

  menu.append(buildHero(), buildCatalog(games), buildFooter())

  container.replaceChildren(menu)
}

/** Brand mark, name and the line that says this is a collection of games. */
function buildHero (): HTMLElement {
  const hero = document.createElement('header')
  hero.className = 'menu-hero'

  const mark = document.createElement('span')
  mark.className = 'brand-mark'
  mark.innerHTML = LOGO_SVG

  const name = document.createElement('h1')
  name.className = 'brand-name'
  name.append(document.createTextNode(`${COPY.brand} `))

  const accent = document.createElement('span')
  accent.className = 'brand-name-accent'
  accent.textContent = COPY.brandAccent
  name.append(accent)

  const brand = document.createElement('div')
  brand.className = 'brand'
  brand.append(mark, name)

  const tagline = document.createElement('p')
  tagline.className = 'brand-tagline'
  tagline.textContent = COPY.tagline

  hero.append(brand, tagline)

  return hero
}

/** The "Jogos" section: a heading with the count, then the cards. */
function buildCatalog (games: readonly GameDefinition[]): HTMLElement {
  const section = document.createElement('section')
  section.className = 'catalog'
  section.setAttribute('aria-labelledby', 'catalog-title')

  const head = document.createElement('div')
  head.className = 'catalog-head'

  const title = document.createElement('h2')
  title.className = 'catalog-title'
  title.id = 'catalog-title'
  title.textContent = COPY.section

  const count = document.createElement('span')
  count.className = 'catalog-count'
  count.textContent = countLabel(games)

  head.append(title, count)

  const list = document.createElement('ul')
  list.className = 'catalog-grid'

  if (games.length === 0) {
    const empty = document.createElement('li')
    empty.className = 'catalog-empty'
    empty.textContent = COPY.empty
    list.append(empty)
  }

  games.forEach((game, index) => list.append(buildCard(game, index)))

  section.append(head, list)

  return section
}

/** `1 jogo disponível` / `2 jogos disponíveis` / `Em preparação` while nothing is released. */
function countLabel (games: readonly GameDefinition[]): string {
  const available = games.filter(isPlayable).length

  if (available === 0) {
    return 'Em preparação'
  }

  return available === 1 ? '1 jogo disponível' : `${available} jogos disponíveis`
}

/**
 * One card of the grid.
 *
 * The whole card is the link (an `<a href="#/id">`), so a tap anywhere on it opens the game and
 * the keyboard reaches it without extra work. A game that is not released yet is drawn with the
 * same card but is not a link - it is announced, not clickable.
 */
function buildCard (game: GameDefinition, index: number): HTMLElement {
  const playable = isPlayable(game)

  const item = document.createElement('li')
  item.className = 'game-card'
  // Staggered entrance of the grid, written as a custom property for the CSS to read.
  item.style.setProperty('--i', String(index))
  item.style.setProperty('--card-accent', game.accent)

  const frame = document.createElement(playable ? 'a' : 'div')
  frame.className = playable ? 'game-card-frame' : 'game-card-frame game-card-frame--locked'

  if (playable && frame instanceof HTMLAnchorElement) {
    frame.href = gameHash(game.id)
  }

  const art = document.createElement('div')
  art.className = 'game-card-art'
  art.append(game.preview())

  frame.append(art, buildCardBody(game, playable))
  item.append(frame)

  return item
}

/** Name, availability badge, description and the call to action. */
function buildCardBody (game: GameDefinition, playable: boolean): HTMLElement {
  const body = document.createElement('div')
  body.className = 'game-card-body'

  const head = document.createElement('div')
  head.className = 'game-card-head'

  const name = document.createElement('h3')
  name.className = 'game-card-name'
  name.textContent = game.name

  const badge = document.createElement('span')
  badge.className = `badge badge--${playable ? 'available' : 'coming-soon'}`

  const dot = document.createElement('span')
  dot.className = 'badge-dot'
  badge.append(dot, document.createTextNode(playable ? COPY.available : COPY.comingSoon))

  head.append(name, badge)

  const description = document.createElement('p')
  description.className = 'game-card-description'
  description.textContent = game.description

  const cta = document.createElement('span')
  cta.className = 'game-card-cta'
  cta.textContent = playable ? COPY.play : COPY.comingSoon

  if (playable) {
    const arrow = document.createElement('span')
    arrow.className = 'game-card-cta-arrow'
    arrow.setAttribute('aria-hidden', 'true')
    arrow.textContent = '→'
    cta.append(arrow)
  }

  body.append(head, description, cta)

  return body
}

function buildFooter (): HTMLElement {
  const footer = document.createElement('footer')
  footer.className = 'menu-foot'
  footer.textContent = COPY.footer

  return footer
}
