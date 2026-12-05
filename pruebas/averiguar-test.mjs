import assert from 'node:assert/strict'
import test from 'node:test'
import { isCuitQuery, parseAge, parseResults, searchRecords } from '../lib/averiguar.js'

test('parseResults maps Nosis result text and normalizes whitespace', () => {
  const text = `
    20-12345678-9
    García José
    Actividad: Comercio minorista
    Provincia: Buenos Aires
    Consultar Informe
    27-87654321-0 Ana María López Actividad: Servicios profesionales Provincia: Córdoba Consultar Informe
  `

  assert.deepEqual(parseResults(text), [
    {
      cuit: '20-12345678-9',
      nombre: 'García José',
      actividad: 'Comercio minorista',
      provincia: 'Buenos Aires',
    },
    {
      cuit: '27-87654321-0',
      nombre: 'Ana María López',
      actividad: 'Servicios profesionales',
      provincia: 'Córdoba',
    },
  ])
})

test('parseResults ignores incomplete records and caps results at ten', () => {
  const records = Array.from({ length: 11 }, (_, index) =>
    `20-${String(index).padStart(8, '0')}-1 Nombre ${String.fromCharCode(65 + index)} Actividad: Servicio Provincia: Salta Consultar Informe`)
  records.push('20-11111111-1 Nombre sin datos')

  const parsed = parseResults(records.join('\n'))
  assert.equal(parsed.length, 10)
  assert.equal(parsed[0].nombre, 'Nombre A')
  assert.equal(parsed[9].nombre, 'Nombre J')
})

test('recognizes formatted and unformatted CUIT input, but not names or DNI', () => {
  assert.equal(isCuitQuery('20-12345678-9'), true)
  assert.equal(isCuitQuery('20123456789'), true)
  assert.equal(isCuitQuery('Juan Pérez'), false)
  assert.equal(isCuitQuery('12345678'), false)
})

test('parses a single age or age range and rejects invalid input', () => {
  assert.deepEqual(parseAge('35'), { from: 35, to: 35 })
  assert.deepEqual(parseAge('+35'), { from: 35, to: 35 })
  assert.deepEqual(parseAge(' 30 - 40 '), { from: 30, to: 40 })
  assert.equal(parseAge(''), null)
  assert.throws(() => parseAge('30-'), /Edad inválida/)
  assert.throws(() => parseAge('adulto'), /Edad inválida/)
  assert.throws(() => parseAge('-30'), /Edad inválida/)
})

test('empty searches return no results without launching a browser', async () => {
  assert.deepEqual(await searchRecords('  '), [])
  assert.deepEqual(await searchRecords('Juan Pérez', 'no es una edad'), [])
})
