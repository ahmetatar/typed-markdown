// Fixture suite against src/ (IMPLEMENTATION.md 7.2). Read tests are todo until the reader exists (phase 3).
import { test } from 'node:test'
import * as api from '../../src/index.js'
import { fixtureSuite } from '../cases/fixtures.cases.js'

fixtureSuite(api, (name, opts, fn) => test(name, opts, fn))
