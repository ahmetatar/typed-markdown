// Fixture suite against src/ (SPEC.md 9.2).
import { test } from 'node:test'
import * as api from '../../src/index.js'
import { fixtureSuite } from '../cases/fixtures.cases.js'

fixtureSuite(api, (name, opts, fn) => test(name, opts, fn))
