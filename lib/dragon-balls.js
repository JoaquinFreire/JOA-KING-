const starNames = ['una', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete']

export const dragonBallCharacters = Object.freeze(starNames.map((stars, index) => Object.freeze({
  id: `dragon-ball-${index + 1}`,
  name: `Esfera de ${stars} estrella${index === 0 ? '' : 's'}`,
  album: 'Esferas del dragón',
  value: 100,
})))

export const dragonBallIds = Object.freeze(dragonBallCharacters.map(({ id }) => id))
