import { test } from 'node:test'
import { decode, pointAt } from '../../src/source.js'
import { parse } from '../../src/parse.js'
import { parseSuite } from '../cases/parse.cases.js'

parseSuite({ decode, pointAt, parse }, test)
